import { expect, test } from "bun:test";
import { cursorSpan } from "../src/runtime/create-runtime/render-tick-cursor";

const grid = { cols: 3, rows: 2, wide: Uint8Array.of(0, 0, 1, 1, 2, 0) };

test("either half of a wide character paints the same span without moving the cursor", () => {
  const lead = { row: 1, col: 0, wideTail: false };
  const tail = Object.freeze({ row: 1, col: 1, wideTail: true });
  const expected = { row: 1, col: 0, wide: true };
  expect(cursorSpan(grid, lead)).toEqual(expected);
  expect(cursorSpan(grid, tail)).toEqual(expected);
  expect(cursorSpan({ ...grid, wide: null }, lead)?.wide).toBe(false);
  expect(cursorSpan({ ...grid, wide: null }, tail)).toEqual(expected);
});

test("cursor spans stay inside the grid", () => {
  const pos = { row: 0, col: 2, wideTail: false };
  expect(cursorSpan(grid, pos)?.wide).toBe(false);
  expect(cursorSpan(grid, { ...pos, row: 1 })?.wide).toBe(false);
  expect(cursorSpan(grid, { ...pos, col: 3, wideTail: true })).toBeNull();
  expect(cursorSpan(grid, null)).toBeNull();
});
