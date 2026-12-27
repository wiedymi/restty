export type KeySequence = {
  code: number;
  final: string;
};

/**
 * CSI number and final byte of the keys that carry their modifiers as
 * `CSI code ; modifiers final`, in both the legacy and the Kitty encoding.
 */
export const FUNCTION_KEYS: Record<string, KeySequence> = {
  Insert: { code: 2, final: "~" },
  Delete: { code: 3, final: "~" },
  Del: { code: 3, final: "~" },
  ArrowLeft: { code: 1, final: "D" },
  ArrowRight: { code: 1, final: "C" },
  ArrowUp: { code: 1, final: "A" },
  ArrowDown: { code: 1, final: "B" },
  PageUp: { code: 5, final: "~" },
  PageDown: { code: 6, final: "~" },
  Home: { code: 1, final: "H" },
  End: { code: 1, final: "F" },
  F1: { code: 1, final: "P" },
  F2: { code: 1, final: "Q" },
  // Not CSI R: that is a cursor position report.
  F3: { code: 13, final: "~" },
  F4: { code: 1, final: "S" },
  F5: { code: 15, final: "~" },
  F6: { code: 17, final: "~" },
  F7: { code: 18, final: "~" },
  F8: { code: 19, final: "~" },
  F9: { code: 20, final: "~" },
  F10: { code: 21, final: "~" },
  F11: { code: 23, final: "~" },
  F12: { code: 24, final: "~" },
};
