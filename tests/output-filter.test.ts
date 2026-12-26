import { expect, test } from "bun:test";
import { createHeadlessTerminal } from "../src/headless";
import { MouseController } from "../src/input/mouse";
import { OutputFilter } from "../src/input/output/index";

test("output filter replies to XTVERSION query (CSI > q)", () => {
  const replies: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  const out = filter.filter("\x1b[>q");
  expect(out).toBe("");
  expect(replies.length).toBe(1);
  expect(replies[0]).toContain("P>|ghostty");
});

test("output filter CPR uses streamed cursor hint in same chunk", () => {
  const replies: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  expect(filter.filter("abc\x1b[6n")).toBe("abc");
  expect(replies).toEqual(["\x1b[1;4R"]);
});

test("output filter CPR keeps streamed cursor hint across chunks", () => {
  const replies: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  expect(filter.filter("abc")).toBe("abc");
  expect(filter.filter("\x1b[6n")).toBe("");
  expect(replies).toEqual(["\x1b[1;4R"]);
});

test("output filter CPR applies forwarded cursor movement CSI before query", () => {
  const replies: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  expect(filter.filter("\x1b[2;5H\x1b[6n")).toBe("\x1b[2;5H");
  expect(replies).toEqual(["\x1b[2;5R"]);
});

test("output filter replies to XTWINOPS size queries", () => {
  const replies: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: {
      handleModeSeq: () => false,
    } as any,
    getWindowMetrics: () => ({
      rows: 46,
      cols: 153,
      widthPx: 1836,
      heightPx: 1012,
      cellWidthPx: 12,
      cellHeightPx: 22,
    }),
  });

  expect(filter.filter("\x1b[14t")).toBe("");
  expect(filter.filter("\x1b[16t")).toBe("");
  expect(filter.filter("\x1b[18t")).toBe("");
  expect(replies).toEqual(["\x1b[4;1012;1836t", "\x1b[6;22;12t", "\x1b[8;46;153t"]);
});

test("output filter preserves unhandled OSC 8 hyperlinks (BEL terminator)", () => {
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  const input = "\x1b]8;;https://example.com\x07click me\x1b]8;;\x07\n";
  expect(filter.filter(input)).toBe(input);
});

test("output filter preserves unhandled OSC 8 hyperlinks (ST terminator)", () => {
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  const input = "\x1b]8;;https://example.com\x1b\\click me\x1b]8;;\x1b\\\n";
  expect(filter.filter(input)).toBe(input);
});

test("output filter tracks synchronized output mode without swallowing sequence", () => {
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  expect(filter.isSynchronizedOutput()).toBe(false);
  expect(filter.filter("\x1b[?2026h")).toBe("\x1b[?2026h");
  expect(filter.isSynchronizedOutput()).toBe(true);
  expect(filter.filter("\x1b[?2026l")).toBe("\x1b[?2026l");
  expect(filter.isSynchronizedOutput()).toBe(false);
});

test("output filter does not treat CSI ? 1048 as alt-screen", () => {
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  expect(filter.isAltScreen()).toBe(false);
  expect(filter.filter("\x1b[?1048h")).toBe("\x1b[?1048h");
  expect(filter.isAltScreen()).toBe(false);
  expect(filter.filter("\x1b[?1048l")).toBe("\x1b[?1048l");
  expect(filter.isAltScreen()).toBe(false);
});

test("output filter tracks alt-screen with CSI ? 1049", () => {
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  expect(filter.isAltScreen()).toBe(false);
  expect(filter.filter("\x1b[?1049h")).toBe("\x1b[?1049h");
  expect(filter.isAltScreen()).toBe(true);
  expect(filter.filter("\x1b[?1049l")).toBe("\x1b[?1049l");
  expect(filter.isAltScreen()).toBe(false);
});

