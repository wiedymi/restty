import { expect, test } from "bun:test";
import { createLifecycleCanvasHandlers } from "../src/runtime/create-runtime/lifecycle-theme-size/canvas";

test("hidden canvas defers a forced grid refresh until the first usable measurement", () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { devicePixelRatio: 1 } });
  try {
    const rect = { width: 800, height: 480 };
    const canvas = { ...rect, getBoundingClientRect: () => rect };
    const resizeState = { cols: 80, rows: 24 };
    const grids: number[] = [];
    const { updateSize } = createLifecycleCanvasHandlers({
      getCanvas: () => canvas,
      getCurrentDpr: () => 1,
      setCurrentDpr() {},
      resizeState,
      computeCellMetrics: () => ({ cellW: 20, cellH: 20 }),
      updateGrid: () => grids.push(resizeState.cols),
      markNeedsRender() {},
      resetLastRenderTime() {},
    } as never);

    rect.width = 0;
    updateSize(true);
    rect.height = 0;
    updateSize();
    rect.width = 800;
    updateSize();
    expect([canvas.width, canvas.height]).toEqual([800, 480]);
    expect(grids).toEqual([]);

    rect.height = 480;
    updateSize();
    updateSize();
    expect(grids).toEqual([40]);

    rect.width = 1000;
    updateSize();
    expect(grids).toEqual([40, 50]);
  } finally {
    if (saved) Object.defineProperty(globalThis, "window", saved);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
