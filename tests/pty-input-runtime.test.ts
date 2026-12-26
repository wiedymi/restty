import { expect, test } from "bun:test";
import { createInputHandler, type InputHandler } from "../src/input";
import type { PtyCallbacks, PtyTransport } from "../src/pty";
import type { WebGPUState } from "../src/renderer";
import { createPtyInputRuntime } from "../src/runtime/create-runtime/pty-input-runtime";
import { createRuntimeControllerInput } from "../src/runtime/create-runtime/runtime-controller.input";
import { createRuntimeControllerRenderLoop } from "../src/runtime/create-runtime/runtime-controller.render-loop";
import type { RuntimeControllerSharedState } from "../src/runtime/create-runtime/runtime-controller.state.types";
import { loadResttyWasm } from "../src/wasm";

function createInputHandlerStub(mapper: (seq: string) => string): InputHandler {
  return {
    sequences: {
      enter: "\r",
      backspace: "\x7f",
      delete: "\x1b[3~",
      tab: "\t",
      shiftTab: "\x1b[Z",
      escape: "\x1b",
    },
    encodeKeyEvent: () => "",
    encodeBeforeInput: () => "",
    mapKeyForPty: mapper,
    filterOutput: (output: string) => output,
    setReplySink: () => {},
    setCursorProvider: () => {},
    setPositionToCell: () => {},
    setPositionToPixel: () => {},
    setWindowOpHandler: () => {},
    setMouseMode: () => {},
    getMouseStatus: () => ({
      mode: "off",
      active: false,
      detail: "sgr",
      enabled: false,
    }),
    isMouseActive: () => false,
    isBracketedPaste: () => false,
    isFocusReporting: () => false,
    isAltScreen: () => false,
    isSynchronizedOutput: () => false,
    releaseSynchronizedOutput: () => {},
    isPromptClickEventsEnabled: () => false,
    encodePromptClickEvent: () => "",
    sendMouseEvent: () => false,
  };
}

function createTransportStub(sent: string[]): PtyTransport {
  return {
    connect: () => {},
    disconnect: () => {},
    sendInput: (data: string) => {
      sent.push(data);
      return true;
    },
    resize: () => true,
    isConnected: () => true,
  };
}

test("sendKeyInput always routes payloads through PTY key mapper", () => {
  const sent: string[] = [];
  const runtime = createPtyInputRuntime({
    ptyTransport: createTransportStub(sent),
    inputHandler: createInputHandlerStub((seq) => `mapped:${seq}`),
    getGridSize: () => ({ cols: 80, rows: 24 }),
    getCursorForCpr: () => ({ row: 1, col: 1 }),
    sendInput: () => {},
    runBeforeInputHook: (text) => text,
    shouldClearSelection: () => false,
    clearSelection: () => {},
    syncOutputResetMs: 1000,
  });

  runtime.sendKeyInput("\x1b[13u");
  runtime.sendKeyInput("\x1b[127;2u");

  expect(sent).toEqual(["mapped:\x1b[13u", "mapped:\x1b[127;2u"]);
});

test("sendKeyInput keeps legacy mapper behavior for non-kitty payloads", () => {
  const sent: string[] = [];
  const runtime = createPtyInputRuntime({
    ptyTransport: createTransportStub(sent),
    inputHandler: createInputHandlerStub((seq) => `mapped:${seq}`),
    getGridSize: () => ({ cols: 80, rows: 24 }),
    getCursorForCpr: () => ({ row: 1, col: 1 }),
    sendInput: () => {},
    runBeforeInputHook: (text) => text,
    shouldClearSelection: () => false,
    clearSelection: () => {},
    syncOutputResetMs: 1000,
  });

  runtime.sendKeyInput("\x08");

  expect(sent).toEqual(["mapped:\x08"]);
});