test("output filter tracks OSC 133 click_events prompt state", () => {
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  expect(filter.isPromptClickEventsEnabled()).toBe(false);
  expect(filter.encodePromptClickEvent({ row: 3, col: 7 })).toBe("");

  const seqA = "\x1b]133;A;click_events=1\x07";
  expect(filter.filter(seqA)).toBe(seqA);
  expect(filter.isPromptClickEventsEnabled()).toBe(true);
  expect(filter.encodePromptClickEvent({ row: 3, col: 7 })).toBe("\x1b[<0;8;4M");

  const seqC = "\x1b]133;C\x07";
  expect(filter.filter(seqC)).toBe(seqC);
  expect(filter.isPromptClickEventsEnabled()).toBe(false);

  const seqD = "\x1b]133;D\x07";
  expect(filter.filter(seqD)).toBe(seqD);
  expect(filter.isPromptClickEventsEnabled()).toBe(false);

  const seqB = "\x1b]133;B\x07";
  expect(filter.filter(seqB)).toBe(seqB);
  expect(filter.isPromptClickEventsEnabled()).toBe(true);

  const disable = "\x1b]133;A;click_events=0\x07";
  expect(filter.filter(disable)).toBe(disable);
  expect(filter.isPromptClickEventsEnabled()).toBe(false);
});

test("output filter disables prompt click events in alt-screen", () => {
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
  });

  const enable = "\x1b]133;A;click_events=1\x07";
  expect(filter.filter(enable)).toBe(enable);
  expect(filter.isPromptClickEventsEnabled()).toBe(true);

  expect(filter.filter("\x1b[?1049h")).toBe("\x1b[?1049h");
  expect(filter.isPromptClickEventsEnabled()).toBe(false);

  expect(filter.filter("\x1b[?1049l")).toBe("\x1b[?1049l");
  expect(filter.isPromptClickEventsEnabled()).toBe(true);
});

test("output filter emits desktop notification callback for OSC 9", () => {
  const notifications: Array<{ title: string; body: string; source: string; raw: string }> = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
    onDesktopNotification: (notification) => notifications.push(notification),
  });

  expect(filter.filter("\x1b]9;Build finished\x07")).toBe("");
  expect(notifications).toEqual([
    {
      title: "",
      body: "Build finished",
      source: "osc9",
      raw: "\x1b]9;Build finished",
    },
  ]);
});

test("output filter emits desktop notification callback for OSC 777 notify", () => {
  const notifications: Array<{ title: string; body: string; source: string; raw: string }> = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
    onDesktopNotification: (notification) => notifications.push(notification),
  });

  expect(filter.filter("\x1b]777;notify;Task;Done\x07")).toBe("");
  expect(notifications).toEqual([
    {
      title: "Task",
      body: "Done",
      source: "osc777",
      raw: "\x1b]777;notify;Task;Done",
    },
  ]);
});

test("output filter ignores ConEmu OSC 9 extensions for desktop notifications", () => {
  const notifications: Array<{ title: string; body: string; source: string; raw: string }> = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: {
      handleModeSeq: () => false,
    } as any,
    onDesktopNotification: (notification) => notifications.push(notification),
  });

  expect(filter.filter("\x1b]9;1;100\x07")).toBe("");
  expect(filter.filter("\x1b]9;10;1\x07")).toBe("");
  expect(notifications).toHaveLength(0);
});

test("output filter recovers after cancelled CSI and OSC sequences across chunks", () => {
  const replies: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: { handleModeSeq: () => false } as any,
  });

  expect(filter.filter("\x1b[12")).toBe("");
  expect(filter.filter("\x18abc\x1b[6n")).toBe("\x18abc");
  expect(filter.filter("\x1b]9;unfinished")).toBe("");
  expect(filter.filter("\x1adef\x1b[6n")).toBe("\x18def");
  expect(replies).toEqual(["\x1b[1;4R", "\x1b[1;7R"]);
});

