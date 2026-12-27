import { expect, test } from "bun:test";
import { createPaneInteractions, focusPane } from "../src/surface/panes/pane-interactions";
import type {
  ResttyPaneContextMenuOptions,
  ResttyPaneDefinition,
  ResttyPaneManager,
} from "../src/surface/panes/types";

type Listener = EventListenerOrEventListenerObject;

class FakeDiv {
  private listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener | null): void {
    if (!listener) return;
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set<Listener>();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener | null): void {
    if (!listener) return;
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: Event): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of set) {
      if (typeof listener === "function") {
        listener(event);
      } else {
        listener.handleEvent(event);
      }
    }
  }
}

function createContextMenuEvent(defaultPrevented = false): {
  event: MouseEvent;
  prevented: () => boolean;
  stopped: () => boolean;
} {
  let prevented = false;
  let stopped = false;
  const event = {
    clientX: 16,
    clientY: 24,
    defaultPrevented,
    preventDefault: () => {
      prevented = true;
    },
    stopPropagation: () => {
      stopped = true;
    },
  } as MouseEvent;
  return {
    event,
    prevented: () => prevented,
    stopped: () => stopped,
  };
}

test("createPaneInteractions ignores context menu events already handled by children", () => {
  const container = new FakeDiv();
  const pane: ResttyPaneDefinition = {
    id: 11,
    container: container as unknown as HTMLDivElement,
    focusTarget: null,
  };
  const managerStub = {} as ResttyPaneManager<ResttyPaneDefinition>;

  let canOpenCalls = 0;
  const contextMenu: ResttyPaneContextMenuOptions<ResttyPaneDefinition> = {
    canOpen: () => {
      canOpenCalls += 1;
      return true;
    },
    getItems: () => [],
  };

  let showCalls = 0;
  const interactions = createPaneInteractions({
    contextMenu,
    contextMenuController: {
      element: {} as HTMLDivElement,
      isOpen: () => false,
      containsTarget: () => false,
      show: () => {
        showCalls += 1;
      },
      hide: () => {},
      destroy: () => {},
    },
    getManager: () => managerStub,
    markPaneFocused: () => {},
  });

  interactions.bindPaneInteractions(pane);

  const event = createContextMenuEvent(true);
  container.emit("contextmenu", event.event as unknown as Event);

  expect(canOpenCalls).toBe(0);
  expect(showCalls).toBe(0);
  expect(event.prevented()).toBe(false);
  expect(event.stopped()).toBe(false);
});

test("createPaneInteractions opens context menu for non-prevented events", () => {
  const container = new FakeDiv();
  const pane: ResttyPaneDefinition = {
    id: 7,
    container: container as unknown as HTMLDivElement,
    focusTarget: null,
  };
  const managerStub = {} as ResttyPaneManager<ResttyPaneDefinition>;

  let focusedPaneId: number | null = null;
  let showCalls = 0;

  const interactions = createPaneInteractions({
    contextMenu: {
      canOpen: () => true,
      getItems: () => [],
    },
    contextMenuController: {
      element: {} as HTMLDivElement,
      isOpen: () => false,
      containsTarget: () => false,
      show: () => {
        showCalls += 1;
      },
      hide: () => {},
      destroy: () => {},
    },
    getManager: () => managerStub,
    markPaneFocused: (id) => {
      focusedPaneId = id;
    },
  });

  interactions.bindPaneInteractions(pane);

  const event = createContextMenuEvent(false);
  container.emit("contextmenu", event.event as unknown as Event);

  expect(focusedPaneId).toBe(7);
  expect(showCalls).toBe(1);
  expect(event.prevented()).toBe(true);
  expect(event.stopped()).toBe(true);
});

function withActiveElement(run: (setActive: (element: unknown) => void) => void): void {
  const originalDocument = globalThis.document;
  const fakeDocument = { activeElement: null as unknown };
  globalThis.document = fakeDocument as unknown as Document;
  try {
    run((element) => {
      fakeDocument.activeElement = element;
    });
  } finally {
    globalThis.document = originalDocument;
  }
}

