import type { CellPosition, CursorPosition, DesktopNotification, WindowOp } from "../types";
import type { MouseController } from "../mouse";
import {
  applyTrackedPrivateModes,
  deriveAltScreen,
  handleCoreCsiSequence,
  handleWindowOpSequence,
} from "./csi";
import { handleOscSequence } from "./osc";
import { createPromptState, isPromptClickEventsEnabled, observeOscPromptState } from "./prompt";

function normalizeCursorPosition(value: CursorPosition | null | undefined): CursorPosition | null {
  if (!value) return null;
  const row = Number(value.row);
  const col = Number(value.col);
  if (!Number.isFinite(row) || !Number.isFinite(col)) return null;
  return {
    row: Math.max(1, Math.floor(row)),
    col: Math.max(1, Math.floor(col)),
  };
}

function resolveCursorStepParam(raw: string | undefined): number {
  if (!raw) return 1;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 1;
  return Math.floor(parsed);
}

function resolveCursorSetParam(raw: string | undefined): number {
  if (!raw) return 1;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.floor(parsed));
}

function applyTextToCursorHint(cursor: CursorPosition, text: string, cols: number): void {
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code === 0x0d) {
      cursor.col = 1;
      continue;
    }
    if (code === 0x0a || code === 0x0b || code === 0x0c) {
      cursor.row += 1;
      continue;
    }
    if (code === 0x08) {
      cursor.col = Math.max(1, cursor.col - 1);
      continue;
    }
    if (code === 0x09) {
      const nextTabCol = Math.floor((cursor.col - 1) / 8) * 8 + 9;
      cursor.col = cols > 0 ? Math.min(cols, nextTabCol) : nextTabCol;
      continue;
    }
    if (code < 0x20 || code === 0x7f) continue;
    cursor.col += 1;
    if (cols > 0 && cursor.col > cols) {
      cursor.col = 1;
      cursor.row += 1;
    }
  }
}

function applyCsiToCursorHint(cursor: CursorPosition, seq: string, cols: number): void {
  if (!seq.startsWith("\x1b[") || seq.length < 3) return;
  const final = seq[seq.length - 1];
  const body = seq.slice(2, -1);
  if (!/^[0-9;]*$/.test(body)) return;
  const parts = body.length ? body.split(";") : [];
  switch (final) {
    case "A": {
      cursor.row = Math.max(1, cursor.row - resolveCursorStepParam(parts[0]));
      return;
    }
    case "B": {
      cursor.row += resolveCursorStepParam(parts[0]);
      return;
    }
    case "C": {
      const next = cursor.col + resolveCursorStepParam(parts[0]);
      cursor.col = cols > 0 ? Math.min(cols, next) : next;
      return;
    }
    case "D": {
      cursor.col = Math.max(1, cursor.col - resolveCursorStepParam(parts[0]));
      return;
    }
    case "E": {
      cursor.row += resolveCursorStepParam(parts[0]);
      cursor.col = 1;
      return;
    }
    case "F": {
      cursor.row = Math.max(1, cursor.row - resolveCursorStepParam(parts[0]));
      cursor.col = 1;
      return;
    }
    case "G": {
      const next = resolveCursorSetParam(parts[0]);
      cursor.col = cols > 0 ? Math.min(cols, next) : next;
      return;
    }
    case "H":
    case "f": {
      cursor.row = resolveCursorSetParam(parts[0]);
      const next = resolveCursorSetParam(parts[1]);
      cursor.col = cols > 0 ? Math.min(cols, next) : next;
      return;
    }
    case "d": {
      cursor.row = resolveCursorSetParam(parts[0]);
      return;
    }
  }
}

/**
 * Construction options for OutputFilter.
 */
export type OutputFilterOptions = {
  /** Provide the current 1-based cursor position for CPR replies. */
  getCursorPosition: () => CursorPosition;
  /** Sink for reply sequences (CPR, DA, OSC color queries). */
  sendReply: (data: string) => void;
  /** MouseController instance for delegating mouse mode toggling. */
  mouse: MouseController;
  /** Provide default colors for OSC 10/11/12 queries (RGB 0-255). */
  getDefaultColors?: () => {
    fg?: [number, number, number];
    bg?: [number, number, number];
    cursor?: [number, number, number];
  };
  /** Handler for OSC 52 clipboard write requests. */
  onClipboardWrite?: (text: string) => void | Promise<void>;
  /** Handler for OSC 52 clipboard read requests. */
  onClipboardRead?: () => string | null | Promise<string | null>;
  /** Handler for window manipulation sequences (CSI ... t). */
  onWindowOp?: (op: WindowOp) => void;
  /** Provider for XTWINOPS report queries (CSI 14/16/18 t). */
  getWindowMetrics?: () => {
    rows: number;
    cols: number;
    widthPx: number;
    heightPx: number;
    cellWidthPx: number;
    cellHeightPx: number;
  };
  /** Maximum buffered CSI/OSC length in UTF-16 code units (default 8 Mi). */
  maxSequenceLength?: number;
  /** Handler for desktop notifications (OSC 9 / OSC 777). */
  onDesktopNotification?: (notification: DesktopNotification) => void;
};

