import assert from "node:assert/strict";
import { test } from "node:test";
import { appendLogEntry, durationMinutes, formatLogEntry, parseTimeLog } from "../lib/timelog.ts";

test("duration forms", () => {
  const cases: [string | null, number][] = [
    ["09:00→10:00", 60],
    ["09:00-10:30", 90],
    ["22:30→00:30", 120],
    ["10:00→10:00", 1440],
    ["~2h", 120],
    ["1.5h", 90],
    ["0.33h", 20],
    ["45m", 45],
    ["~45m", 45],
    ["09:00 → 10:00", 60],
    ["9:00→10:00", 0],
    ["half-day", 240],
    ["halfday", 240],
    ["full-day", 480],
    ["fullday", 480],
    ["soon", 0],
    ["2 hours", 0],
    [null, 0],
  ];
  for (const [expr, minutes] of cases) assert.equal(durationMinutes(expr), minutes, String(expr));
});

const NOTE = `---
date: 2026-01-06
---

## Plan

- 09:00 [health] (1h) — not in the section

## Time log

<!-- comment -->
- 08:00 [health] (30m) — run · trigger: alarm · displaced: [[Inbox]]
- 10:00 [drift] (15m) — feeds
  - a sub-bullet
- not an entry
### Later
- 11:00 [family] (1h) — after a sub-heading, outside
`;

test("parse reads only the section, up to the next heading of any level", () => {
  const entries = parseTimeLog(NOTE);
  assert.equal(entries.length, 2);
  assert.deepEqual(
    { ...entries[0], line: 0 },
    { time: "08:00", category: "health", duration: "30m", minutes: 30, text: "run", trigger: "alarm", displaced: "[[Inbox]]", line: 0 },
  );
  assert.equal(entries[1].category, "drift");
});

test("append keeps time order and sub-bullets, and stays inside the section", () => {
  let text = appendLogEntry(NOTE, { time: "09:15", category: "interruption", duration: "20m", text: "call" });
  text = appendLogEntry(text, { time: "10:00", category: "life", text: "same minute goes after" });
  text = appendLogEntry(text, { time: "07:00", category: "health", duration: "10m", text: "stretch" });
  const lines = text.split("\n");
  const at = (s: string) => lines.findIndex((l) => l.includes(s));
  assert.ok(at("stretch") < at("run"));
  assert.ok(at("run") < at("call") && at("call") < at("feeds"));
  assert.ok(at("a sub-bullet") < at("same minute goes after"));
  assert.ok(at("same minute goes after") < at("### Later"));
  assert.deepEqual(parseTimeLog(text).map((e) => e.time), ["07:00", "08:00", "09:15", "10:00", "10:00"]);
});

test("append into the template's empty section keeps its blank lines", () => {
  const template = "## Plan\n\n## Time log\n\n<!-- hint -->\n\n## Closing Review\n";
  const text = appendLogEntry(template, { time: "09:00", category: "health", duration: "1h", text: "gym" });
  assert.equal(text, "## Plan\n\n## Time log\n\n<!-- hint -->\n- 09:00 [health] (1h) — gym\n\n## Closing Review\n");
  const bare = appendLogEntry("## Time log\n## Notes\n", { time: "09:00", category: "health", text: "x" });
  assert.equal(bare, "## Time log\n- 09:00 [health] — x\n\n## Notes\n");
});

test("append creates the section before Closing Review, or at the end", () => {
  const a = appendLogEntry("## Plan\n\n## Closing Review\n", { time: "09:00", category: "drift", text: "x" });
  assert.equal(a, "## Plan\n\n## Time log\n\n- 09:00 [drift] — x\n\n## Closing Review\n");
  const b = appendLogEntry("---\ndate: 2026-01-06\n---\n\nhello\n", { time: "09:00", category: "drift", text: "x" });
  assert.equal(b, "---\ndate: 2026-01-06\n---\n\nhello\n\n## Time log\n\n- 09:00 [drift] — x\n");
  assert.equal(parseTimeLog(b).length, 1);
});

test("format refuses entries that wouldn't read back the same", () => {
  assert.throws(() => formatLogEntry({ time: "9:00", category: "drift", text: "x" }), /Not a time/);
  assert.throws(() => formatLogEntry({ time: "24:00", category: "drift", text: "x" }), /Not a time/);
  assert.throws(() => formatLogEntry({ time: "09:00", category: "a b", text: "x" }), /category/);
  assert.throws(() => formatLogEntry({ time: "09:00", category: "drift", text: "a · trigger: b" }), /read back/);
  assert.throws(() => formatLogEntry({ time: "09:00", category: "drift", text: "  " }), /needs some text/);
  assert.equal(formatLogEntry({ time: "09:00", category: "drift", text: "two\nlines" }), "- 09:00 [drift] — two lines");
});

test("CRLF notes are read and keep their line endings", () => {
  const crlf = "## Time log\r\n- 08:00 [health] (30m) — run\r\n\r\n## Notes\r\n";
  assert.equal(parseTimeLog(crlf).length, 1);
  assert.equal(parseTimeLog("## Time log\n- 08:00 [health] (30m) — run   \n")[0].text, "run");
  const out = appendLogEntry(crlf, { time: "09:00", category: "drift", text: "x" });
  assert.ok(!/[^\r]\n/.test(out));
});
