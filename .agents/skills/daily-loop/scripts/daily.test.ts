// daily.ts end to end, against throwaway vaults. The timer runs against a fake TaskNotes server.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL("./daily.ts", import.meta.url));
const DAY = "2026-01-06";
const TOKEN = "fake-daily-token-do-not-print";

async function daily(root: string, ...args: string[]): Promise<{ code: number; out: Record<string, unknown>; raw: string }> {
  try {
    const r = await run(process.execPath, [SCRIPT, ...args, "--vault", root], { env: { ...process.env, TZ: "UTC" } });
    return { code: 0, out: JSON.parse(r.stdout), raw: r.stdout + r.stderr };
  } catch (err) {
    const e = err as { code: number; stdout: string; stderr: string };
    return { code: e.code, out: JSON.parse(e.stdout), raw: e.stdout + e.stderr };
  }
}

/** Run with text on stdin, as the skill does with a quoted heredoc. */
function dailyStdin(root: string, input: string, ...args: string[]): Promise<{ code: number; out: Record<string, unknown> }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args, "--vault", root], { env: { ...process.env, TZ: "UTC" } });
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.on("close", (code) => resolve({ code: code ?? 0, out: JSON.parse(out) }));
    child.stdin.end(input);
  });
}

function vault(opts: { apiPort?: number; floor?: string } = {}): string {
  const root = mkdtempSync(join(tmpdir(), "stride-daily-"));
  const put = (rel: string, text: string) => {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  put("Templates/Journal.md", "---\ndate: {{date:YYYY-MM-DD}}\n---\n\n## Plan\n\n<!-- hint -->\n\n## Time log\n\n## Closing Review\n\n## Notes\n");
  put("Priorities.md", "---\nstride: provisional\n---\n\n## What lifts you\n\nMusic.\n");
  put("Projects/Launch.md", "---\ntags: [epic]\ntier: p0\n---\n");
  put("TaskNotes/Tasks/Write docs.md", '---\ntitle: Write docs\nstatus: open\nsprint: Sprint-20260105\nprojects:\n  - "[[Launch]]"\ntags:\n  - task\ndateModified: 2026-01-05T09:00:00+00:00\n---\nNotes.\n');
  put("TaskNotes/Tasks/Water plants.md", "---\ntitle: Water plants\nstatus: open\nrecurrence: FREQ=DAILY\ntags: [task]\n---\n");
  put(
    "TaskNotes/Sprints/Sprint-20260105 Plan.md",
    `---\nsprint: Sprint-20260105\nstart: 2026-01-05\nend: 2026-01-11\n${opts.floor ? `floor: "${opts.floor}"\n` : ""}tags: [sprint-plan]\n---\n\n## Weekly Outcomes\n\n1. Docs shipped\n\n## Floor\n\nOpen and close the journal.\n`,
  );
  put("Journal/2026-01-03.md", "---\ndate: 2026-01-03\n---\n\n## Plan\n\n1. Something\n");
  if (opts.apiPort) put(".obsidian/plugins/tasknotes/data.json", JSON.stringify({ enableAPI: true, apiPort: opts.apiPort, apiAuthToken: TOKEN }));
  return root;
}

const journal = (root: string, day = DAY) => readFileSync(join(root, "Journal", `${day}.md`), "utf8");

// Fake TaskNotes.
let server: Server;
let port = 0;
let session: { taskPath: string } | null = null;
let running = false;
before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const ok = (data: unknown) => res.end(JSON.stringify({ success: true, data }));
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return res.writeHead(401).end("{}");
      const route = `${req.method} ${req.url}`;
      if (route === "GET /api/pomodoro/status") return ok({ isRunning: running, currentSession: session, timeRemaining: 1500 });
      if (route === "GET /api/time/active") return ok({ activeSessions: running && session ? [{ task: { id: session.taskPath } }] : [] });
      if (route === "POST /api/pomodoro/start") {
        session = { taskPath: JSON.parse(body).taskId };
        running = true;
        return ok({});
      }
      if (route === "POST /api/pomodoro/stop") {
        session = null;
        running = false;
        return ok({});
      }
      res.writeHead(404).end("{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
after(() => server.close());

test("plan: preview writes nothing; a second plan needs --replan", async () => {
  const root = vault();
  const p = await daily(root, "plan", "--item", "[[Write docs]] — ship it", "--item", "Call the bank", "--date", DAY, "--preview");
  assert.equal(p.code, 0);
  assert.deepEqual(p.out.lines, ["1. [[Write docs]] — ship it", "2. Call the bank"]);
  assert.equal(existsSync(join(root, "Journal", `${DAY}.md`)), false);

  await daily(root, "plan", "--item", "[[Write docs]] — ship it", "--item", "Call the bank", "--date", DAY);
  const text = journal(root);
  assert.ok(text.startsWith("---\ndate: 2026-01-06\n---\n\n## Plan\n\n<!-- hint -->\n1. [[Write docs]] — ship it\n2. Call the bank\n\n## Time log"));
  assert.equal((await daily(root, "plan", "--item", "x", "--date", DAY)).out.code, "plan_exists");
  await daily(root, "plan", "--item", "Call the bank", "--replan", "--date", DAY);
  assert.match(journal(root), /1\. Call the bank\n\n_Replanned at \d\d:\d\d\._\n\n## Time log/);
  assert.equal((await daily(root, "plan", "--item", "a", "--item", "b", "--item", "c", "--item", "d", "--date", DAY)).out.code, "bad_plan");
});

test("log: appends to the Time log; productive keys are refused; unknown keys warn", async () => {
  const root = vault();
  const r = await daily(root, "log", "--category", "interruption", "--text", "prod alert", "--time", "10:15", "--duration", "20m", "--trigger", "pager", "--date", DAY);
  assert.equal(r.out.line, "- 10:15 [interruption] (20m) — prod alert · trigger: pager");
  assert.ok(journal(root).includes("## Time log\n\n- 10:15 [interruption] (20m) — prod alert · trigger: pager\n\n## Closing Review"));
  assert.equal((await daily(root, "log", "--category", "p0", "--text", "x", "--date", DAY)).out.code, "productive_in_log");
  const odd = await daily(root, "log", "--category", "errand", "--text", "post office", "--time", "11:00", "--date", DAY);
  assert.equal(odd.out.countsAs, "other");
  assert.match(String(odd.out.warning), /counts as other/);
});

test("review: the journal Floor is met by reviewing a planned day; no dateModified on journals", async () => {
  const root = vault();
  await daily(root, "plan", "--item", "[[Write docs]]", "--item", "Call the bank", "--date", DAY);
  const json = JSON.stringify([
    { priority: "[[Write docs]]", outcome: "done", reason: "shipped" },
    { priority: "Call the bank", outcome: "not started", reason: "ran out of day", next: "carry forward" },
  ]);
  const prev = await daily(root, "review", "--json", json, "--date", DAY, "--preview");
  assert.deepEqual(prev.out.lines, ["1. [[Write docs]] · done · shipped · next: none", "2. Call the bank · not started · ran out of day · next: carry forward", "- Floor: met · opened and closed the journal"]);
  assert.ok(!journal(root).includes("Floor"));
  await daily(root, "review", "--json", json, "--date", DAY);
  const text = journal(root);
  assert.ok(text.includes("floorMet: true\nfloorNote: opened and closed the journal\n---"));
  assert.ok(!text.includes("dateModified"));
  assert.ok(text.includes("## Closing Review\n\n1. [[Write docs]] · done"));
  const bad = await daily(root, "review", "--json", JSON.stringify([{ priority: "x", outcome: "partial", reason: "y" }]), "--date", DAY);
  assert.equal(bad.out.code, "bad_review");
});

test("review on a task Floor asks for it; floor --met records it in both places", async () => {
  const root = vault({ floor: "[[Write docs]]" });
  await daily(root, "plan", "--item", "Call the bank", "--date", DAY);
  const r = await daily(root, "review", "--json", JSON.stringify([{ priority: "Call the bank", outcome: "done", reason: "done" }]), "--date", DAY);
  assert.equal(r.out.floorMet, null);
  const f = await daily(root, "floor", "--met", "no", "--note", "too tired · honestly", "--date", DAY);
  assert.equal(f.out.line, "- Floor: not met · too tired, honestly");
  const text = journal(root);
  assert.ok(text.includes("floorMet: false"));
  assert.ok(text.includes("1. Call the bank · done · done · next: none\n- Floor: not met · too tired, honestly"));
  const status = await daily(root, "floor", "--date", DAY);
  assert.deepEqual([status.out.floorMet, (status.out.floor as { kind: string }).kind], [false, "task"]);
});

test("logtime and done update the task note", async () => {
  const root = vault();
  const prev = await daily(root, "logtime", "Write docs", "--start", "09:00", "--end", "10:15", "--date", DAY, "--preview");
  assert.deepEqual([prev.out.minutes, prev.out.tier], [75, "p0"]);
  assert.ok(!readFileSync(join(root, "TaskNotes/Tasks/Write docs.md"), "utf8").includes("timeEntries"));
  await daily(root, "logtime", "write docs", "--start", "09:00", "--end", "10:15", "--date", DAY);
  const gathered = await daily(root, "gather", "--for", "midday", "--date", DAY);
  assert.deepEqual((gathered.out.today as { exists: boolean }).exists, false); // no journal yet: totals live on the task
  await daily(root, "log", "--category", "health", "--text", "run", "--duration", "30m", "--time", "07:00", "--date", DAY);
  const g2 = await daily(root, "gather", "--for", "midday", "--date", DAY);
  assert.deepEqual((g2.out.today as { minutesByCategory: unknown }).minutesByCategory, { p0: 75, health: 30 });
  assert.equal((await daily(root, "logtime", "Write docs", "--start", "01:00", "--end", "14:00", "--date", DAY)).out.code, "bad_time_entry");

  const d = await daily(root, "done", "Write docs", "--date", DAY);
  assert.equal(d.out.changed, true);
  const task = readFileSync(join(root, "TaskNotes/Tasks/Write docs.md"), "utf8");
  assert.ok(task.includes("status: done") && task.includes("completedDate: 2026-01-06"));
  assert.equal(task.match(/dateModified/g)?.length, 1);
  assert.ok(task.endsWith("---\nNotes.\n"));
  assert.equal((await daily(root, "done", "Water plants")).out.code, "recurring_task");
  assert.equal((await daily(root, "done", "nothing like it")).out.code, "task_not_found");
});

test("park adds to Notes and lists recent ideas", async () => {
  const root = vault();
  await daily(root, "park", "--text", "Try a standing desk", "--url", "https://example.com/desk", "--time", "11:00", "--date", DAY);
  await daily(root, "park", "--text", "Learn chess openings", "--time", "12:00", "--date", DAY);
  assert.ok(journal(root).endsWith("## Notes\n\n- Parked 11:00: Try a standing desk (https://example.com/desk)\n- Parked 12:00: Learn chess openings\n"));
  const list = await daily(root, "park", "--list", "--date", DAY);
  assert.equal((list.out.items as unknown[]).length, 2);
});

test("cutoff: set, nudge keeps cutoffSet, clear; HH:MM required", async () => {
  const root = vault();
  assert.equal((await daily(root, "cutoff", "+15", "--date", DAY)).out.code, "no_cutoff");
  assert.equal((await daily(root, "cutoff", "3:30pm", "--date", DAY)).out.code, "bad_cutoff");
  const set = await daily(root, "cutoff", "15:30", "--label", "pickup", "--date", DAY);
  assert.ok(journal(root).includes('cutoff: "15:30"') && journal(root).includes("cutoffLabel: pickup"));
  await daily(root, "cutoff", "+15", "--date", DAY);
  assert.ok(journal(root).includes('cutoff: "15:45"') && journal(root).includes(`cutoffSet: "${set.out.cutoffSet}"`));
  await daily(root, "cutoff", "--clear", "--date", DAY);
  assert.ok(!journal(root).includes("cutoff"));
});

test("gather: catch-up after a gap, closing question state, timer unavailable is not fatal", async () => {
  const root = vault();
  const start = await daily(root, "gather", "--for", "start", "--date", DAY);
  assert.equal(start.code, 0);
  assert.equal(start.out.offerCatchUp, true);
  assert.equal(start.out.daysSinceLastPlan, 3);
  assert.equal((start.out.priorities as { state: string }).state, "provisional");
  assert.equal((start.out.timer as { available: boolean; code: string }).code, "tasknotes_not_found");
  const end = await daily(root, "gather", "--for", "end", "--date", DAY);
  assert.deepEqual(end.out.closingQuestion, { file: null, ask: true });
});

test("timer: start, reset and stop through the API; Obsidian closed fails loudly; the token never shows", async () => {
  const root = vault({ apiPort: port });
  const s = await daily(root, "timer", "start", "Write docs", "--minutes", "25");
  assert.equal(s.code, 0);
  assert.equal((s.out.state as { taskTitle: string }).taskTitle, "Write docs");
  const r = await daily(root, "timer", "reset", "Write docs");
  assert.equal((r.out.state as { running: boolean }).running, true);
  const st = await daily(root, "timer", "stop");
  assert.equal((st.out.state as { active: boolean }).active, false);

  const closed = vault({ apiPort: 1 });
  const down = await daily(closed, "timer", "status");
  assert.equal(down.code, 1);
  assert.equal(down.out.code, "obsidian_unreachable");
  for (const raw of [s.raw, r.raw, st.raw, down.raw]) assert.ok(!raw.includes(TOKEN));
});

test("stdin carries the user's words untouched: apostrophes, quotes and $", async () => {
  const root = vault();
  const words = `couldn't focus, the "quick" fix cost $40 and \`an hour\``;
  await dailyStdin(root, JSON.stringify(["Fix the bug", "Pay the $40 invoice"]), "plan", "--json", "-", "--date", DAY);
  assert.ok(journal(root).includes("1. Fix the bug\n2. Pay the $40 invoice\n"));
  const r = await dailyStdin(root, JSON.stringify([{ priority: "Fix the bug", outcome: "partial", reason: words, next: "carry forward" }, { priority: "Pay the $40 invoice", outcome: "done", reason: "paid" }]), "review", "--json", "-", "--date", DAY);
  assert.equal(r.code, 0);
  assert.ok(journal(root).includes(`1. Fix the bug · partial · ${words} · next: carry forward`));
  await dailyStdin(root, `read about "it" · couldn't stop\n`, "log", "--category", "drift", "--duration", "30m", "--time", "15:00", "--text", "-", "--date", DAY);
  assert.equal((await dailyStdin(root, "not json", "review", "--json", "-", "--date", DAY)).out.code, "bad_json");
  const logged = await daily(root, "gather", "--for", "end", "--date", DAY);
  const entry = (logged.out.today as { timeLog: { text: string }[] }).timeLog[0];
  assert.equal(entry.text, `read about "it" · couldn't stop`);
});

test("gather lists the missed days and an unclosed last day", async () => {
  const root = vault();
  const g = await daily(root, "gather", "--for", "start", "--date", DAY);
  assert.deepEqual(g.out.missedDays, ["2026-01-04", "2026-01-05"]);
  assert.equal(g.out.lastReviewMissing, true);
});