/**
 * Parses output for control queries (CPR/DA) and mouse mode toggles,
 * returning the sanitized output for rendering.
 */
export class OutputFilter {
  // Use the pinned Ghostty core's 8 MiB allocating OSC ceiling as a
  // reference. JavaScript counts UTF-16 code units rather than UTF-8 bytes.
  // This allows long clipboard payloads while bounding unfinished sequences.
  private readonly maxSequenceLength: number;
  // "cut-escape" is an ESC that cut off a dropped sequence.
  private pending: "escape" | "cut-escape" | "csi" | "osc" | "osc-escape" | null = null;
  private remainder = "";
  private discarding = false;
  private getCursorPosition: () => CursorPosition;
  private sendReply: (data: string) => void;
  private mouse: MouseController;
  private altScreen = false;
  private bracketedPaste = false;
  private focusReporting = false;
  private synchronizedOutput = false;
  private coreSyncResetPending = false;
  private windowOpHandler?: (op: WindowOp) => void;
  private getWindowMetrics?: () => {
    rows: number;
    cols: number;
    widthPx: number;
    heightPx: number;
    cellWidthPx: number;
    cellHeightPx: number;
  };
  private clipboardWrite?: (text: string) => void | Promise<void>;
  private clipboardRead?: () => string | null | Promise<string | null>;
  private getDefaultColors?: () => {
    fg?: [number, number, number];
    bg?: [number, number, number];
    cursor?: [number, number, number];
  };
  private desktopNotificationHandler?: (notification: DesktopNotification) => void;
  private promptState = createPromptState();
  private cursorHint: CursorPosition | null = null;

  constructor(options: OutputFilterOptions) {
    const limit = options.maxSequenceLength ?? 8 * 1024 * 1024;
    if (!Number.isSafeInteger(limit) || limit < 2) {
      throw new RangeError("maxSequenceLength must be an integer of at least 2");
    }
    this.maxSequenceLength = limit;
    this.getCursorPosition = options.getCursorPosition;
    this.sendReply = options.sendReply;
    this.mouse = options.mouse;
    this.getDefaultColors = options.getDefaultColors;
    this.clipboardWrite = options.onClipboardWrite;
    this.clipboardRead = options.onClipboardRead;
    this.windowOpHandler = options.onWindowOp;
    this.getWindowMetrics = options.getWindowMetrics;
    this.desktopNotificationHandler = options.onDesktopNotification;
  }

  setCursorProvider(fn: () => CursorPosition) {
    this.getCursorPosition = fn;
    this.cursorHint = null;
  }

  setReplySink(fn: (data: string) => void) {
    this.sendReply = fn;
  }

  setWindowOpHandler(fn: (op: WindowOp) => void) {
    this.windowOpHandler = fn;
  }

  isAltScreen() {
    return this.altScreen;
  }

  isBracketedPaste() {
    return this.bracketedPaste;
  }

  isFocusReporting() {
    return this.focusReporting;
  }

  isSynchronizedOutput() {
    return this.synchronizedOutput;
  }

  /**
   * End synchronized output locally, leaving any unfinished remote sequence
   * intact. The core may hold an open sequence too, so its reset waits for the
   * next forwarded CSI, whose ESC would close that sequence anyway. Only a CSI
   * can observe the mode in the core.
   */
  releaseSynchronizedOutput() {
    if (!this.synchronizedOutput) return;
    this.synchronizedOutput = false;
    this.coreSyncResetPending = true;
  }

  isPromptClickEventsEnabled() {
    return isPromptClickEventsEnabled(this.promptState, this.altScreen);
  }

  encodePromptClickEvent(cell: CellPosition): string {
    if (!this.isPromptClickEventsEnabled()) return "";
    const row = Math.max(1, Math.floor(cell.row) + 1);
    const col = Math.max(1, Math.floor(cell.col) + 1);
    return `\x1b[<0;${col};${row}M`;
  }

  private observeOsc(seq: string) {
    observeOscPromptState(this.promptState, seq);
  }

  private handleOsc(seq: string) {
    return handleOscSequence(seq, {
      sendReply: this.sendReply,
      getDefaultColors: this.getDefaultColors,
      onClipboardWrite: this.clipboardWrite,
      onClipboardRead: this.clipboardRead,
      onDesktopNotification: this.desktopNotificationHandler,
    });
  }

  private handleModeSeq(seq: string) {
    const modeState = {
      bracketedPaste: this.bracketedPaste,
      focusReporting: this.focusReporting,
      synchronizedOutput: this.synchronizedOutput,
    };
    const handled = applyTrackedPrivateModes(seq, modeState);
    this.bracketedPaste = modeState.bracketedPaste;
    this.focusReporting = modeState.focusReporting;
    this.synchronizedOutput = modeState.synchronizedOutput;
    return handled;
  }

  private handleWindowOp(seq: string) {
    return handleWindowOpSequence(seq, {
      sendReply: this.sendReply,
      getWindowMetrics: this.getWindowMetrics,
      onWindowOp: this.windowOpHandler,
    });
  }

