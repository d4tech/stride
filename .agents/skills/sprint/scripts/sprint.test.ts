// sprint.ts end to end, against throwaway vaults. 2026-01-05 is a Monday (the default start day).

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./sprint.ts", import.meta.url));

function sprint(root: string, input: unknown, ...args: string[]): Promise<{ code: number; out: Record<string, any> }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args, "--vault", root], { env: { ...process.env, TZ: "UTC" } });
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.on("close", (code) => resolve({ code: code ?? 0, out: JSON.parse(out) }));
    child.stdin.end(input === null ? "" : JSON.stringify(input));
  });
}

const task = (title: string, extra = "") => `---\ntitle: ${title}\nstatus: open\npriority: normal\ntags: [task]\n${extra}---\n`;

function vault(): { root: string; put: (rel: string, text: string) => void; read: (rel: string) => string } {
  const root = mkdtempSync(join(tmpdir(), "stride-sprint-"));
  const put = (rel: string, text: string) => {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  put(".agents/config.json", JSON.stringify({ schemaVersion: 1 }));
  put("Projects/Launch.md", "---\ntags: [epic]\ntier: p0\n---\n");
  for (const t of ["Write spec", "Call printer", "Fix login", "Tidy desk"]) put(`TaskNotes/Tasks/${t}.md`, task(t));
  put("TaskNotes/Tasks/Read a page.md", task("Read a page", "tags: [task, floor-eligible]\n").replace("tags: [task]\n", ""));
  return { root, put, read: (rel) => readFileSync(join(root, rel), "utf8") };
}

test("plan --starter: Day 1 to the day before the next start day; preview writes nothing; at most three tickets", async () => {
  const v = vault();
  const input = { outcomes: ["Spec agreed", "Printer sorted"], tasks: ["Write spec", "call printer"] };
  const prev = await sprint(v.root, input, "plan", "--starter", "--json", "-", "--date", "2026-01-07", "--preview");
  assert.equal(prev.code, 0);
  assert.deepEqual([prev.out.sprint, prev.out.start, prev.out.end, prev.out.writesBoard], ["Sprint-20260107", "2026-01-07", "2026-01-11", true]);
  assert.equal(existsSync(join(v.root, "TaskNotes/Sprints")), false);
  await sprint(v.root, input, "plan", "--starter", "--json", "-", "--date", "2026-01-07");
  assert.equal(
    v.read("TaskNotes/Sprints/Sprint-20260107 Plan.md"),
    "---\nsprint: Sprint-20260107\nstart: 2026-01-07\nend: 2026-01-11\nfloor: journal\ntags:\n  - sprint-plan\nstarter: true\n---\n\n## Weekly Outcomes\n\n1. Spec agreed\n2. Printer sorted\n\n## Floor\n\nOpen and close the day's journal.\n\n## Board\n\n![[Sprint board.base]]\n\n## Burndown\n\n![[Sprint-20260107 Burndown.svg]]\n",
  );
  assert.match(v.read("TaskNotes/Sprints/Sprint board.base"), /sprint == this\.sprint/);
  assert.match(v.read("TaskNotes/Tasks/Write spec.md"), /\nsprint: Sprint-20260107\n/);
  assert.match(v.read("TaskNotes/Tasks/Write spec.md"), /\ndateModified: /);
  // A Saturday start is too close to Monday: the starter runs on to the following week.
  const sat = await sprint(vault().root, { outcomes: ["x"] }, "plan", "--starter", "--json", "-", "--date", "2026-01-10", "--preview");
  assert.equal(sat.out.end, "2026-01-18");
  const four = await sprint(vault().root, { outcomes: ["x"], tasks: ["Write spec", "Call printer", "Fix login", "Tidy desk"] }, "plan", "--starter", "--json", "-", "--date", "2026-01-07");
  assert.equal(four.out.code, "bad_json");
  // status sees the starter's short end, and the next sprint starts on the start day.
  const st = await sprint(v.root, null, "status", "--date", "2026-01-09");
  assert.deepEqual([st.out.current.id, st.out.current.end, st.out.current.daysLeft, st.out.next.id], ["Sprint-20260107", "2026-01-11", 3, "Sprint-20260112"]);
  assert.deepEqual(st.out.current.open.map((t: any) => t.title), ["Call printer", "Write spec"]);
});

test("rollover: every open ticket needs a decision; carry adds a rollover, backlog clears the sprint", async () => {
  const v = vault();
  await sprint(v.root, { outcomes: ["x"], tasks: ["Write spec", "Call printer", "Fix login"] }, "plan", "--starter", "--json", "-", "--date", "2026-01-07");
  v.put("TaskNotes/Tasks/Fix login.md", v.read("TaskNotes/Tasks/Fix login.md").replace("status: open", "status: done"));
  const args = ["rollover", "--from", "Sprint-20260107", "--to", "Sprint-20260112", "--json", "-", "--date", "2026-01-11"];
  const partial = await sprint(v.root, { carry: ["Write spec"] }, ...args);
  assert.equal(partial.out.code, "rollover_incomplete");
  assert.deepEqual(partial.out.details.unassigned.map((t: any) => t.title), ["Call printer"]);
  const before = v.read("TaskNotes/Tasks/Write spec.md");
  const prev = await sprint(v.root, { carry: ["Write spec"], backlog: ["Call printer"] }, ...args, "--preview");
  assert.deepEqual(prev.out.carried, [{ title: "Write spec", rollovers: 1 }]);
  assert.equal(v.read("TaskNotes/Tasks/Write spec.md"), before);
  const done = await sprint(v.root, { carry: ["Write spec"], backlog: ["Call printer"] }, ...args);
  assert.equal(done.out.note, "Sprint-20260112 has no Plan note yet: plan it next.");
  assert.match(v.read("TaskNotes/Tasks/Write spec.md"), /\nsprint: Sprint-20260112\n[\s\S]*\nrollovers: 1\n/);
  assert.doesNotMatch(v.read("TaskNotes/Tasks/Call printer.md"), /\nsprint:/);
  assert.match(v.read("TaskNotes/Tasks/Fix login.md"), /\nsprint: Sprint-20260107\n/); // done tickets stay put
  const again = await sprint(v.root, { carry: ["Write spec"] }, "rollover", "--from", "Sprint-20260112", "--to", "Sprint-20260119", "--json", "-");
  assert.deepEqual(again.out.carried, [{ title: "Write spec", rollovers: 2 }]);
  assert.equal((await sprint(v.root, { carry: [] }, "rollover", "--from", "Sprint-20260112", "--to", "Sprint-20260105", "--json", "-")).out.code, "bad_rollover");
});

test("plan: reads the last Review's outcomes and nextFloor; refuses overlaps and unknown Floor tasks", async () => {
  const v = vault();
  await sprint(v.root, { outcomes: ["x"] }, "plan", "--starter", "--json", "-", "--date", "2026-01-07");
  v.put("TaskNotes/Sprints/Sprint-20260107 Review.md", "---\nsprint: Sprint-20260107\nnextFloor: \"[[Read a page]]\"\n---\n\n## Evidence\n\n1. not an outcome\n\n## Weekly Outcomes\n\n1. Ship the spec\n2. Fix login\n");
  const st = await sprint(v.root, null, "status", "--date", "2026-01-11");
  assert.deepEqual(st.out.lastReview, { sprint: "Sprint-20260107", outcomes: ["Ship the spec", "Fix login"], nextFloor: "[[Read a page]]" });
  assert.equal((await sprint(v.root, { outcomes: ["x"] }, "plan", "--start", "2026-01-10", "--json", "-")).out.code, "sprint_overlap");
  assert.equal((await sprint(v.root, { outcomes: ["x"], floor: "[[Nope]]" }, "plan", "--json", "-", "--date", "2026-01-11")).out.code, "task_not_found");
  assert.equal((await sprint(v.root, { outcomes: [] }, "plan", "--json", "-", "--date", "2026-01-11")).out.code, "bad_plan");
  const r = await sprint(v.root, { outcomes: ["Ship the spec", "Fix login"], floor: "[[Read a page]]", floorText: "Read one page of the book." }, "plan", "--json", "-", "--date", "2026-01-11");
  assert.deepEqual([r.out.sprint, r.out.start, r.out.end, r.out.writesBoard], ["Sprint-20260112", "2026-01-12", "2026-01-18", false]);
  const text = v.read("TaskNotes/Sprints/Sprint-20260112 Plan.md");
  assert.match(text, /\nfloor: "\[\[Read a page\]\]"\n/);
  assert.match(text, /## Floor\n\nRead one page of the book\.\n/);
  assert.equal((await sprint(v.root, { outcomes: ["x"] }, "plan", "--start", "2026-01-12", "--json", "-")).out.code, "plan_exists");
});

test("add-task and floor-pool", async () => {
  const v = vault();
  const input = { title: "Draft: pricing page", priority: "high", epic: "[[Launch]]", estimate: 45, floorEligible: true };
  const prev = await sprint(v.root, input, "add-task", "--json", "-", "--preview");
  assert.equal(prev.out.tier, "p0");
  assert.equal(existsSync(join(v.root, "TaskNotes/Tasks/Draft pricing page.md")), false);
  await sprint(v.root, input, "add-task", "--json", "-");
  const text = v.read("TaskNotes/Tasks/Draft pricing page.md");
  assert.match(text, /^---\ntitle: "Draft: pricing page"\nstatus: open\npriority: high\nprojects:\n  - "\[\[Launch\]\]"\ntimeEstimate: 45\ntags:\n  - task\n  - floor-eligible\ndateCreated: \S+\ndateModified: \S+\n---\n$/);
  assert.equal((await sprint(v.root, input, "add-task", "--json", "-")).out.code, "task_exists");
  assert.equal((await sprint(v.root, { title: "x", epic: "Nope" }, "add-task", "--json", "-")).out.code, "epic_not_found");
  assert.equal((await sprint(v.root, { title: "x", priority: "urgent" }, "add-task", "--json", "-")).out.code, "bad_task");
  const pool = await sprint(v.root, null, "floor-pool");
  assert.deepEqual(pool.out.eligible.map((t: any) => t.title).sort(), ["Draft: pricing page", "Read a page"]);
});

test("burndown: an SVG and one line of numbers; re-running replaces them", async () => {
  const v = vault();
  await sprint(v.root, { outcomes: ["x"], tasks: ["Write spec", "Call printer", "Fix login"] }, "plan", "--start", "2026-01-05", "--json", "-", "--date", "2026-01-05");
  v.put("TaskNotes/Tasks/Write spec.md", v.read("TaskNotes/Tasks/Write spec.md").replace("status: open", "status: done\ncompletedDate: 2026-01-06").replace("projects", "projects") + "");
  v.put("TaskNotes/Tasks/Fix login.md", v.read("TaskNotes/Tasks/Fix login.md").replace("tags:", 'projects: ["[[Launch]]"]\ntimeEntries:\n  - startTime: "2026-01-06T09:00:00Z"\n    endTime: "2026-01-06T10:30:00Z"\ntags:'));
  const r = await sprint(v.root, null, "burndown", "--date", "2026-01-07");
  assert.equal(r.code, 0);
  assert.deepEqual(r.out.series.map((s: any) => s.remaining), [3, 2, 2, null, null, null, null]);
  assert.deepEqual([r.out.done, r.out.remaining, r.out.idealRemaining, r.out.tier1Minutes], [1, 2, 2, 90]);
  const svg = v.read("TaskNotes/Sprints/Sprint-20260105 Burndown.svg");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /<polyline points="[^"]+"/);
  await sprint(v.root, null, "burndown", "--date", "2026-01-08");
  const plan = v.read("TaskNotes/Sprints/Sprint-20260105 Plan.md");
  assert.equal(plan.match(/## Burndown/g)?.length, 1);
  assert.equal(plan.match(/Burndown\.svg/g)?.length, 1);
  assert.match(plan, /As of 2026-01-08: 1 of 3 tickets done, 2 remaining \(on the ideal line: 2 remaining\)\. Tracked on sprint tickets: 1\.5h, of which Tier 1: 1\.5h\.\n$/);
  assert.equal((await sprint(v.root, null, "burndown", "--sprint", "Sprint-20990105")).out.code, "no_plan");
});

test("burndown before rollover keeps the closed sprint's real total; rollover after it would hide the misses", async () => {
  const v = vault();
  await sprint(v.root, { outcomes: ["x"], tasks: ["Write spec", "Call printer", "Fix login"] }, "plan", "--start", "2026-01-05", "--json", "-", "--date", "2026-01-05");
  v.put("TaskNotes/Tasks/Write spec.md", v.read("TaskNotes/Tasks/Write spec.md").replace("status: open", "status: done\ncompletedDate: 2026-01-07"));
  const before = await sprint(v.root, null, "burndown", "--sprint", "Sprint-20260105", "--date", "2026-01-11");
  assert.deepEqual([before.out.total, before.out.done], [3, 1]);
  await sprint(v.root, { carry: ["Call printer"], backlog: ["Fix login"] }, "rollover", "--from", "Sprint-20260105", "--to", "Sprint-20260112", "--json", "-");
  const after = await sprint(v.root, null, "burndown", "--sprint", "Sprint-20260105", "--date", "2026-01-11", "--preview");
  assert.deepEqual([after.out.total, after.out.done], [1, 1]); // why the planning flow charts first
});

test("assign: puts existing tickets in a sprint, warns on a move, leaves rollovers alone", async () => {
  const v = vault();
  await sprint(v.root, { outcomes: ["x"], tasks: ["Write spec"] }, "plan", "--starter", "--json", "-", "--date", "2026-01-07");
  const prev = await sprint(v.root, ["Tidy desk", "Fix login"], "assign", "--sprint", "Sprint-20260107", "--json", "-", "--preview");
  assert.deepEqual(prev.out.assigned, [{ title: "Tidy desk", from: null }, { title: "Fix login", from: null }]);
  assert.doesNotMatch(v.read("TaskNotes/Tasks/Tidy desk.md"), /\nsprint:/);
  await sprint(v.root, ["Tidy desk", "Fix login"], "assign", "--sprint", "Sprint-20260107", "--json", "-");
  assert.match(v.read("TaskNotes/Tasks/Tidy desk.md"), /\nsprint: Sprint-20260107\n/);
  await sprint(v.root, { outcomes: ["y"] }, "plan", "--json", "-", "--date", "2026-01-11");
  const moved = await sprint(v.root, ["Tidy desk"], "assign", "--sprint", "Sprint-20260112", "--json", "-");
  assert.match(moved.out.warning, /Tidy desk \(Sprint-20260107\)/);
  assert.doesNotMatch(v.read("TaskNotes/Tasks/Tidy desk.md"), /rollovers/);
  assert.equal((await sprint(v.root, ["Tidy desk"], "assign", "--sprint", "Sprint-20260119", "--json", "-")).out.code, "no_plan");
});

test("after a skipped week the next sprint is the one containing today, not one in the past", async () => {
  const v = vault();
  await sprint(v.root, { outcomes: ["x"] }, "plan", "--start", "2026-01-05", "--json", "-", "--date", "2026-01-05");
  assert.equal((await sprint(v.root, null, "status", "--date", "2026-01-10")).out.next.id, "Sprint-20260112");
  const late = await sprint(v.root, null, "status", "--date", "2026-01-21");
  assert.deepEqual([late.out.next.id, late.out.next.start], ["Sprint-20260119", "2026-01-19"]);
  const r = await sprint(v.root, { outcomes: ["back"] }, "plan", "--json", "-", "--date", "2026-01-21", "--preview");
  assert.equal(r.out.sprint, "Sprint-20260119");
});