test("setPtyStatus emits deduped runtime pty-status events", () => {
  const events: string[] = [];
  const runtime = createPtyInputRuntime({
    ptyTransport: createTransportStub([]),
    inputHandler: createInputHandlerStub((seq) => seq),
    emitRuntimeEvent: (event) => {
      events.push(event.status);
    },
    getGridSize: () => ({ cols: 80, rows: 24 }),
    getCursorForCpr: () => ({ row: 1, col: 1 }),
    sendInput: () => {},
    runBeforeInputHook: (text) => text,
    shouldClearSelection: () => false,
    clearSelection: () => {},
    syncOutputResetMs: 1000,
  });

  runtime.setPtyStatus("connecting...");
  runtime.setPtyStatus("connecting...");
  runtime.setPtyStatus("connected");

  expect(events).toEqual(["connecting...", "connected"]);
});

test("pty onData feeds the terminal immediately with sanitized output", () => {
  const fed: Array<[string, string | undefined]> = [];
  let callbacks: PtyCallbacks | null = null;
  let connected = false;
  const transport: PtyTransport = {
    connect: (options) => {
      callbacks = options.callbacks;
      connected = true;
      options.callbacks.onConnect?.();
    },
    disconnect: () => {
      connected = false;
    },
    sendInput: () => true,
    resize: () => true,
    isConnected: () => connected,
  };
  const inputHandler = createInputHandlerStub((seq) => seq);
  inputHandler.filterOutput = (output) => output.split("\x1b[?2004h").join("");
  const runtime = createPtyInputRuntime({
    ptyTransport: transport,
    inputHandler,
    getGridSize: () => ({ cols: 80, rows: 24 }),
    getCursorForCpr: () => ({ row: 1, col: 1 }),
    sendInput: (text, source) => {
      fed.push([text, source]);
    },
    runBeforeInputHook: (text) => text,
    shouldClearSelection: () => false,
    clearSelection: () => {},
    syncOutputResetMs: 1000,
  });

  runtime.connectPty("ws://example.test/pty");
  expect(callbacks).not.toBeNull();
  callbacks!.onData?.("chunk-1");
  callbacks!.onData?.("\x1b[?2004hchunk-2");

  expect(fed).toEqual([
    ["chunk-1", "pty"],
    ["chunk-2", "pty"],
  ]);
});

const SYNC_RESET_MS = 5;

