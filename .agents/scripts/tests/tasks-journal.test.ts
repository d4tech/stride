process.env.TZ = "UTC";

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadConfig } from "../lib/config.ts";
import { appendToJournal, dayTotals } from "../lib/journal.ts";
import { addTimeEntry, findTask, inSprint, listEpics, listTasks, runningEntries, taskTier, wikilinkTarget } from "../lib/tasks.ts";

function vault(): string {
  const root = mkdtempSync(join(tmpdir(), "stride-tasks-"));
  const put = (rel: string, text: string) => {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  put("Projects/Launch.md", "---\ntags: [epic]\ntier: p1\n---\n");
  put("Projects/Odd.md", "---\ntags: [epic]\ntier: top\n---\n");
  put("TaskNotes/Tasks/Write docs.md", '---\ntitle: Write docs\nstatus: open\nsprint: Sprint-20260105\nprojects:\n  - "[[Projects/Launch|the launch]]"\ntags: [task]\ntimeEntries:\n  - startTime: "2026-01-06T09:00:00Z"\n---\n');
  put("TaskNotes/Tasks/Write tests.md", "---\ntitle: Write tests\nstatus: open\nprojects: \"[[Odd]]\"\ntags: task\n---\n");
  put("TaskNotes/Tasks/Old docs.md", "---\ntitle: Old docs\nstatus: done\ntags: [task]\n---\n");
  put("TaskNotes/Tasks/Sub/Nested.md", "---\ntitle: Nested\ntags: [task]\n---\n");
  put("TaskNotes/Tasks/Not a task.md", "---\ntitle: Just a note\n---\n");
  put("TaskNotes/Tasks/.hidden/Ghost.md", "---\ntags: [task]\n---\n");
  put("Templates/Journal.md", "---\ndate: {{date:YYYY-MM-DD}}\n---\n\n## Plan\n\n## Time log\n\n## Closing Review\n");
  return root;
}

test("wikilink targets", () => {
  assert.equal(wikilinkTarget("[[Launch]]"), "Launch");
  assert.equal(wikilinkTarget("[[Projects/Launch|alias]]"), "Launch");
  assert.equal(wikilinkTarget("[[Launch#Gates]]"), "Launch");
  assert.equal(wikilinkTarget("Launch"), "Launch");
  assert.equal(wikilinkTarget(""), null);
  assert.equal(wikilinkTarget(3), null);
});

test("tasks: tag filter, nesting, dot-folders skipped, tiers resolved", () => {
  const root = vault();
  const { config } = loadConfig(root);
  const tasks = listTasks(root, config);
  assert.deepEqual(tasks.map((t) => t.name).sort(), ["Nested", "Old docs", "Write docs", "Write tests"]);
  const epics = listEpics(root, config);
  const docs = tasks.find((t) => t.name === "Write docs")!;
  assert.equal(docs.id, "TaskNotes/Tasks/Write docs.md");
  assert.equal(taskTier(docs, epics), "p1");
  const tests = tasks.find((t) => t.name === "Write tests")!;
  assert.equal(epics.get("Odd")!.tierValid, false);
  assert.equal(taskTier(tests, epics), "p3");
  assert.equal(taskTier(tasks.find((t) => t.name === "Nested")!, epics), "p3");
  assert.deepEqual(inSprint(tasks, "Sprint-20260105").map((t) => t.name), ["Write docs"]);
  assert.equal(runningEntries(tasks).length, 1);
});

test("findTask: exact beats substring, done skipped, ambiguity lists candidates", () => {
  const root = vault();
  const tasks = listTasks(root, loadConfig(root).config);
  assert.equal(findTask(tasks, "write docs").name, "Write docs");
  assert.equal(findTask(tasks, "nest").name, "Nested");
  assert.throws(() => findTask(tasks, "old docs"), { code: "task_not_found" });
  assert.equal(findTask(tasks, "old docs", { includeDone: true }).name, "Old docs");
  assert.throws(() => findTask(tasks, "write"), (err: { code: string; details: { candidates: unknown[] } }) => err.code === "task_ambiguous" && err.details.candidates.length === 2);
});

test("appendToJournal creates today's note from the template, then totals read it", () => {
  const root = vault();
  const { config } = loadConfig(root);
  appendToJournal(root, config, "2026-01-06", { time: "12:00", category: "family", duration: "1h", text: "lunch" });
  appendToJournal(root, config, "2026-01-06", { time: "08:00", category: "health", duration: "30m", text: "run" });
  const text = readFileSync(join(root, "Journal/2026-01-06.md"), "utf8");
  assert.ok(text.startsWith("---\ndate: 2026-01-06\n---\n"));
  assert.ok(text.indexOf("run") < text.indexOf("lunch") && text.indexOf("lunch") < text.indexOf("## Closing Review"));
  const totals = dayTotals(root, config, "2026-01-06");
  assert.deepEqual(totals.minutesByCategory, { health: 30, family: 60 });
  assert.deepEqual(totals.totals, { productive: 0, wellSpent: 90, neutral: 0 });
  assert.equal(totals.cutoff, null);
});

test("addTimeEntry appends a finished span that counts toward the task's tier", () => {
  const root = vault();
  const { config } = loadConfig(root);
  const docs = findTask(listTasks(root, config), "Write docs");
  const now = new Date("2026-01-06T18:00:00Z");
  addTimeEntry(docs, new Date("2026-01-06T13:00:00Z"), new Date("2026-01-06T13:40:00Z"), { description: "after the fact", now });
  const text = readFileSync(docs.path, "utf8");
  assert.equal(text.match(/startTime/g)?.length, 2); // the running entry is kept
  assert.equal(text.match(/dateModified/g)?.length, 1);
  assert.ok(text.includes('startTime: "2026-01-06T09:00:00Z"')); // existing items untouched
  assert.ok(text.includes("startTime: 2026-01-06T13:00:00+00:00"));
  assert.deepEqual(dayTotals(root, config, "2026-01-06").minutesByCategory, { p1: 40 });

  const tests = findTask(listTasks(root, config), "Write tests");
  addTimeEntry(tests, new Date("2026-01-06T10:00:00Z"), new Date("2026-01-06T10:30:00Z"), { now });
  assert.equal(listTasks(root, config).find((t) => t.name === "Write tests")!.data.timeEntries instanceof Array, true);

  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 0, 6, h, m));
  assert.throws(() => addTimeEntry(docs, at(10), at(10), { now }), { code: "bad_time_entry" });
  assert.throws(() => addTimeEntry(docs, at(1), at(14), { now }), { code: "bad_time_entry" });
  assert.throws(() => addTimeEntry(docs, at(17), at(19), { now }), { code: "bad_time_entry" });
});
