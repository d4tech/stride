// weekly.ts end to end, against throwaway vaults.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./weekly.ts", import.meta.url));
const SPRINT = "Sprint-20260105";

function weekly(root: string, input: string | null, ...args: string[]): Promise<{ code: number; out: Record<string, any> }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args, "--vault", root], { env: { ...process.env, TZ: "UTC" } });
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.on("close", (code) => resolve({ code: code ?? 0, out: JSON.parse(out) }));
    child.stdin.end(input ?? "");
  });
}

const entry = (day: string, from: string, to: string) => `  - startTime: "${day}T${from}:00Z"\n    endTime: "${day}T${to}:00Z"\n`;

function vault(): string {
  const root = mkdtempSync(join(tmpdir(), "stride-weekly-"));
  const put = (rel: string, text: string) => {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  put(".agents/config.json", JSON.stringify({ schemaVersion: 1, futureKey: "kept", goals: { dailyProductiveHours: 1, weeklyHours: { health: 1 } } }));
  put("Priorities.md", "---\nstride: provisional\n---\n");
  put("Projects/Launch.md", "---\ntags: [epic]\ntier: p0\nprogress_mode: advance\npareto_trigger_k: 1\n---\n\n## Tier rationale\n\nPays the bills.\n\n## Gates\n\n- [x] Spec agreed — ✓ 2026-01-02\n- [ ] Beta live\n");
  put("Projects/Reading.md", "---\ntags: [epic]\ntier: p2\n---\n");
  put("TaskNotes/Tasks/Ship beta.md", `---\ntitle: Ship beta\nstatus: open\npriority: high\nsprint: ${SPRINT}\nrollovers: 2\ntimeEstimate: 30\nprojects: ["[[Launch]]"]\ntags: [task]\ntimeEntries:\n${entry("2026-01-05", "09:00", "10:00")}${entry("2026-01-07", "09:00", "09:30")}${entry("2025-12-30", "09:00", "11:00")}---\n`);
  put("TaskNotes/Tasks/Read book.md", `---\ntitle: Read book\nstatus: done\nsprint: ${SPRINT}\nprojects: ["[[Reading]]"]\ntags: [task]\n---\n`);
  put("TaskNotes/Tasks/Loose end.md", `---\ntitle: Loose end\nstatus: open\nsprint: ${SPRINT}\ntags: [task]\n---\n`);
  put("TaskNotes/Tasks/Old.md", `---\ntitle: Old\nstatus: done\nsprint: Sprint-20251229\ntags: [task]\n---\n`);
  put("TaskNotes/Sprints/Sprint-20251229 Plan.md", "---\nsprint: Sprint-20251229\n---\n");
  put(`TaskNotes/Sprints/${SPRINT} Plan.md`, `---\nsprint: ${SPRINT}\nstart: 2026-01-05\nend: 2026-01-11\ntags: [sprint-plan]\n---\n\n## Weekly Outcomes\n\n1. Beta live\n2. Two chapters\n\n## Floor\n\nOpen and close the journal.\n`);
  put("Journal/2026-01-05.md", "---\nfloorMet: true\nfloorNote: opened and closed the journal\n---\n\n## Plan\n\n1. [[Ship beta]]\n\n## Time log\n\n- 08:00 [health] (45m) — run\n\n## Closing Review\n\n1. [[Ship beta]] · partial · slow start · next: carry forward\n");
  put("Journal/2026-01-06.md", "---\nfloorMet: false\nfloorNote: no plan\n---\n\n## Time log\n\n- 10:00 [interruption] (2h) — family emergency · trigger: phone call · displaced: [[Ship beta]]\n\n## Closing Review\n\n1. [[Ship beta]] · not started · emergency · next: carry forward\n");
  put("Journal/2026-01-07.md", "---\n---\n\n## Time log\n\n- 14:00 [recovery] (1h) — nap\n");
  return root;
}

test("factsheet: tier order, flags, gates, carries, episodes, totals and trend", async () => {
  const root = vault();
  const { code, out } = await weekly(root, null, "factsheet", "--date", "2026-01-08");
  assert.equal(code, 0);
  assert.deepEqual([out.sprint, out.live, out.daysElapsed, out.firstReview], [SPRINT, true, 4, true]);
  assert.deepEqual(out.byEpic.map((g: any) => g.epic), ["Launch", "Reading", "(no epic)"]);
  const launch = out.byEpic[0];
  assert.equal(launch.tierRationale, "Pays the bills.");
  assert.deepEqual(launch.gates, { done: 1, total: 2, paretoK: 1, paretoDone: true, next: "Beta live" });
  const beta = launch.tasks[0];
  assert.equal(beta.trackedMinutes, 90); // the December entry is outside the sprint
  assert.deepEqual(beta.flags, ["tier1-open", "rolled-repeatedly", "over-estimate"]);
  assert.deepEqual(out.byEpic[1].tasks[0].flags, ["done-untracked"]);
  assert.deepEqual(out.byEpic[2].tasks[0].flags, ["untouched-on-timer", "no-epic"]);
  assert.deepEqual(out.repeatedCarryForwards, [{ priority: "[[Ship beta]]", dates: ["2026-01-05", "2026-01-06"] }]);
  assert.equal(out.episodes.length, 1);
  assert.deepEqual(
    { start: out.episodes[0].start, end: out.episodes[0].end, triggers: out.episodes[0].triggers, labels: out.episodes[0].days.map((d: any) => d.label) },
    { start: "2026-01-06", end: "2026-01-07", triggers: ["phone call"], labels: ["zeroed", "shrunk"] },
  );
  assert.deepEqual(out.floor, { kind: "journal", value: "journal", daysMet: 1, daysNotMet: 1, daysUnrecorded: 2 });
  assert.deepEqual(out.rituals, { opened: 1, closed: 2, days: 4 });
  assert.equal(out.totals.productiveMinutes, 90);
  assert.equal(out.totals.daysAtBar, 1);
  assert.deepEqual(out.totals.weeklyTargets, [{ key: "health", label: "Health", targetMinutes: 60, actualMinutes: 45 }]);
  assert.deepEqual(out.trend, [{ sprint: "Sprint-20251229", done: 1, total: 1, productiveMinutes: 120 }]);
  assert.equal(out.priorities.state, "provisional");
});

test("write-review: preview writes nothing; the note has every section; re-running replaces it", async () => {
  const root = vault();
  const review = {
    evidence: "Ship beta tracked 90 min against a 30 min estimate.",
    patterns: "Ship beta carried forward twice; it's 'too big', the user says.",
    review: "### Feedback → coach\n\nShrink Ship beta.\n\n### Feedback → you\n\nThe emergency was real.",
    changes: "- Split Ship beta into two tickets.",
    outcomes: ["Beta live", "Two chapters", "Three runs"],
    nextFloor: "[[Read book]]",
  };
  const path = join(root, `TaskNotes/Sprints/${SPRINT} Review.md`);
  const prev = await weekly(root, JSON.stringify(review), "write-review", "--sprint", SPRINT, "--json", "-", "--date", "2026-01-11", "--preview");
  assert.equal(prev.code, 0);
  assert.equal(existsSync(path), false);
  await weekly(root, JSON.stringify(review), "write-review", "--sprint", SPRINT, "--json", "-", "--date", "2026-01-11");
  const text = readFileSync(path, "utf8");
  assert.ok(text.startsWith(`---\nsprint: ${SPRINT}\nstart: 2026-01-05\nend: 2026-01-11\nreviewed: 2026-01-11\ntags:\n  - sprint-review\nnextFloor: "[[Read book]]"\n---\n\nPlan: [[${SPRINT} Plan]]\n`));
  for (const h of ["## Evidence", "## Named patterns", "## Review", "## Changes proposed", "## Weekly Outcomes"]) assert.ok(text.includes(`\n${h}\n`), h);
  assert.ok(text.endsWith("## Weekly Outcomes\n\n1. Beta live\n2. Two chapters\n3. Three runs\n"));
  assert.ok(text.includes("'too big'"));
  const again = await weekly(root, JSON.stringify({ ...review, outcomes: ["Only one"] }), "write-review", "--sprint", SPRINT, "--json", "-");
  assert.equal(again.out.replaced, true);
  assert.equal(readFileSync(path, "utf8").match(/## Evidence/g)?.length, 1);
  assert.equal((await weekly(root, JSON.stringify({ ...review, outcomes: ["a", "b", "c", "d"] }), "write-review", "--sprint", SPRINT, "--json", "-")).out.code, "bad_review");
  assert.equal((await weekly(root, JSON.stringify({ ...review, nextFloor: "a book" }), "write-review", "--sprint", SPRINT, "--json", "-")).out.code, "bad_review");
  // Once a Review exists, the next sprint's review is no longer the first.
  writeFileSync(join(root, "TaskNotes/Sprints/Sprint-20260112 Plan.md"), "---\nsprint: Sprint-20260112\n---\n");
  assert.equal((await weekly(root, null, "factsheet", "--date", "2026-01-13")).out.firstReview, false);
});

test("config: preview validates without writing; the write keeps unknown keys; other keys are refused", async () => {
  const root = vault();
  const file = join(root, ".agents/config.json");
  const before = readFileSync(file, "utf8");
  const p = await weekly(root, JSON.stringify({ goals: { dailyProductiveHours: 3 } }), "config", "--json", "-", "--preview");
  assert.deepEqual([p.out.before.goals.dailyProductiveHours, p.out.after.goals.dailyProductiveHours], [1, 3]);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal((await weekly(root, JSON.stringify({ goals: { dailyProductiveHours: 30 } }), "config", "--json", "-", "--preview")).out.code, "config_invalid_change");
  assert.equal((await weekly(root, JSON.stringify({ folders: { journal: "x" } }), "config", "--json", "-")).out.code, "bad_config_change");
  await weekly(root, JSON.stringify({ goals: { weeklyHours: { health: 3, family: 5 } } }), "config", "--json", "-");
  const written = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(written.futureKey, "kept");
  assert.deepEqual(written.goals, { dailyProductiveHours: 1, weeklyHours: { health: 3, family: 5 } });
});

test("epic: creates a tiered epic with rationale and gates; refuses duplicates", async () => {
  const root = vault();
  const r = await weekly(root, JSON.stringify({ rationale: "It's what the year is for.", gates: ["Draft", "Publish"] }), "epic", "--name", "Write the book", "--tier", "p1", "--mode", "advance", "--json", "-");
  assert.equal(r.code, 0);
  const text = readFileSync(join(root, "Projects/Write the book.md"), "utf8");
  assert.equal(text, "---\ntitle: Write the book\ntags:\n  - epic\ntier: p1\nprogress_mode: advance\n---\n\n## Tier rationale\n\nIt's what the year is for.\n\n## Gates\n\n- [ ] Draft\n- [ ] Publish\n");
  assert.equal((await weekly(root, JSON.stringify({ rationale: "x" }), "epic", "--name", "Write the book", "--tier", "p1", "--json", "-")).out.code, "epic_exists");
  assert.equal((await weekly(root, JSON.stringify({ rationale: "x" }), "epic", "--name", "Other", "--tier", "top", "--json", "-")).out.code, "bad_epic");
  assert.equal((await weekly(root, JSON.stringify({ rationale: "x", gates: ["g"] }), "epic", "--name", "Other", "--tier", "p2", "--json", "-")).out.code, "bad_epic");
});

test("link: the epic becomes each task's first project; preview writes nothing", async () => {
  const root = vault();
  const file = join(root, "TaskNotes/Tasks/Read book.md");
  const before = readFileSync(file, "utf8");
  const p = await weekly(root, JSON.stringify(["Read book", "loose end"]), "link", "--name", "Launch", "--json", "-", "--preview");
  assert.deepEqual(p.out.changes[0], { task: "Read book", before: ["[[Reading]]"], after: ["[[Launch]]", "[[Reading]]"] });
  assert.equal(readFileSync(file, "utf8"), before);
  await weekly(root, JSON.stringify(["Read book", "loose end"]), "link", "--name", "Launch", "--json", "-");
  const linked = readFileSync(file, "utf8");
  assert.match(linked, /projects:\n  - "\[\[Launch\]\]"\n  - "\[\[Reading\]\]"\n/);
  assert.equal(linked.match(/dateModified/g)?.length, 1);
  const f = await weekly(root, null, "factsheet", "--date", "2026-01-08");
  assert.deepEqual(f.out.byEpic.map((g: any) => [g.epic, g.total]), [["Launch", 3]]);
  assert.equal((await weekly(root, JSON.stringify(["x"]), "link", "--name", "Nope", "--json", "-")).out.code, "epic_not_found");
});
