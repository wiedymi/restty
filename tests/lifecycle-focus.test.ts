import { expect, test } from "bun:test";
import { createLifecycleCanvasHandlers } from "../src/runtime/create-runtime/lifecycle-theme-size/canvas";

type FakeDoc = {
  activeElement: unknown;
};

class FakeFocusable {
  focusCalls = 0;
  blurCalls = 0;
  width = 1;
  height = 1;
  id = "";
  className = "";
  parentElement: HTMLElement | null = null;
  tabIndex = 0;

  constructor(
    private readonly doc: FakeDoc,
    private readonly focusPredicate: (callCount: number) => boolean = () => true,
  ) {}

  focus(): void {
    this.focusCalls += 1;
    if (this.doc.activeElement === this || !this.focusPredicate(this.focusCalls)) return;
    const previous = this.doc.activeElement;
    this.doc.activeElement = null;
    if (previous instanceof FakeFocusable) previous.emit("blur", this);
    this.doc.activeElement = this;
    this.emit("focus", previous);
  }

  blur(): void {
    this.blurCalls += 1;
    if (this.doc.activeElement === this) {
      this.doc.activeElement = null;
    }
  }

  private listeners = new Map<string, Set<(event: FocusEvent) => void>>();

  addEventListener(type: string, listener: (event: FocusEvent) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: FocusEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, relatedTarget: unknown = null): void {
    const event = { type, target: this, relatedTarget } as unknown as FocusEvent;
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

function withFakeDocument(run: (doc: FakeDoc) => void): void {
  const fakeDocument: FakeDoc = { activeElement: null };
  const originalDocument = globalThis.document;
  globalThis.document = fakeDocument as unknown as Document;
  try {
    run(fakeDocument);
  } finally {
    globalThis.document = originalDocument;
  }
}

function createFocusHarness(canvas: FakeFocusable, imeInput: FakeFocusable | null) {
  const sent: string[] = [];
  const cleanupCanvasFns: Array<() => void> = [];
  const handlers = createLifecycleCanvasHandlers({
    attachCanvasEvents: true,
    cleanupCanvasFns,
    getCanvas: () => canvas as unknown as HTMLCanvasElement,
    imeInput: imeInput as unknown as HTMLTextAreaElement | null,
    getInputHandler: () => ({ isFocusReporting: () => true }),
    sendKeyInput: (text: string) => {
      sent.push(text);
    },
    setIsFocused: () => {},
    markNeedsRender: () => {},
    resetLastRenderTime: () => {},
  } as never);
  handlers.bindFocusEvents();
  return { handlers, sent, cleanupCanvasFns };
}

test("focusTypingInput retries IME focus when first focus attempt is ignored", () => {
  const fakeDocument: FakeDoc = { activeElement: null };
  const originalDocument = (globalThis as { document?: Document }).document;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalSetTimeout = globalThis.setTimeout;

  (globalThis as { document?: Document }).document = fakeDocument as unknown as Document;
  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  }) as typeof requestAnimationFrame;
  globalThis.setTimeout = ((handler: TimerHandler) => {
    if (typeof handler === "function") {
      handler();
    }
    return 1 as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;

  try {
    const canvas = new FakeFocusable(fakeDocument);
    const imeInput = new FakeFocusable(fakeDocument, (callCount) => callCount >= 2);
    const handlers = createLifecycleCanvasHandlers({
      getCanvas: () => canvas as unknown as HTMLCanvasElement,
      imeInput: imeInput as unknown as HTMLTextAreaElement,
    } as never);

    handlers.focusTypingInput();

    expect(canvas.focusCalls).toBe(0);
    expect(imeInput.focusCalls).toBeGreaterThanOrEqual(2);
    expect(fakeDocument.activeElement).toBe(imeInput);
  } finally {
    (globalThis as { document?: Document }).document = originalDocument;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.setTimeout = originalSetTimeout;
  }
});

test("focusing again during a composition does not blur the IME input", () => {
  withFakeDocument((doc) => {
    const canvas = new FakeFocusable(doc);
    const imeInput = new FakeFocusable(doc);
    const { handlers, sent } = createFocusHarness(canvas, imeInput);
    imeInput.focus();
    sent.length = 0;
    let blurs = 0;
    imeInput.addEventListener("blur", () => {
      blurs += 1;
    });

    handlers.focusTypingInput();
    handlers.focus();
    canvas.emit("pointerdown");

    expect(blurs).toBe(0);
    expect(canvas.focusCalls).toBe(0);
    expect(doc.activeElement).toBe(imeInput);
    expect(sent).toEqual([]);
  });
});

test("the terminal reports one focus in and one focus out for its canvas and IME input", () => {
  withFakeDocument((doc) => {
    const canvas = new FakeFocusable(doc);
    const imeInput = new FakeFocusable(doc);
    const other = new FakeFocusable(doc);
    const { handlers, sent, cleanupCanvasFns } = createFocusHarness(canvas, imeInput);

    for (const enter of [() => handlers.focus(), () => canvas.focus()]) {
      other.focus();
      sent.length = 0;
      enter();
      expect(doc.activeElement).toBe(imeInput);
      expect(sent).toEqual(["\x1b[I"]);

      canvas.focus();
      expect(doc.activeElement).toBe(imeInput);
      expect(sent).toEqual(["\x1b[I"]);

      other.focus();
      expect(sent).toEqual(["\x1b[I", "\x1b[O"]);
    }

    for (const cleanup of cleanupCanvasFns) cleanup();
    sent.length = 0;
    imeInput.focus();
    expect(sent).toEqual([]);
  });
});

test("window blur and return report focus out and in", () => {
  withFakeDocument((doc) => {
    const imeInput = new FakeFocusable(doc);
    const { sent } = createFocusHarness(new FakeFocusable(doc), imeInput);
    imeInput.focus();
    sent.length = 0;

    // The input stays document.activeElement while the window is inactive.
    imeInput.emit("blur");
    imeInput.emit("focus");

    expect(sent).toEqual(["\x1b[O", "\x1b[I"]);
  });
});

test("focusTypingInput focuses the canvas without an IME input", () => {
  withFakeDocument((doc) => {
    const canvas = new FakeFocusable(doc);
    const { handlers, sent } = createFocusHarness(canvas, null);

    handlers.focusTypingInput();

    expect(doc.activeElement).toBe(canvas);
    expect(sent).toEqual(["\x1b[I"]);
  });
});
