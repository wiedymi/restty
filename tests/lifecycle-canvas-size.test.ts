import { expect, test } from "bun:test";
import { createLifecycleCanvasHandlers } from "../src/runtime/create-runtime/lifecycle-theme-size/canvas";

test("updateSize preserves the grid while hidden and resizes once measurable again", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { devicePixelRatio: 2 } });
  try {
    let rect = { width: 0, height: 0 };
    const canvas = { width: 800, height: 480, getBoundingClientRect: () => rect };
    const resizeState = { cols: 80, rows: 24 };
    let updates = 0;
    const { updateSize } = createLifecycleCanvasHandlers({
      getCanvas: () => canvas,
      getCurrentDpr: () => 2,
      setCurrentDpr: () => {},
      resizeState,
      computeCellMetrics: () => ({ cellW: 10, cellH: 20 }),
      updateGrid: () => updates++,
      markNeedsRender: () => {},
      resetLastRenderTime: () => {},
    } as never);

    updateSize();
    rect = { width: 0, height: 300 };
    updateSize(true);
    rect = { width: 500, height: 0 };
    updateSize(true);
    expect([canvas.width, canvas.height]).toEqual([800, 480]);
    expect(resizeState).toEqual({ cols: 80, rows: 24 });
    expect(updates).toBe(0);

    rect = { width: 500, height: 300 };
    updateSize();
    expect([canvas.width, canvas.height]).toEqual([1000, 600]);
    expect([resizeState.cols, resizeState.rows]).toEqual([100, 30]);
    expect(updates).toBe(1);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
