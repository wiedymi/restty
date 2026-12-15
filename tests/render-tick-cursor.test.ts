import { expect, test } from "bun:test";
import { resolveCursorCell } from "../src/runtime/create-runtime/render-tick-cursor";

const grid = { rows: 2, cols: 4, wide: new Uint8Array([0, 0, 0, 0, 0, 1, 2, 0]) };

test("both halves of a wide glyph resolve to the same two-cell cursor", () => {
  const span = { row: 1, col: 1, wide: true };
  expect(resolveCursorCell({ row: 1, col: 1, wideTail: false }, grid)).toEqual(span);
  expect(resolveCursorCell({ row: 1, col: 2, wideTail: true }, grid)).toEqual(span);
});

test("a narrow cell or missing width map keeps a one-cell cursor", () => {
  const pos = { row: 0, col: 1, wideTail: false };
  expect(resolveCursorCell(pos, grid)).toEqual({ row: 0, col: 1, wide: false });
  expect(resolveCursorCell({ ...pos, row: 1 }, { ...grid, wide: null }).wide).toBe(false);
});

test("a cursor does not cross a row boundary", () => {
  const clipped = { rows: 1, cols: 2, wide: new Uint8Array([0, 1]) };
  expect(resolveCursorCell({ row: 0, col: 1, wideTail: false }, clipped).wide).toBe(false);
  expect(resolveCursorCell({ row: 0, col: 0, wideTail: true }, clipped).col).toBe(0);
});