/** Real filter, PTY runtime, input controller, render loop and terminal core; fake GPU and socket. */
async function createSyncHarness() {
  const wasm = await loadResttyWasm();
  const wasmHandle = wasm.create(20, 4, 10_000);
  const sent: string[] = [];
  const notifications: string[] = [];
  let presented = 0;
  let onData: PtyCallbacks["onData"];
  let connected = false;
  const ptyTransport: PtyTransport = {
    connect: ({ callbacks }) => {
      onData = callbacks.onData;
      connected = true;
    },
    disconnect: () => {
      connected = false;
    },
    sendInput: (data) => {
      sent.push(data);
      return true;
    },
    resize: () => true,
    isConnected: () => connected,
  };
  const inputHandler = createInputHandler({
    sendReply: (data) => sent.push(data),
    onDesktopNotification: (note) => notifications.push(note.body),
  });
  const shared: RuntimeControllerSharedState = {
    wasm,
    wasmExports: null,
    wasmHandle,
    wasmReady: true,
    activeState: null,
    needsRender: false,
    lastRenderTime: 0,
    currentContextType: "webgpu",
    isFocused: true,
    lastKeydownSeq: "",
    lastKeydownSeqAt: 0,
  };
  const runtime = createPtyInputRuntime({
    ptyTransport,
    inputHandler,
    getGridSize: () => ({ cols: 20, rows: 4 }),
    getCursorForCpr: () => ({ row: 1, col: 1 }),
    sendInput: (text, source, options) => controller.sendInput(text, source, options),
    runBeforeInputHook: (text) => text,
    shouldClearSelection: () => false,
    clearSelection: () => {},
    syncOutputResetMs: SYNC_RESET_MS,
  });
  const controller = createRuntimeControllerInput({
    ptyTransport,
    inputHandler,
    ptyInputRuntime: runtime,
    interaction: {
      selectionState: { active: false, dragging: false },
      linkState: { hoverId: 0 },
      clearSelection: () => {},
      updateLinkHover: () => {},
    } as never,
    readState: () => shared,
    writeState: (patch) => Object.assign(shared, patch),
    getCanvas: () => ({ width: 200, height: 80 }) as HTMLCanvasElement,
    markSearchDirty: () => {},
    runBeforeInputHook: (text) => text,
    runBeforeRenderOutputHook: (text) => text,
  });
  const { loop } = createRuntimeControllerRenderLoop({
    internalState: {
      paused: false,
      backend: "webgpu",
      preferredRenderer: "webgpu",
      rafId: 0,
      nextBlinkTime: Number.POSITIVE_INFINITY,
    },
    readState: () => shared,
    writeState: (patch) => Object.assign(shared, patch),
    resizeState: { lastAt: -10_000 },
    CURSOR_BLINK_MS: 600,
    RESIZE_ACTIVE_MS: 180,
    BACKGROUND_RENDER_FPS: 15,
    isSynchronizedOutput: () => inputHandler.isSynchronizedOutput(),
    tickWebGPU: () => {
      presented += 1;
    },
    tickWebGL: () => {},
  });
  runtime.connectPty("ws://example.test/pty");

  return {
    receive: (text: string) => onData?.(text),
    /** Runs one animation frame and returns how many frames were presented so far. */
    frame: () => {
      const original = globalThis.requestAnimationFrame;
      globalThis.requestAnimationFrame = () => 1;
      try {
        loop({ device: {} } as WebGPUState);
      } finally {
        globalThis.requestAnimationFrame = original;
      }
      return presented;
    },
    observe: () => {
      wasm.renderUpdate(wasmHandle);
      const state = wasm.getRenderState(wasmHandle);
      return {
        text: String.fromCodePoint(...(state?.codepoints ?? [])).replaceAll("\0", ""),
        colors: Array.from(state?.fgBytes ?? []),
        cursor: [state?.cursor?.row, state?.cursor?.col],
        notifications: [...notifications],
        sent: [...sent],
      };
    },
    dispose: () => {
      runtime.disconnectPty();
      wasm.destroy(wasmHandle);
    },
  };
}

for (const [name, sequence] of [
  ["OSC 9", "\x1b]9;build done\x07"],
  ["OSC 9 with ST", "\x1b]9;build done\x1b\\"],
  ["CSI", "\x1b[31;1m"],
  ["ESC", "\x1b7"],
  ["charset ESC", "\x1b(B"],
  ["DCS", "\x1bPqhidden\x1b\\"],
  ["Kitty APC", "\x1b_Ga=q,i=7,s=1,v=1,f=24;AAAA\x1b\\"],
]) {
  test(`synchronized output timeout keeps an unfinished ${name} sequence intact`, async () => {
    const run = async (split: number, timeout: boolean) => {
      const harness = await createSyncHarness();
      try {
        harness.receive("\x1b[?2026hab" + sequence.slice(0, split));
        expect(harness.frame()).toBe(0);
        if (timeout) {
          await Bun.sleep(SYNC_RESET_MS * 3);
          expect(harness.frame()).toBe(1);
        }
        harness.receive(sequence.slice(split) + "cd");
        const result = harness.observe();
        harness.receive("\x1b[?2026$p");
        return { result, mode: harness.observe().sent.at(-1) };
      } finally {
        harness.dispose();
      }
    };
    const expected = await run(1, false);
    expect(expected.mode).toBe("\x1b[?2026;1$y");
    expect(expected.result.text.trim()).toBe("abcd");
    expect(expected.result.notifications).toEqual(name.startsWith("OSC") ? ["build done"] : []);
    for (let split = 1; split < sequence.length; split += 1) {
      expect({ split, ...(await run(split, true)) }).toEqual({
        split,
        result: expected.result,
        mode: "\x1b[?2026;2$y",
      });
    }
  });
}
