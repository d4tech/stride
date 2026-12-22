import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseNote, serializeNote, setFields, tagsOf, updateNoteFields } from "../lib/frontmatter.ts";

const TASK = `---
title: Write the design doc
status: open # the plugin's comment
priority: normal
tags:
  - task
dateModified: 2026-01-05T09:12:00+01:00
---
Body line one.

- [ ] keep me exactly\u0020\u0020
`;

test("round trip without changes is byte-identical", () => {
  assert.equal(serializeNote(parseNote(TASK)), TASK);
});

test("set replaces in place, keeps comments, order and body", () => {
  const out = serializeNote(setFields(parseNote(TASK), { status: "in-progress", dateModified: "2026-01-06T10:00:00+01:00", sprint: "Sprint-20260105" }));
  assert.equal(out.match(/dateModified/g)?.length, 1);
  assert.ok(out.includes("status: in-progress # the plugin's comment"));
  assert.ok(out.indexOf("status:") < out.indexOf("priority:"));
  assert.ok(out.includes("sprint: Sprint-20260105\n---\n"));
  assert.ok(out.endsWith("---\nBody line one.\n\n- [ ] keep me exactly  \n"));
});

test("undefined deletes a key; HH:MM is quoted; prose with a colon is quoted", () => {
  const out = serializeNote(setFields(parseNote(TASK), { priority: undefined, cutoff: "17:00", note: "reason: daycare" }));
  assert.ok(!out.includes("priority:"));
  assert.ok(out.includes('cutoff: "17:00"'));
  assert.deepEqual(parseNote(out).data.note, "reason: daycare");
  const replaced = serializeNote(setFields(parseNote(TASK), { title: "Plan: phase two" }));
  assert.equal(parseNote(replaced).data.title, "Plan: phase two");
});

test("a note without frontmatter gains a block; an empty block works", () => {
  assert.equal(serializeNote(setFields(parseNote("hello\n"), { a: 1 })), "---\na: 1\n---\nhello\n");
  assert.equal(serializeNote(setFields(parseNote("---\n---\nbody"), { a: 1 })), "---\na: 1\n---\nbody");
});

test("duplicate keys and broken YAML throw instead of being rewritten", () => {
  const dup = "---\ndateModified: a\ndateModified: b\n---\n";
  assert.throws(() => parseNote(dup), { code: "frontmatter_invalid" });
  assert.throws(() => parseNote("---\ntitle: [unclosed\n---\n"), { code: "frontmatter_invalid" });
  assert.throws(() => parseNote("---\n- a list\n---\n"), { code: "frontmatter_invalid" });
});

test("dates stay strings, CRLF is kept", () => {
  const n = parseNote("---\r\ndate: 2026-01-06\r\n---\r\nx\r\n");
  assert.equal(n.data.date, "2026-01-06");
  const out = serializeNote(setFields(n, { b: "c" }));
  assert.equal(out, "---\r\ndate: 2026-01-06\r\nb: c\r\n---\r\nx\r\n");
});

test("updateNoteFields touches dateModified once, with a local offset", () => {
  const dir = mkdtempSync(join(tmpdir(), "stride-fm-"));
  const path = join(dir, "Task.md");
  writeFileSync(path, TASK);
  updateNoteFields(path, { status: "done" });
  updateNoteFields(path, { status: "open" });
  const text = readFileSync(path, "utf8");
  assert.equal(text.match(/dateModified/g)?.length, 1);
  assert.match(String(parseNote(text).data.dateModified), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
});

test("tags as list or string", () => {
  assert.deepEqual(tagsOf({ tags: ["task", "#floor-eligible"] }), ["task", "floor-eligible"]);
  assert.deepEqual(tagsOf({ tags: "task" }), ["task"]);
  assert.deepEqual(tagsOf({}), []);
});
