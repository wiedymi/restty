import { expect, test } from "bun:test";
import { encodeBeforeInput, encodeKeyEvent, mapKeyForPty, sequences } from "../src/input/keymap";

type KeyEventOverrides = Partial<KeyboardEvent> & {
  key: string;
  code?: string;
};

function keyEvent(overrides: KeyEventOverrides): KeyboardEvent {
  const base = {
    key: overrides.key,
    code: overrides.code ?? "",
    type: overrides.type ?? "keydown",
    repeat: overrides.repeat ?? false,
    isComposing: overrides.isComposing ?? false,
    ctrlKey: overrides.ctrlKey ?? false,
    altKey: overrides.altKey ?? false,
    shiftKey: overrides.shiftKey ?? false,
    metaKey: overrides.metaKey ?? false,
    getModifierState: (_mod: string) => false,
  };
  return { ...base, ...overrides } as KeyboardEvent;
}

type BeforeInputOverrides = Partial<InputEvent> & {
  inputType: string;
  data?: string | null;
};

function beforeInputEvent(overrides: BeforeInputOverrides): InputEvent {
  const base = {
    inputType: overrides.inputType,
    data: overrides.data ?? null,
    dataTransfer: null,
  };
  return { ...base, ...overrides } as InputEvent;
}

test("default keymap emits terminal-standard backspace/delete", () => {
  expect(encodeKeyEvent(keyEvent({ key: "Backspace", code: "Backspace" }))).toBe("\x7f");
  expect(encodeKeyEvent(keyEvent({ key: "Delete", code: "Delete" }))).toBe("\x1b[3~");
  expect(sequences.backspace).toBe("\x7f");
  expect(sequences.delete).toBe("\x1b[3~");
});

test("default keymap supports shell line start and end bindings", () => {
  expect(encodeKeyEvent(keyEvent({ key: "a", code: "KeyA", ctrlKey: true }))).toBe("\x01");
  expect(encodeKeyEvent(keyEvent({ key: "e", code: "KeyE", ctrlKey: true }))).toBe("\x05");
  expect(encodeKeyEvent(keyEvent({ key: "Home", code: "Home" }))).toBe("\x1b[H");
  expect(encodeKeyEvent(keyEvent({ key: "End", code: "End" }))).toBe("\x1b[F");
});

test("default keymap supports shell word navigation shortcuts", () => {
  expect(encodeKeyEvent(keyEvent({ key: "ArrowLeft", code: "ArrowLeft", ctrlKey: true }))).toBe(
    "\x1bb",
  );
  expect(encodeKeyEvent(keyEvent({ key: "ArrowRight", code: "ArrowRight", ctrlKey: true }))).toBe(
    "\x1bf",
  );
  expect(encodeKeyEvent(keyEvent({ key: "ArrowLeft", code: "ArrowLeft", metaKey: true }))).toBe(
    "\x1bb",
  );
  expect(encodeKeyEvent(keyEvent({ key: "ArrowRight", code: "ArrowRight", metaKey: true }))).toBe(
    "\x1bf",
  );
  expect(
    encodeKeyEvent(
      keyEvent({ key: "ArrowLeft", code: "ArrowLeft", ctrlKey: true, shiftKey: true }),
    ),
  ).toBe("\x1b[1;6D");
});

test("default keymap keeps non-navigation command shortcuts local", () => {
  expect(encodeKeyEvent(keyEvent({ key: "d", code: "KeyD", metaKey: true }))).toBe("");
});

const MODIFIER_SETS = [
  { code: 2, shiftKey: true },
  { code: 3, altKey: true },
  { code: 4, shiftKey: true, altKey: true },
  { code: 5, ctrlKey: true },
  { code: 6, shiftKey: true, ctrlKey: true },
  { code: 7, altKey: true, ctrlKey: true },
  { code: 8, shiftKey: true, altKey: true, ctrlKey: true },
];