test("output filter bounds unfinished sequences and restores output after BEL, ST and CSI final bytes", () => {
  const replies: string[] = [];
  const writes: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: { handleModeSeq: () => false } as any,
    onClipboardWrite: (text) => {
      writes.push(text);
    },
    maxSequenceLength: 32,
  });

  for (const [prefix, body, terminator] of [
    ["\x1b]52;c;", "A", "\x07"],
    ["\x1b]52;c;", "A", "\x1b\\"],
    ["\x1b[", "1", "m"],
  ]) {
    expect(filter.filter(prefix)).toBe("");
    let dropped = "";
    for (let i = 0; i < 12; i += 1) {
      dropped += filter.filter(body.repeat(8));
      expect((filter as any).remainder.length).toBeLessThanOrEqual(32);
    }
    expect(dropped).toBe("\x18");
    if (terminator === "\x1b\\") {
      expect(filter.filter("\x1b")).toBe("");
      expect(filter.filter("\\ok")).toBe("ok");
    } else {
      expect(filter.filter(terminator + "ok")).toBe("ok");
    }
  }
  expect(writes).toEqual([]);
  expect(filter.filter("\x1b[6n")).toBe("");
  expect(replies).toEqual(["\x1b[1;7R"]);
});

test("output filter applies the same limit to whole and fragmented control sequences", () => {
  const notifications: unknown[] = [];
  const make = () =>
    new OutputFilter({
      getCursorPosition: () => ({ row: 1, col: 1 }),
      sendReply: () => {},
      mouse: { handleModeSeq: () => false } as any,
      onDesktopNotification: (note) => notifications.push(note),
      maxSequenceLength: 32,
    });

  for (const [prefix, body, terminator] of [
    ["\x1b]9;", "x".repeat(40), "\x07"],
    ["\x1b]8;;", "x".repeat(40), "\x1b\\"],
    ["\x1b[", "1".repeat(40), "m"],
  ]) {
    const input = prefix + body + terminator + "after";
    expect(make().filter(input)).toBe("\x18after");
    for (let split = 1; split < input.length; split += 1) {
      const filter = make();
      expect(filter.filter(input.slice(0, split)) + filter.filter(input.slice(split))).toBe(
        "\x18after",
      );
    }
  }
  expect(notifications).toEqual([]);
});

test("output filter recovers from oversized sequences through cancellation or a new escape", () => {
  const replies: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: { handleModeSeq: () => false } as any,
    maxSequenceLength: 16,
  });
  for (const prefix of ["\x1b]9;", "\x1b["]) {
    expect(filter.filter(prefix + "1".repeat(32))).toBe("\x18");
    expect(filter.filter("\x1b")).toBe("");
    expect(filter.filter("[6n")).toBe("");
    expect(filter.filter(prefix + "1".repeat(32))).toBe("\x18");
    expect(filter.filter("\x18ok")).toBe("ok");
  }
  expect(replies).toEqual(["\x1b[1;1R", "\x1b[1;3R"]);
});

test("output filter preserves long valid fragmented OSC 52 clipboard payloads", () => {
  const writes: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: { handleModeSeq: () => false } as any,
    onClipboardWrite: (text) => {
      writes.push(text);
    },
  });
  const text = "한글🙂".repeat(11_000);
  const sequence = "\x1b]52;c;" + Buffer.from(text).toString("base64") + "\x1b\\";
  expect(sequence.length).toBeGreaterThan(65_536);
  for (let i = 0; i < sequence.length; i += 127) {
    expect(filter.filter(sequence.slice(i, i + 127))).toBe("");
  }
  expect(writes).toEqual([text]);
  expect(filter.filter("after")).toBe("after");
});

test("output filter preserves ordinary and Kitty APC output at every chunk boundary", () => {
  const input =
    "abc🙂\x1b]8;;https://example.com/한글🙂\x1b\\link\x1b]8;;\x07\x1b_Ga=T;AAAA\x1b\\\x1b[31mtext\x1b[0m";
  for (let split = 1; split < input.length; split += 1) {
    const filter = new OutputFilter({
      getCursorPosition: () => ({ row: 1, col: 1 }),
      sendReply: () => {},
      mouse: { handleModeSeq: () => false } as any,
    });
    expect(filter.filter(input.slice(0, split)) + filter.filter(input.slice(split))).toBe(input);
  }
});

test("output filter preserves C0 controls inside a cancelled CSI", () => {
  const replies: string[] = [];
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: (data) => replies.push(data),
    mouse: { handleModeSeq: () => false } as any,
  });
  expect(filter.filter("\x1b[12\n")).toBe("");
  expect(filter.filter("\x18abc\x1b[6n")).toBe("\x18\nabc");
  expect(replies).toEqual(["\x1b[2;4R"]);
});