test("createPaneInteractions marks the pane when its canvas or IME input gains focus", () => {
  const focusTarget = new FakeDiv();
  const imeInput = new FakeDiv();
  const marked: number[] = [];
  const interactions = createPaneInteractions({
    contextMenu: null,
    contextMenuController: null,
    getManager: () => ({}) as ResttyPaneManager<ResttyPaneDefinition>,
    markPaneFocused: (id) => {
      marked.push(id);
    },
  });
  interactions.bindPaneInteractions({
    id: 3,
    container: new FakeDiv() as unknown as HTMLDivElement,
    focusTarget: focusTarget as unknown as HTMLElement,
    imeInput: imeInput as unknown as HTMLElement,
  });

  focusTarget.emit("focus", { relatedTarget: null } as FocusEvent);
  imeInput.emit("focus", { relatedTarget: null } as FocusEvent);
  expect(marked).toEqual([3, 3]);

  // Moving between the two is not a new focus.
  imeInput.emit("focus", { relatedTarget: focusTarget } as unknown as FocusEvent);
  focusTarget.emit("focus", { relatedTarget: imeInput } as unknown as FocusEvent);
  expect(marked).toEqual([3, 3]);

  interactions.cleanupPaneInteractions(3);
  imeInput.emit("focus", { relatedTarget: null } as FocusEvent);
  expect(marked).toEqual([3, 3]);
});

test("returning to the window does not mark the pane again", () => {
  withActiveElement((setActive) => {
    const imeInput = new FakeDiv();
    const marked: number[] = [];
    createPaneInteractions({
      contextMenu: null,
      contextMenuController: null,
      getManager: () => ({}) as ResttyPaneManager<ResttyPaneDefinition>,
      markPaneFocused: (id) => {
        marked.push(id);
      },
    }).bindPaneInteractions({
      id: 3,
      container: new FakeDiv() as unknown as HTMLDivElement,
      imeInput: imeInput as unknown as HTMLElement,
    });

    // Window blur keeps the input as document.activeElement.
    setActive(imeInput);
    imeInput.emit("blur", { relatedTarget: null } as FocusEvent);
    imeInput.emit("focus", { relatedTarget: null } as FocusEvent);
    expect(marked).toEqual([]);

    // Focus moving out of the pane and back marks it.
    setActive(null);
    imeInput.emit("blur", { relatedTarget: null } as FocusEvent);
    setActive(imeInput);
    imeInput.emit("focus", { relatedTarget: null } as FocusEvent);
    expect(marked).toEqual([3]);
  });
});

test("focusPane marks a pane once whether or not it already has DOM focus", () => {
  withActiveElement((setActive) => {
    const imeInput = new FakeDiv();
    const marked: number[] = [];
    const markPaneFocused = (id: number) => {
      marked.push(id);
    };
    let focusable = false;
    const pane = {
      id: 3,
      container: new FakeDiv() as unknown as HTMLDivElement,
      imeInput: imeInput as unknown as HTMLElement,
      focus: () => {
        if (!focusable || document.activeElement === pane.imeInput) return;
        setActive(imeInput);
        imeInput.emit("focus", { relatedTarget: null } as FocusEvent);
      },
    };
    createPaneInteractions({
      contextMenu: null,
      contextMenuController: null,
      getManager: () => ({}) as ResttyPaneManager<ResttyPaneDefinition>,
      markPaneFocused,
    }).bindPaneInteractions(pane);

    focusPane(pane, markPaneFocused);
    expect(marked).toEqual([]);

    focusable = true;
    focusPane(pane, markPaneFocused);
    expect(marked).toEqual([3]);

    focusPane(pane, markPaneFocused);
    expect(marked).toEqual([3, 3]);
  });
});