test.each([
  ["F1", "\x1bOP", "1", "P"],
  ["F2", "\x1bOQ", "1", "Q"],
  ["F3", "\x1bOR", "13", "~"],
  ["F4", "\x1bOS", "1", "S"],
  ["F5", "\x1b[15~", "15", "~"],
  ["F6", "\x1b[17~", "17", "~"],
  ["F7", "\x1b[18~", "18", "~"],
  ["F8", "\x1b[19~", "19", "~"],
  ["F9", "\x1b[20~", "20", "~"],
  ["F10", "\x1b[21~", "21", "~"],
  ["F11", "\x1b[23~", "23", "~"],
  ["F12", "\x1b[24~", "24", "~"],
  ["Insert", "\x1b[2~", "2", "~"],
  ["Delete", "\x1b[3~", "3", "~"],
  ["PageUp", "\x1b[5~", "5", "~"],
  ["PageDown", "\x1b[6~", "6", "~"],
  ["Home", "\x1b[H", "1", "H"],
  ["End", "\x1b[F", "1", "F"],
  ["ArrowUp", "\x1b[A", "1", "A"],
  ["ArrowDown", "\x1b[B", "1", "B"],
])("default keymap sends modifiers with %s", (key, plain, number, final) => {
  expect(encodeKeyEvent(keyEvent({ key, code: key }))).toBe(plain);
  for (const { code, ...modifiers } of MODIFIER_SETS) {
    const seq = encodeKeyEvent(keyEvent({ key, code: key, ...modifiers }));
    expect(seq).toBe(`\x1b[${number};${code}${final}`);
    expect(mapKeyForPty(seq)).toBe(seq);
  }
});

test.each([
  // Hangul, Cyrillic, Greek, Hebrew and Thai layouts use the physical key.
  ["ㅋ", "KeyZ", { ctrlKey: true }, "\x1a"],
  ["ㅊ", "KeyC", { ctrlKey: true, altKey: true }, "\x1b\x03"],
  ["ㅠ", "KeyB", { altKey: true }, "\x1bb"],
  ["ㅃ", "KeyQ", { altKey: true, shiftKey: true }, "\x1bQ"],
  ["с", "KeyC", { ctrlKey: true }, "\x03"],
  ["ъ", "BracketRight", { ctrlKey: true }, "\x1d"],
  ["Ю", "Period", { altKey: true, shiftKey: true }, "\x1b>"],
  ["ψ", "KeyC", { ctrlKey: true }, "\x03"],
  ["ב", "KeyC", { ctrlKey: true }, "\x03"],
  ["ิ", "KeyB", { altKey: true }, "\x1bb"],
  // Latin layouts use the typed character: AZERTY, Dvorak, Belgian, Hungarian.
  ["a", "KeyQ", { ctrlKey: true }, "\x01"],
  ["z", "KeyW", { altKey: true }, "\x1bz"],
  ["é", "Digit2", { altKey: true }, "\x1bé"],
  ["j", "KeyC", { ctrlKey: true }, "\x0a"],
  ["µ", "Backslash", { altKey: true }, "\x1bµ"],
  ["ő", "BracketLeft", { altKey: true }, "\x1bő"],
  ["F", "KeyF", { altKey: true, shiftKey: true }, "\x1bF"],
  // Without Ctrl or Alt the key is text.
  ["ㅋ", "KeyZ", {}, "ㅋ"],
  ["F", "KeyF", { shiftKey: true }, "F"],
] as const)("default keymap encodes %s on %s with %o", (key, code, modifiers, expected) => {
  expect(encodeKeyEvent(keyEvent({ key, code, ...modifiers }))).toBe(expected);
});

test("default keymap sends Ctrl+Shift+letter as CSI u for every letter", () => {
  for (const letter of "abcdefghijklmnopqrstuvwxyz") {
    const upper = letter.toUpperCase();
    const init = { key: upper, code: `Key${upper}`, ctrlKey: true, shiftKey: true };
    const seq = `\x1b[${letter.charCodeAt(0)};6u`;
    expect(encodeKeyEvent(keyEvent(init))).toBe(seq);
    expect(mapKeyForPty(seq)).toBe(seq);
    expect(encodeKeyEvent(keyEvent({ ...init, altKey: true }))).toBe(
      `\x1b[${letter.charCodeAt(0)};8u`,
    );
  }
});