test("output filter counts VT and FF like the terminal core", async () => {
  for (const [input, output, reply] of [
    ["ab\x0bc\x0cd\x1b[6n", "ab\x0bc\x0cd", "\x1b[3;5R"],
    ["ab\x1b[1\x0b\x18c\x1b[6n", "ab\x18\x0bc", "\x1b[2;4R"],
    ["ab\x1b[1\x0c\x1ac\x1b[6n", "ab\x18\x0cc", "\x1b[2;4R"],
    ["ab\x1b[1\x0b1\x0c\x1b[0mc\x1b[6n", "ab\x18\x0b\x0c\x1b[0mc", "\x1b[3;4R"],
  ]) {
    expectForEveryChunking(input, output, [reply]);
    const { row, col } = await renderFirstRow(output);
    expect(`\x1b[${Number(row) + 1};${Number(col) + 1}R`).toBe(reply);
  }
});

test("output filter releases synchronized output without touching an unfinished sequence", () => {
  const notification = "\x1b]9;hi\x07";
  for (const [sequence, output, notes] of [
    [notification, "", ["hi"]],
    ["\x1b[31m", "\x1b[?2026l\x1b[31m", []],
    ["\x1b[1111\n1111m", "\x18\n", []],
    ["\x1b]8;;111111\x07", "\x18", []],
    ["\x1b]9;1\x1b\x1b[31m", "\x18\x1b[?2026l\x1b[31m", []],
    ["\x1b7", "\x1b7", []],
  ] as const) {
    for (let split = 0; split <= sequence.length; split += 1) {
      const bodies: string[] = [];
      const filter = new OutputFilter({
        getCursorPosition: () => ({ row: 1, col: 1 }),
        sendReply: () => {},
        mouse: new MouseController({
          sendReply: () => {},
          positionToCell: () => ({ row: 0, col: 0 }),
        }),
        onDesktopNotification: (note) => bodies.push(note.body),
        maxSequenceLength: 8,
      });
      expect(filter.filter("\x1b[?2026h")).toBe("\x1b[?2026h");
      let actual = filter.filter(sequence.slice(0, split));
      filter.releaseSynchronizedOutput();
      expect(filter.isSynchronizedOutput()).toBe(false);
      actual += filter.filter(sequence.slice(split));
      // A CSI forwarded before the release leaves the core reset to the next one.
      const released = split === sequence.length ? output.replace("\x1b[?2026l", "") : output;
      expect({ split, actual, bodies }).toEqual({ split, actual: released, bodies: [...notes] });
      expect(filter.filter("\x1b[1m")).toBe(
        actual.includes("\x1b[?2026l") ? "\x1b[1m" : "\x1b[?2026l\x1b[1m",
      );
      filter.releaseSynchronizedOutput();
      expect(filter.filter("\x1b[1m")).toBe("\x1b[1m");
    }
  }
});

test("output filter accepts exactly the configured sequence limit", () => {
  const filter = new OutputFilter({
    getCursorPosition: () => ({ row: 1, col: 1 }),
    sendReply: () => {},
    mouse: { handleModeSeq: () => false } as any,
    maxSequenceLength: 8,
  });
  expect(filter.filter("\x1b[12345m")).toBe("\x1b[12345m");
  expect(filter.filter("\x1b]8;;abc\x07")).toBe("\x1b]8;;abc\x07");
  expect(filter.filter("\x1b[123456m")).toBe("\x18");
  expect(filter.filter("\x1b]8;;abcd\x07")).toBe("\x18");
});

// Runs the input whole, split in two at every position, and one code unit at a time.
function expectForEveryChunking(input: string, output: string, replies: string[]) {
  const chunkings = [[input], [...input]];
  for (let split = 1; split < input.length; split += 1) {
    chunkings.push([input.slice(0, split), input.slice(split)]);
  }
  for (const chunks of chunkings) {
    const actualReplies: string[] = [];
    const filter = new OutputFilter({
      getCursorPosition: () => ({ row: 1, col: 1 }),
      sendReply: (data) => actualReplies.push(data),
      mouse: new MouseController({
        sendReply: () => {},
        positionToCell: () => ({ row: 0, col: 0 }),
      }),
      maxSequenceLength: 8,
    });
    const actual = chunks.map((chunk) => filter.filter(chunk)).join("");
    expect({ chunks, output: actual, replies: actualReplies }).toEqual({ chunks, output, replies });
  }
}

