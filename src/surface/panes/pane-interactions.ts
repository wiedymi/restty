import type { PaneContextMenuController } from "./context-menu";
import type {
  ResttyPaneContextMenuOptions,
  ResttyPaneDefinition,
  ResttyPaneManager,
} from "./types";

function isPaneFocusElement(pane: ResttyPaneDefinition, target: EventTarget | null): boolean {
  return target !== null && (target === pane.focusTarget || target === pane.imeInput);
}

/** Focus a pane, marking it here only when it already has DOM focus and no focus event follows. */
export function focusPane(
  pane: ResttyPaneDefinition & { focus: () => void },
  markPaneFocused: (id: number) => void,
): void {
  const hadFocus = isPaneFocusElement(pane, document.activeElement);
  pane.focus();
  if (hadFocus) markPaneFocused(pane.id);
}

export function createPaneInteractions<TPane extends ResttyPaneDefinition>(options: {
  contextMenu: ResttyPaneContextMenuOptions<TPane> | null | undefined;
  contextMenuController: PaneContextMenuController<TPane> | null;
  getManager: () => ResttyPaneManager<TPane>;
  markPaneFocused: (id: number) => void;
}) {
  const paneCleanupFns = new Map<number, Array<() => void>>();

  const bindPaneInteractions = (pane: TPane) => {
    const cleanupFns: Array<() => void> = [];
    const { id, container } = pane;

    const onPointerDown = () => {
      options.markPaneFocused(id);
    };
    container.addEventListener("pointerdown", onPointerDown);
    cleanupFns.push(() => {
      container.removeEventListener("pointerdown", onPointerDown);
    });

    const { focusTarget, imeInput } = pane;
    let leftWithWindow = false;
    const onBlur = () => {
      // The active element only stays in place when the whole window loses focus.
      leftWithWindow = isPaneFocusElement(pane, document.activeElement);
    };
    const onFocus = (event: FocusEvent) => {
      // The focus target and the IME input share one focus.
      if (isPaneFocusElement(pane, event.relatedTarget)) return;
      const returning = leftWithWindow && event.relatedTarget === null;
      leftWithWindow = false;
      if (!returning) options.markPaneFocused(id);
    };
    for (const target of [focusTarget, imeInput]) {
      if (!target) continue;
      target.addEventListener("focus", onFocus);
      target.addEventListener("blur", onBlur);
      cleanupFns.push(() => {
        target.removeEventListener("focus", onFocus);
        target.removeEventListener("blur", onBlur);
      });
    }

    if (options.contextMenu) {
      const onContextMenu = (event: MouseEvent) => {
        if (event.defaultPrevented) return;
        if (options.contextMenu?.canOpen && !options.contextMenu.canOpen(event, pane)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        options.markPaneFocused(id);
        options.contextMenuController?.show(
          pane,
          event.clientX,
          event.clientY,
          options.getManager(),
        );
      };
      container.addEventListener("contextmenu", onContextMenu);
      cleanupFns.push(() => {
        container.removeEventListener("contextmenu", onContextMenu);
      });
    }

    paneCleanupFns.set(id, cleanupFns);
  };

  const cleanupPaneInteractions = (id: number) => {
    const cleanupFns = paneCleanupFns.get(id) ?? [];
    paneCleanupFns.delete(id);
    for (const cleanup of cleanupFns) {
      cleanup();
    }
  };

  return {
    bindPaneInteractions,
    cleanupPaneInteractions,
  };
}
