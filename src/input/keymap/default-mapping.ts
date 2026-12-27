import { modifierCode } from "./control";
import { sequences } from "./constants";
import { FUNCTION_KEYS } from "./function-keys";

const SIMPLE_KEY_SEQUENCES: Record<string, string> = {
  Enter: sequences.enter,
  Backspace: sequences.backspace,
  Escape: sequences.escape,
  F1: "\x1bOP",
  F2: "\x1bOQ",
  F3: "\x1bOR",
  F4: "\x1bOS",
};

const LINE_EDIT_WORD_NAVIGATION_SEQUENCES: Record<string, string> = {
  ArrowLeft: "\x1bb",
  ArrowRight: "\x1bf",
};

export function encodeCommandNavigationKeyEvent(event: KeyboardEvent): string {
  if (!event.metaKey || event.altKey || event.shiftKey) return "";
  return LINE_EDIT_WORD_NAVIGATION_SEQUENCES[event.key ?? ""] ?? "";
}

export function encodeDefaultKeyEvent(event: KeyboardEvent, key: string): string {
  if (key === "Tab") {
    return event.shiftKey ? sequences.shiftTab : sequences.tab;
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    const lineEditWordSeq = LINE_EDIT_WORD_NAVIGATION_SEQUENCES[key];
    if (lineEditWordSeq) return lineEditWordSeq;
  }

  const functionKey = FUNCTION_KEYS[key];
  const modifiers = modifierCode(event);
  if (functionKey && modifiers > 1) {
    return `\x1b[${functionKey.code};${modifiers}${functionKey.final}`;
  }

  const direct = SIMPLE_KEY_SEQUENCES[key];
  if (direct) return direct;

  if (functionKey) {
    const { code, final } = functionKey;
    return final === "~" ? `\x1b[${code}~` : `\x1b[${final}`;
  }

  if (key.length === 1) {
    return event.altKey ? `\x1b${key}` : key;
  }

  return "";
}