test.each([
  // The letter is the typed one on Latin layouts (AZERTY, Dvorak), else the physical key.
  ["A", "KeyQ", {}, "\x1b[97;6u"],
  ["J", "KeyC", {}, "\x1b[106;6u"],
  ["ㅋ", "KeyZ", {}, "\x1b[122;6u"],
  ["ㅃ", "KeyQ", { altKey: true }, "\x1b[113;8u"],
  ["Я", "KeyZ", {}, "\x1b[122;6u"],
  // Shift only typed the character.
  ["@", "Digit2", {}, "\x1b[64;5u"],
  ["@", "Digit2", { altKey: true }, "\x1b[64;7u"],
  ["_", "Minus", {}, "\x1f"],
  ["_", "Minus", { altKey: true }, "\x1b\x1f"],
  ["^", "Digit6", {}, "\x1e"],
  ["?", "Slash", {}, "\x7f"],
  [" ", "Space", {}, "\x00"],
  // Caps Lock: on with Shift, on without Shift.
  ["z", "KeyZ", {}, "\x1a"],
  ["Z", "KeyZ", { shiftKey: false }, "\x1a"],
  ["z", "KeyZ", { shiftKey: false }, "\x1a"],
  ["@", "KeyQ", { shiftKey: false }, "\x00"],
] as const)("default keymap encodes Ctrl+Shift with %s on %s, %o", (key, code, modifiers, seq) => {
  const init = { key, code, ctrlKey: true, shiftKey: true, ...modifiers };
  expect(encodeKeyEvent(keyEvent(init))).toBe(seq);
});

test("Ctrl+Shift+letter stays text when Ctrl combos are disabled", () => {
  const event = keyEvent({ key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true });
  expect(encodeKeyEvent(event, { enableCtrlCombos: false })).toBe("Z");
});

test("beforeinput delete events map to terminal-standard sequences", () => {
  expect(encodeBeforeInput(beforeInputEvent({ inputType: "deleteContentBackward" }))).toBe("\x7f");
  expect(encodeBeforeInput(beforeInputEvent({ inputType: "deleteContentForward" }))).toBe(
    "\x1b[3~",
  );
  expect(encodeBeforeInput(beforeInputEvent({ inputType: "deleteWordBackward" }))).toBe("\x7f");
  expect(encodeBeforeInput(beforeInputEvent({ inputType: "deleteWordForward" }))).toBe("\x1b[3~");
  expect(encodeBeforeInput(beforeInputEvent({ inputType: "insertParagraph" }))).toBe("\r");
});

test("mapKeyForPty normalizes legacy delete/backspace payloads", () => {
  expect(mapKeyForPty("\x08")).toBe("\x7f");
  expect(mapKeyForPty("\x08\x1b[P")).toBe("\x7f");
  expect(mapKeyForPty("\x1b[P")).toBe("\x1b[3~");
  expect(mapKeyForPty("\r\n")).toBe("\r");
});

test("mapKeyForPty normalizes only legacy-compatible kitty key payloads", () => {
  expect(mapKeyForPty("\x1b[127u")).toBe("\x7f");
  expect(mapKeyForPty("\x1b[127;1u")).toBe("\x7f");
  expect(mapKeyForPty("\x1b[127;1:1u")).toBe("\x7f");
  expect(mapKeyForPty("\x1b[13u")).toBe("\r");
  expect(mapKeyForPty("\x1b[3;1:1~")).toBe("\x1b[3~");
  expect(mapKeyForPty("\x1b[13;2u")).toBe("\x1b[13;2u");
  expect(mapKeyForPty("\x1b[9;2u")).toBe("\x1b[9;2u");
  expect(mapKeyForPty("\x1b[3;2~")).toBe("\x1b[3;2~");
  expect(mapKeyForPty("\x1b[127;1:3u")).toBe("\x1b[127;1:3u");
  expect(mapKeyForPty("\x1b[3;1:3~")).toBe("\x1b[3;1:3~");
});