for (const [name, body, controls, position] of [
  ["before the overflow", "1\n\t11111111", "\n\t", "2;11"],
  ["at the overflow", "111111\n", "\n", "2;6"],
  ["after the overflow", "1111111111\r\n1\b", "\r\n\b", "2;3"],
  ["before an overflowing final byte", "1\n1111", "\n", "2;6"],
  ["before, at and after the overflow", "1\n1111\n1\n1", "\n\n\n", "4;6"],
  ["(VT and FF) before, at and after the overflow", "1\x0b1111\x0c1\x0b1", "\x0b\x0c\x0b", "4;6"],
]) {
  test(`output filter executes C0 controls ${name} of an oversized CSI`, () => {
    for (const [end, forwarded] of [
      ["m", ""],
      ["\x18", ""],
      ["\x1a", ""],
      ["\x1b[0m", "\x1b[0m"],
    ]) {
      expectForEveryChunking(
        `abc\x1b[${body}${end}ok\x1b[6n`,
        `abc\x18${controls}${forwarded}ok`,
        [`\x1b[${position}R`],
      );
    }
  });
}

test("output filter does not execute C0 controls inside an oversized OSC", () => {
  for (const [end, forwarded] of [
    ["\x07", ""],
    ["\x1b\\", ""],
    ["\x18", ""],
    ["\x1a", ""],
    ["\x1b[0m", "\x1b[0m"],
  ]) {
    expectForEveryChunking(`abc\x1b]8;1\n111\r\n1\t${end}ok\x1b[6n`, `abc\x18${forwarded}ok`, [
      "\x1b[1;6R",
    ]);
  }
});

async function renderFirstRow(data: string) {
  const term = await createHeadlessTerminal({ cols: 8, rows: 4, replay: false });
  try {
    term.write(data);
    const state = term.getRenderState();
    const text = String.fromCodePoint(...(state?.codepoints?.slice(0, 8) ?? []));
    return { text: text.replaceAll("\0", ""), row: state?.cursor?.row, col: state?.cursor?.col };
  } finally {
    term.dispose();
  }
}

test("terminal core ignores CAN in ground state", async () => {
  for (const [before, after] of [
    ["", "abc"],
    ["ab", "c"],
    ["ab", ""],
    ["abcdefgh", ""],
    ["abcdefgh", "i"],
  ]) {
    expect(await renderFirstRow(`${before}\x18${after}`)).toEqual(
      await renderFirstRow(before + after),
    );
  }
});

// The filter's cursor hint counts DCS payload as text, hence the column per opener.
for (const [name, opener, column] of [
  ["a lone ESC", "\x1b", 4],
  ["an unfinished DCS", "\x1bPq", 6],
] as const) {
  test(`output filter does not join ${name} to the text after a dropped sequence`, async () => {
    for (const [dropped, forwarded] of [
      ["\x1b[1\x18", ""],
      ["\x1b[1\x1a", ""],
      ["\x1b[1\x1b[0m", "\x1b[0m"],
      ["\x1b[1\x1b\x1b[?2004h", ""],
      ["\x1b[1111111m", ""],
      ["\x1b]8;;1\x18", ""],
      ["\x1b]8;;1\x1a", ""],
      ["\x1b]8;;1\x1b[0m", "\x1b[0m"],
      ["\x1b]8;;1\x1b\x1b[?2004h", ""],
      ["\x1b]8;;1111\x07", ""],
      ["\x1b]8;;1111\x1b\\", ""],
    ]) {
      const output = `ab${opener}\x18${forwarded}c`;
      expectForEveryChunking(`ab${opener}${dropped}c\x1b[6n`, output, [`\x1b[1;${column}R`]);
      expect(await renderFirstRow(output)).toEqual(await renderFirstRow("abc"));
    }
  });
}
