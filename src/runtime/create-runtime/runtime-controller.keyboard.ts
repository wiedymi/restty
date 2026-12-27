import type { InputHandler } from "../../input";
import { deriveChordKey } from "../../input/keymap/normalization";
import type { RuntimeInteraction } from "./interaction-runtime/runtime.types";
import type { PtyInputRuntime } from "./pty-input-runtime.types";
import type { RuntimeControllerSharedState } from "./runtime-controller.state.types";

type CreateRuntimeControllerKeyboardOptions = {
  cleanupFns: Array<() => void>;
  imeInput: HTMLTextAreaElement | null;
  isMacPlatform: boolean;
  inputHandler: InputHandler;
  ptyInputRuntime: PtyInputRuntime;
  interaction: RuntimeInteraction;
  readState: () => RuntimeControllerSharedState;
  writeState: (patch: Partial<RuntimeControllerSharedState>) => void;
  getCanvas: () => HTMLCanvasElement;
  copySelectionToClipboard: () => Promise<boolean>;
  KITTY_FLAG_REPORT_EVENTS: number;
};

// Text that beforeinput can repeat for a key already sent on keydown. It never carries modifiers.
const BEFOREINPUT_SEQUENCE_BY_KEY: Record<string, "backspace" | "delete" | "enter"> = {
  Backspace: "backspace",
  Delete: "delete",
  Del: "delete",
  Enter: "enter",
};

export function attachRuntimeControllerKeyboardEvents(
  options: CreateRuntimeControllerKeyboardOptions,
) {
  const hasInputFocus = () => {
    if (typeof document === "undefined") return true;
    const active = document.activeElement;
    const canvas = options.getCanvas();
    return active === canvas || (options.imeInput ? active === options.imeInput : false);
  };

  const ensureImeInputFocus = () => {
    if (!options.imeInput || typeof document === "undefined") return;
    if (document.activeElement === options.imeInput) return;
    options.imeInput.focus({ preventScroll: true });
  };

  const isMacInputSourceShortcut = (event: KeyboardEvent) =>
    options.isMacPlatform &&
    event.ctrlKey &&
    !event.metaKey &&
    (event.code === "Space" || event.key === " " || event.key === "Spacebar");

  // macOS Option and AltGr select a character, so the key is text rather than an Alt chord.
  const isAltComposedText = (event: KeyboardEvent) =>
    event.key?.length === 1 &&
    event.altKey &&
    !event.metaKey &&
    !event.isComposing &&
    (options.isMacPlatform ? !event.ctrlKey : event.getModifierState?.("AltGraph"));

  // Windows composes a character from Alt+numpad digits and inserts it when Alt is released.
  const isAltNumpadDigit = (event: KeyboardEvent) =>
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    /^Numpad\d$/.test(event.code) &&
    /^\d$/.test(event.key);

  const getKittyFlags = () => {
    const { wasm, wasmHandle } = options.readState();
    return wasm && wasmHandle ? wasm.getKittyKeyboardFlags(wasmHandle) : 0;
  };

  // The Kitty encoding reports composed keys itself, including repeats and releases.
  const encodeKeyEvent = (event: KeyboardEvent) =>
    getKittyFlags() === 0 && isAltComposedText(event)
      ? event.key
      : options.inputHandler.encodeKeyEvent(event);

  const shouldSkipKeyEvent = (event: KeyboardEvent) => {
    const imeActive =
      typeof document !== "undefined" && options.imeInput
        ? document.activeElement === options.imeInput
        : false;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      target !== options.imeInput &&
      ["BUTTON", "SELECT", "INPUT", "TEXTAREA"].includes(target.tagName)
    ) {
      return true;
    }
    if (target === options.imeInput) {
      if (options.interaction.imeState.composing || event.isComposing) return true;
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        event.key.length === 1 &&
        !event.repeat &&
        (!event.altKey || isAltComposedText(event) || isAltNumpadDigit(event))
      ) {
        return true;
      }
    }
    if (
      options.imeInput &&
      imeActive &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      event.key.length === 1 &&
      !event.repeat &&
      !event.isComposing &&
      !options.interaction.imeState.composing
    ) {
      return true;
    }
    return false;
  };

  // Held keys the program saw go down, by event.code. Only these report a release: modifiers
  // can change while a key is held, so the keyup alone cannot tell.
  const sentKeyCodes = new Set<string>();

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.repeat) sentKeyCodes.delete(event.code);
    if (isMacInputSourceShortcut(event)) {
      if (hasInputFocus()) ensureImeInputFocus();
      return;
    }
    if (shouldSkipKeyEvent(event)) return;
    if (!hasInputFocus()) return;
    ensureImeInputFocus();
    options.writeState({ isFocused: true });
    const shared = options.readState();
    if (!shared.wasmReady || !shared.wasmHandle) return;

    const key = deriveChordKey(event).toLowerCase();
    const hasPrimaryShortcutModifier = options.isMacPlatform ? event.metaKey : event.ctrlKey;
    const wantsCopy =
      hasPrimaryShortcutModifier &&
      !event.altKey &&
      (key === "c" || (event.shiftKey && key === "c"));
    const wantsPaste =
      hasPrimaryShortcutModifier &&
      !event.altKey &&
      (key === "v" || (event.shiftKey && key === "v"));

    if (wantsCopy && options.interaction.selectionState.active) {
      event.preventDefault();
      void options.copySelectionToClipboard();
      return;
    }
    if (wantsPaste) {
      if (options.imeInput) {
        ensureImeInputFocus();
        return;
      }
      event.preventDefault();
    }

    const seq = encodeKeyEvent(event);
    if (seq) {
      const beforeInputSequence = BEFOREINPUT_SEQUENCE_BY_KEY[event.key];
      if (beforeInputSequence) {
        options.writeState({
          lastKeydownSeq: options.inputHandler.sequences[beforeInputSequence],
          lastKeydownSeqAt: performance.now(),
        });
      }
      event.preventDefault();
      sentKeyCodes.add(event.code);
      options.ptyInputRuntime.sendKeyInput(seq);
    }
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (!sentKeyCodes.delete(event.code)) return;
    if ((getKittyFlags() & options.KITTY_FLAG_REPORT_EVENTS) === 0) return;
    if (!hasInputFocus()) return;
    options.writeState({ isFocused: true });
    const nextShared = options.readState();
    if (!nextShared.wasmReady || !nextShared.wasmHandle) return;

    const seq = encodeKeyEvent(event);
    if (seq) {
      event.preventDefault();
      options.ptyInputRuntime.sendKeyInput(seq);
    }
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  options.cleanupFns.push(() => window.removeEventListener("keydown", onKeyDown));
  options.cleanupFns.push(() => window.removeEventListener("keyup", onKeyUp));
}