  /** Buffer sequence text and return whatever the limit forces out of the buffer. */
  private appendSequence(part: string): string {
    if (this.discarding) return part;
    const sequence = this.remainder + part;
    if (sequence.length <= this.maxSequenceLength) {
      this.remainder = sequence;
      return "";
    }
    this.remainder = "";
    this.discarding = true;
    return sequence;
  }

  private takeSequence(): string | null {
    const sequence = this.discarding ? null : this.remainder;
    this.remainder = "";
    this.discarding = false;
    this.pending = null;
    return sequence;
  }

  filter(output: string) {
    if (!output) return output;
    const metricCols = this.getWindowMetrics?.()?.cols;
    const colsHint =
      Number.isFinite(metricCols) && Number(metricCols) > 1 ? Math.floor(Number(metricCols)) : 0;
    const trackedCursor = this.cursorHint ?? normalizeCursorPosition(this.getCursorPosition()) ?? { row: 1, col: 1 };
    const getReplyCursor = (): CursorPosition => trackedCursor;
    let result = "";
    let i = 0;

    const finishOsc = (terminator: string) => {
      const seq = this.takeSequence();
      if (seq === null) return;
      this.observeOsc(seq);
      if (!this.handleOsc(seq)) {
        result += seq + terminator;
      }
    };

    const finishCsi = () => {
      const seq = this.takeSequence();
      if (seq === null) return;
      this.altScreen = deriveAltScreen(seq, this.altScreen);
      const mouseHandled = this.mouse.handleModeSeq(seq);
      const modeHandled = this.handleModeSeq(seq);
      if (mouseHandled || modeHandled) return;
      if (seq.endsWith("t") && this.handleWindowOp(seq)) return;
      if (!handleCoreCsiSequence(seq, { sendReply: this.sendReply, getCursorPosition: getReplyCursor })) {
        if (this.coreSyncResetPending) {
          this.coreSyncResetPending = false;
          result += "\x1b[?2026l";
        }
        result += seq;
        applyCsiToCursorHint(trackedCursor, seq, colsHint);
      }
    };

    // What a cancelled or oversized sequence leaves behind. Its introducer, the
    // only ESC in sequence text, would have aborted anything the core still has
    // open, so CAN takes its place. C0 controls embedded in CSI are executed
    // independently of the CSI; in OSC they are payload.
    const dropSequence = (text: string | null, osc: boolean) => {
      if (!text) return;
      if (text[0] === "\x1b") result += "\x18";
      if (osc) return;
      for (let j = 0; j < text.length; j += 1) {
        const code = text.charCodeAt(j);
        if (code >= 0x20 || code === 0x1b) continue;
        result += text[j];
        applyTextToCursorHint(trackedCursor, text[j], colsHint);
      }
    };

    while (i < output.length) {
      const ch = output[i];
      if (this.pending === "escape" || this.pending === "cut-escape") {
        if (ch === "[" || ch === "]") {
          this.pending = ch === "[" ? "csi" : "osc";
          this.appendSequence("\x1b" + ch);
          i += 1;
        } else if (ch === "\x1b" && this.pending === "cut-escape") {
          // The drop left the core in ground state, so only the last ESC counts.
          // Forwarding this one could join it to text after an intercepted sequence.
          i += 1;
        } else {
          this.pending = null;
          result += "\x1b";
        }
        continue;
      }
      if (this.pending === "osc-escape") {
        if (ch === "\\") {
          finishOsc("\x1b\\");
          i += 1;
        } else {
          // ESC starts a new control sequence when it is not OSC's ST.
          dropSequence(this.takeSequence(), true);
          this.pending = "cut-escape";
        }
        continue;
      }
      if (this.pending === "csi" || this.pending === "osc") {
        const osc = this.pending === "osc";
        // Scan only the new chunk, never the already buffered prefix.
        let j = i;
        while (j < output.length) {
          const code = output.charCodeAt(j);
          if (code === 0x18 || code === 0x1a || code === 0x1b) break;
          if (osc ? code === 0x07 : code >= 0x40 && code <= 0x7e) break;
          j += 1;
        }
        if (j > i) {
          dropSequence(this.appendSequence(output.slice(i, j)), osc);
        }
        i = j;
        if (i >= output.length) break;
        const code = output.charCodeAt(i);
        if (code === 0x18 || code === 0x1a) {
          // CAN/SUB cancel a pending sequence, including an oversized one.
          dropSequence(this.takeSequence(), osc);
        } else if (code === 0x1b) {
          if (osc) {
            this.pending = "osc-escape";
          } else {
            dropSequence(this.takeSequence(), false);
            this.pending = "cut-escape";
          }
        } else if (osc) {
          finishOsc("\x07");
        } else {
          dropSequence(this.appendSequence(output[i]), false);
          finishCsi();
        }
        i += 1;
        continue;
      }
      if (ch === "\x1b") {
        this.pending = "escape";
      } else {
        result += ch;
        applyTextToCursorHint(trackedCursor, ch, colsHint);
      }
      i += 1;
    }
    this.cursorHint = { ...trackedCursor };
    return result;
  }
}
