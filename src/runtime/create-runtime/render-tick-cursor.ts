import type { RenderState } from "../../wasm";
import type { CursorPosition } from "./render-tick-webgpu.types";

export type CursorCell = { row: number; col: number; wide: boolean };

// Resolve the painted cells separately from the logical cursor used for IME and reporting.
export function cursorSpan(
  grid: Pick<RenderState, "rows" | "cols" | "wide">,
  position: CursorPosition | null,
): CursorCell | null {
  if (!position) return null;
  const { row, col, wideTail } = position;
  if (row < 0 || row >= grid.rows || col < 0 || col >= grid.cols) return null;

  const tail = wideTail && col > 0;
  const lead = col + 1 < grid.cols && grid.wide?.[row * grid.cols + col] === 1;
  return { row, col: tail ? col - 1 : col, wide: tail || lead };
}
