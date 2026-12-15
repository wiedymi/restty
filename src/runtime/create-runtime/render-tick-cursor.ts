import type { RenderState } from "../../wasm";
import type { CursorPosition } from "./render-tick-webgpu.types";

export type CursorCell = { row: number; col: number; wide: boolean };

// Keep the logical position for reporting and IME. Glyph inversion and the
// cursor rectangle must agree on the visual span, whichever half is addressed.
export function resolveCursorCell(
  position: CursorPosition,
  { rows, cols, wide }: Pick<RenderState, "rows" | "cols" | "wide">,
): CursorCell {
  const { row, col, wideTail } = position;
  if (wideTail && col > 0) return { row, col: col - 1, wide: true };
  const wideLead =
    row >= 0 && row < rows && col >= 0 && col + 1 < cols && wide?.[row * cols + col] === 1;
  return { row, col, wide: wideLead };
}
