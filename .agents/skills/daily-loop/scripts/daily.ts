// daily-loop's engine. The agent composes the conversation; this script gathers facts and
// makes the confirmed edits. Every write command takes --preview, which returns exactly what
// would be written and writes nothing: show that bundle, and run without --preview only after
// the user says yes.
//
//   node .agents/skills/daily-loop/scripts/daily.ts <command> [options]
//
//   gather   --for start|midday|end
//   plan     --item "<priority>" (1–3 times, in rank order) | --json - (a JSON list of strings) [--replan]
//   review   --json - (a JSON list of {priority, outcome, reason, next}) [--floor-met yes|no --floor-note "…"]
//   log      --category <key> --text "…" [--time HH:MM] [--duration "…"] [--trigger "…"] [--displaced "…"]
//   logtime  <task> --start HH:MM --end HH:MM [--description "…"]
//   done     <task>
//   park     --text "…" [--url "…"]   |   park --list [--days N]
//   timer    status | start <task> [--minutes N] | stop | pause | resume | reset <task> [--minutes N]
//   cutoff   HH:MM [--label "…"] | +N | -N | --clear
//   floor    [--met yes|no --note "…"]
//
// Common options: --date YYYY-MM-DD (default today), --preview, --vault <path>.
//
// The user's own words can hold quotes, apostrophes or $: pass them on stdin with a quoted
// heredoc. `--json -` and `--text -` read stdin, e.g.
//   node …/daily.ts review --json - --preview <<'EOF'
//   [{"priority": "Draft the talk", "outcome": "partial", "reason": "couldn't focus", "next": "carry forward"}]
//   EOF

import { parseArgs } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { logCategory, isTierKey, loadConfig, type Config } from "../../../scripts/lib/config.ts";
import { runMain, StrideError } from "../../../scripts/lib/errors.ts";
import { parseNote, readNote, serializeNote, setFields, updateNoteFields } from "../../../scripts/lib/frontmatter.ts";
import {
  appendToSection,
  dayTotals,
  DISPOSITIONS,
  journalFloorMet,
  journalPath,
  journalTextOrNew,
  OUTCOMES,
  parseClosingReview,
  parsePlan,
  sectionLines,
  setSection,
} from "../../../scripts/lib/journal.ts";
import { currentSprint, planPath, sprintEndOf, sprintStart } from "../../../scripts/lib/sprint.ts";
import { TaskNotesClient, type TimerState } from "../../../scripts/lib/tasknotes-api.ts";
import { addTimeEntry, findTask, isDone, listEpics, listTasks, taskTier, wikilinkTarget, type Task } from "../../../scripts/lib/tasks.ts";
import { addDays, daysBetween, hhmmToMinutes, localDate, localHHMM, parseLocalDate } from "../../../scripts/lib/time.ts";
import { appendLogEntry, formatLogEntry } from "../../../scripts/lib/timelog.ts";
import { inVault, readText, vaultRoot, writeTextAtomic } from "../../../scripts/lib/vault.ts";

const OPTIONS = {
  for: { type: "string" },
  item: { type: "string", multiple: true },
  replan: { type: "boolean" },
  json: { type: "string" },
  "floor-met": { type: "string" },
  "floor-note": { type: "string" },
  category: { type: "string" },
  text: { type: "string" },
  time: { type: "string" },
  duration: { type: "string" },
  trigger: { type: "string" },
  displaced: { type: "string" },
  start: { type: "string" },
  end: { type: "string" },
  description: { type: "string" },
  url: { type: "string" },
  list: { type: "boolean" },
  days: { type: "string" },
  minutes: { type: "string" },
  label: { type: "string" },
  clear: { type: "boolean" },
  met: { type: "string" },
  note: { type: "string" },
  date: { type: "string" },
  preview: { type: "boolean" },
  vault: { type: "string" },
} as const;

type Opts = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>["values"];

// Set up inside runMain, so a bad option or vault becomes a JSON error, not a stack trace.
let opt: Opts;
let command: string | undefined;
let args: string[];
let root: string;
let config: Config;
let warnings: string[];
let now: Date;
let day: string;
let preview: boolean;

function setup(): void {
  let parsed;
  try {
    parsed = parseArgs({ options: OPTIONS, allowPositionals: true });
  } catch (err) {
    throw new StrideError("bad_option", (err as Error).message, "See the usage at the top of daily.ts.");
  }
  opt = parsed.values;
  [command, ...args] = parsed.positionals;
  root = vaultRoot(opt.vault);
  ({ config, warnings } = loadConfig(root));
  now = new Date();
  day = opt.date ?? localDate(now);
  parseLocalDate(day);
  preview = opt.preview === true;
}

const need = (v: string | undefined, flag: string): string => {
  if (v === undefined || v.trim() === "") throw new StrideError("missing_option", `${command} needs ${flag}.`, "");
  return v.trim();
};

let stdinCache: string | null = null;
/** An option's value, or stdin when the value is "-". */
function valueOrStdin(v: string | undefined): string | undefined {
  if (v !== "-") return v;
  stdinCache ??= readFileSync(0, "utf8");
  return stdinCache.trim();
}

function parseJson(v: string | undefined, what: string): unknown {
  const text = need(valueOrStdin(v), "--json");
  try {
    return JSON.parse(text);
  } catch {
    throw new StrideError("bad_json", `--json isn't valid JSON (${what}).`, "Pass it on stdin with a quoted heredoc: --json - <<'EOF' … EOF.");
  }
}

const yesNo = (v: string | undefined, flag: string): boolean => {
  const s = need(v, flag).toLowerCase();
  if (s === "yes") return true;
  if (s === "no") return false;
  throw new StrideError("bad_option", `${flag} must be yes or no.`, "");
};

/** Write a journal (or show what would be written). Journals never get `dateModified`. */
function writeJournal(text: string, summary: Record<string, unknown>) {
  if (!preview) writeTextAtomic(journalPath(root, config, day), text);
  return { ok: true, preview, date: day, ...summary };
}

function journalFields(text: string, fields: Record<string, unknown>): string {
  return serializeNote(setFields(parseNote(text, `the ${day} journal`), fields));
}

function resolveTask(query: string | undefined, includeDone = false): Task {
  return findTask(listTasks(root, config), need(query, "a task name"), { includeDone });
}

// ---- reading --------------------------------------------------------------------------------

function priorities() {
  const text = readText(inVault(root, "Priorities.md"));
  if (text === null) return { exists: false, state: "stub", paused: false, pausedUntil: null, sections: {} };
  const data = parseNote(text, "Priorities.md").data;
  const state = data.stride === "stub" || data.stride === "provisional" ? data.stride : "set";
  const pausedUntil = typeof data.introspectionPausedUntil === "string" ? data.introspectionPausedUntil : null;
  const grab = (h: string) => sectionLines(text, h).join("\n").replace(/<!--[\s\S]*?-->/g, "").trim();
  return {
    exists: true,
    state,
    pausedUntil,
    paused: pausedUntil !== null && day < pausedUntil,
    sections: {
      season: grab("Your season"),
      priorities: grab("Priorities"),
      tiers: grab("Tiers"),
      dayShape: grab("Day shape"),
      lifts: grab("What lifts you"),
      drains: grab("What drains you"),
      gotThrough: grab("What's got you through before"),
    },
  };
}

function sprintInfo() {
  const id = currentSprint(root, config, day);
  if (!id) return null;
  const start = sprintStart(config, id)!;
  const end = sprintEndOf(root, config, id);
  const note = readNote(planPath(root, config, id));
  const text = readText(planPath(root, config, id)) ?? "";
  const outcomes = sectionLines(text, "Weekly Outcomes")
    .map((l) => /^\d+\.\s+(.*\S)/.exec(l)?.[1])
    .filter((s): s is string => s !== undefined);
  const floorText = sectionLines(text, "Floor").map((l) => l.trim()).filter((l) => l !== "" && !l.startsWith("<!--"))[0] ?? null;
  const floorKey = note?.data.floor;
  const floorTask = typeof floorKey === "string" && floorKey !== "journal" ? wikilinkTarget(floorKey) : null;
  return {
    id,
    start,
    end,
    daysLeft: Math.max(0, daysBetween(day, end) + 1),
    weeklyOutcomes: outcomes,
    floor: { kind: floorTask ? "task" : "journal", task: floorTask, text: floorText ?? "Open and close the day's journal." },
  };
}

function dayView(date: string) {
  const text = readText(journalPath(root, config, date));
  if (text === null) return { date, exists: false };
  const fm = parseNote(text, `the ${date} journal`).data;
  const totals = dayTotals(root, config, date);
  return {
    date,
    exists: true,
    plan: parsePlan(text),
    review: parseClosingReview(text),
    minutesByCategory: totals.minutesByCategory,
    totals: totals.totals,
    cutoff: totals.cutoff,
    cutoffLabel: totals.cutoffLabel,
    floorMet: typeof fm.floorMet === "boolean" ? fm.floorMet : null,
    floorNote: typeof fm.floorNote === "string" ? fm.floorNote : null,
    timeLog: totals.entries.map((e) => ({ time: e.time, category: e.category, minutes: e.minutes, text: e.text, trigger: e.trigger, displaced: e.displaced })),
    parked: sectionLines(text, "Notes").filter((l) => l.startsWith("- Parked ")).length,
  };
}

/** The latest day before `date` whose journal has a Plan, looking back up to 60 days. */
function lastPlannedDay(date: string): string | null {
  for (let i = 1; i <= 60; i++) {
    const d = addDays(date, -i);
    const text = readText(journalPath(root, config, d));
    if (text !== null && parsePlan(text).length > 0) return d;
  }
  return null;
}

async function timerView(): Promise<Record<string, unknown>> {
  try {
    const state = await TaskNotesClient.fromVault(root).state();
    return { available: true, ...state };
  } catch (err) {
    if (err instanceof StrideError) return { available: false, code: err.code, message: err.message, hint: err.hint };
    throw err;
  }
}

async function gather() {
  const mode = need(opt.for, "--for start|midday|end");
  if (!["start", "midday", "end"].includes(mode)) throw new StrideError("bad_option", "--for must be start, midday or end.", "");
  const tasks = listTasks(root, config);
  const epics = listEpics(root, config);
  const sprint = sprintInfo();
  const brief = (t: Task) => ({ title: t.title, name: t.name, status: t.status, priority: t.priority, tier: taskTier(t, epics), tierLabel: config.tiers[taskTier(t, epics)], projects: t.projects, due: t.data.due ?? null, scheduled: t.data.scheduled ?? null });
  const inSprint = sprint ? tasks.filter((t) => t.sprint === sprint.id) : [];
  const open = inSprint.filter((t) => !isDone(t));
  const outside = tasks.filter((t) => !isDone(t) && t.sprint !== sprint?.id && (t.status === "in-progress" || typeof t.data.due === "string"));
  const today = dayView(day);
  const last = lastPlannedDay(day);
  const result: Record<string, unknown> = {
    ok: true,
    mode,
    date: day,
    now: localHHMM(now),
    roleNames: config.roleNames,
    candour: config.candour,
    configWarnings: warnings,
    priorities: priorities(),
    sprint,
    sprintTasks: { open: open.map(brief), doneCount: inSprint.length - open.length },
    otherActiveTasks: outside.map(brief),
    today,
    goals: { dailyProductiveMinutes: Math.round(config.goals.dailyProductiveHours * 60), weeklyHours: config.goals.weeklyHours },
    timer: await timerView(),
  };
  if (mode === "start") {
    result.lastPlannedDay = last ? dayView(last) : null;
    result.daysSinceLastPlan = last ? daysBetween(last, day) : null;
    // A gap of more than one day (yesterday unplanned) means a missed ritual: offer one optional Catch-up Brief.
    result.offerCatchUp = last !== null && daysBetween(last, day) > 1;
    // The days in between with no Plan: compare them with the user's Day shape before offering a brief.
    result.missedDays = last ? Array.from({ length: daysBetween(last, day) - 1 }, (_, i) => addDays(last, i + 1)) : [];
    const lastText = last ? readText(journalPath(root, config, last)) : null;
    result.lastReviewMissing = lastText !== null && parseClosingReview(lastText).items.length === 0;
  }
  if (mode === "end") {
    const q = inVault(root, ".agents/skills/introspection/references/closing-questions.md");
    const p = result.priorities as ReturnType<typeof priorities>;
    result.closingQuestion = { file: existsSync(q) ? ".agents/skills/introspection/references/closing-questions.md" : null, ask: p.state === "provisional" && !p.paused };
    result.floorStatus = sprint?.floor.kind === "journal" ? { kind: "journal", metIfReviewed: parsePlan(journalTextOrNew(root, config, day).text).length > 0 } : { kind: "task", task: sprint?.floor.task ?? null };
  }
  return result;
}

// ---- writing --------------------------------------------------------------------------------

function plan() {
  const raw = opt.json !== undefined ? parseJson(opt.json, "a list of priorities") : (opt.item ?? []);
  if (!Array.isArray(raw) || raw.some((s) => typeof s !== "string")) throw new StrideError("bad_plan", "The priorities must be a list of strings.", "");
  const items = (raw as string[]).map((s) => s.replace(/[\r\n]+/g, " ").trim()).filter((s) => s !== "");
  if (items.length < 1 || items.length > 3) throw new StrideError("bad_plan", "The Opening Plan has one to three ranked priorities.", "Pass --item once per priority, in rank order.");
  const { text } = journalTextOrNew(root, config, day);
  const content = items.map((s, i) => `${i + 1}. ${s}`);
  if (opt.replan) content.push("", `_Replanned at ${localHHMM(now)}._`);
  else if (parsePlan(text).length > 0) throw new StrideError("plan_exists", "Today already has a Plan.", "To change it, confirm a replan with the user and pass --replan.");
  return writeJournal(setSection(text, "Plan", content), { section: "Plan", lines: content });
}

function review() {
  const raw = parseJson(opt.json, "a list of { priority, outcome, reason, next }");
  if (!Array.isArray(raw) || raw.length === 0) throw new StrideError("bad_review", "The Closing Review needs one entry per priority.", "");
  const clean = (s: unknown) => String(s ?? "").replace(/[\r\n]+/g, " ").replaceAll(" · ", ", ").trim();
  const lines = raw.map((r, i) => {
    const e = r as Record<string, unknown>;
    const outcome = clean(e.outcome);
    const next = clean(e.next) || (outcome === "done" ? "none" : "");
    if (!(OUTCOMES as readonly string[]).includes(outcome)) throw new StrideError("bad_review", `Entry ${i + 1}: outcome must be one of ${OUTCOMES.join(", ")}.`, "");
    if (!(DISPOSITIONS as readonly string[]).includes(next)) throw new StrideError("bad_review", `Entry ${i + 1}: next must be one of ${DISPOSITIONS.join(", ")}.`, "");
    if (next === "none" && outcome !== "done") throw new StrideError("bad_review", `Entry ${i + 1}: an unfinished priority needs a next step (carry forward, revise, delegate, defer or drop).`, "");
    const priority = clean(e.priority);
    const reason = clean(e.reason) || "—";
    if (priority === "") throw new StrideError("bad_review", `Entry ${i + 1} needs its priority.`, "");
    return `${i + 1}. ${priority} · ${outcome} · ${reason} · next: ${next}`;
  });

  const { text } = journalTextOrNew(root, config, day);
  const sprint = sprintInfo();
  let floorMet: boolean | null = null;
  let floorNote = "";
  if (opt["floor-met"] !== undefined) {
    floorMet = yesNo(opt["floor-met"], "--floor-met");
    floorNote = need(opt["floor-note"], "--floor-note");
  } else if (!sprint || sprint.floor.kind === "journal") {
    floorMet = parsePlan(text).length > 0; // reviewing now closes the journal
    floorNote = floorMet ? "opened and closed the journal" : "no Opening Plan today";
  }
  const content = [...lines];
  if (floorMet !== null) content.push(`- Floor: ${floorMet ? "met" : "not met"} · ${floorNote.replaceAll(" · ", ", ")}`);
  let next = setSection(text, "Closing Review", content);
  if (floorMet !== null) next = journalFields(next, { floorMet, floorNote });
  return writeJournal(next, { section: "Closing Review", lines: content, floorMet, floorNote: floorMet === null ? null : floorNote });
}

function log() {
  const category = need(opt.category, "--category");
  if (isTierKey(category) || config.categories.some((c) => c.key === category && c.role === "productive")) {
    throw new StrideError("productive_in_log", "Productive time isn't logged in the Time log: it comes from task timers.", "Use `logtime <task> --start HH:MM --end HH:MM` to record time spent on a task.");
  }
  const entry = {
    time: opt.time ?? localHHMM(now),
    category,
    duration: opt.duration ?? null,
    text: need(valueOrStdin(opt.text), "--text"),
    trigger: opt.trigger ?? null,
    displaced: opt.displaced ?? null,
  };
  const line = formatLogEntry(entry);
  const { text } = journalTextOrNew(root, config, day);
  const counted = logCategory(config, category);
  const known = config.categories.some((c) => c.key === category);
  return {
    ...writeJournal(appendLogEntry(text, entry), { section: "Time log", line }),
    countsAs: counted.key,
    role: counted.role,
    ...(known ? {} : { warning: `"${category}" isn't a category in config, so it counts as other.` }),
  };
}

function atLocal(date: string, hhmm: string, flag: string): Date {
  const mins = /^\d\d:\d\d$/.test(hhmm) ? hhmmToMinutes(hhmm) : null;
  if (mins === null) throw new StrideError("bad_option", `${flag} must be 24-hour HH:MM.`, "");
  const d = parseLocalDate(date);
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
}

function logtime() {
  const task = resolveTask(args[0], true);
  const start = atLocal(day, need(opt.start, "--start"), "--start");
  let end = atLocal(day, need(opt.end, "--end"), "--end");
  if (end <= start) end = atLocal(addDays(day, 1), opt.end!, "--end"); // crossed midnight
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  const bundle = { task: task.title, id: task.id, start: opt.start, end: opt.end, minutes, tier: taskTier(task, listEpics(root, config)) };
  if (preview) {
    // Validate exactly as the write would, without writing.
    if (minutes > 12 * 60) throw new StrideError("bad_time_entry", "A single time entry can't be longer than 12 hours.", "Split it into separate entries.");
    if (end.getTime() > now.getTime() + 60_000) throw new StrideError("bad_time_entry", "A time entry can't end in the future.", "Log it once the time has been spent, or start the timer instead.");
    return { ok: true, preview, ...bundle };
  }
  addTimeEntry(task, start, end, { description: opt.description, now });
  return { ok: true, preview, ...bundle };
}

function done() {
  const task = resolveTask(args[0], true);
  if (task.data.recurrence !== undefined && task.data.recurrence !== null && task.data.recurrence !== "") {
    throw new StrideError("recurring_task", `"${task.title}" repeats, so it's completed in Obsidian, one occurrence at a time.`, "Tick today's occurrence in TaskNotes.");
  }
  if (isDone(task)) return { ok: true, preview, task: task.title, changed: false };
  const fields = { status: "done", completedDate: day };
  if (!preview) updateNoteFields(task.path, fields, { now });
  return { ok: true, preview, task: task.title, id: task.id, changed: true, fields };
}

function park() {
  if (opt.list) {
    const days = opt.days ? Number(opt.days) : 30;
    if (!Number.isInteger(days) || days < 1 || days > 366) throw new StrideError("bad_option", "--days must be 1 to 366.", "");
    const items: { date: string; line: string }[] = [];
    for (let i = 0; i < days; i++) {
      const d = addDays(day, -i);
      const text = readText(journalPath(root, config, d));
      if (text === null) continue;
      for (const l of sectionLines(text, "Notes")) if (l.startsWith("- Parked ")) items.push({ date: d, line: l.slice(2) });
    }
    return { ok: true, days, items };
  }
  const idea = need(valueOrStdin(opt.text), "--text").replace(/[\r\n]+/g, " ");
  const line = `- Parked ${opt.time ?? localHHMM(now)}: ${idea}${opt.url ? ` (${opt.url.trim()})` : ""}`;
  const { text } = journalTextOrNew(root, config, day);
  return writeJournal(appendToSection(text, "Notes", line), { section: "Notes", line });
}

async function timer() {
  const action = args[0] ?? "status";
  const client = TaskNotesClient.fromVault(root);
  const minutes = opt.minutes === undefined ? undefined : Number(opt.minutes);
  const named = (s: TimerState) => {
    const t = s.taskId ? listTasks(root, config).find((x) => x.id === s.taskId) : undefined;
    return { ...s, taskTitle: t?.title ?? null };
  };
  switch (action) {
    case "status":
      return { ok: true, action, state: named(await client.state()) };
    case "start": {
      const task = resolveTask(args[1]);
      return { ok: true, action, task: task.title, state: named(await client.start(task.id, minutes)) };
    }
    case "reset": {
      // "I've been drifting, reset my timer": stop what's there (its time is kept on its task), start fresh.
      const task = resolveTask(args[1]);
      const stopped = await client.stop();
      return { ok: true, action, task: task.title, stoppedFirst: stopped.active === false, state: named(await client.start(task.id, minutes)) };
    }
    case "stop":
    case "pause":
    case "resume":
      return { ok: true, action, state: named(await client[action]()) };
    default:
      throw new StrideError("bad_option", `Unknown timer action "${action}".`, "Use status, start, stop, pause, resume or reset.");
  }
}

function cutoff() {
  const { text } = journalTextOrNew(root, config, day);
  const fm = parseNote(text, `the ${day} journal`).data;
  if (opt.clear) {
    return writeJournal(journalFields(text, { cutoff: undefined, cutoffSet: undefined, cutoffLabel: undefined }), { cutoff: null });
  }
  const arg = need(args[0], "a time (HH:MM) or a nudge (+N / -N)");
  const nudge = /^([+-])(\d{1,3})$/.exec(arg);
  if (nudge) {
    const current = typeof fm.cutoff === "string" ? hhmmToMinutes(fm.cutoff) : null;
    if (current === null) throw new StrideError("no_cutoff", "There's no hard stop set today to move.", "Set one first with a time.");
    const mins = current + (nudge[1] === "+" ? 1 : -1) * Number(nudge[2]);
    if (mins < 0 || mins >= 24 * 60) throw new StrideError("bad_cutoff", "That would move the hard stop past midnight.", "");
    const hhmm = `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
    return writeJournal(journalFields(text, { cutoff: hhmm }), { cutoff: hhmm, cutoffSet: fm.cutoffSet ?? null, nudged: arg });
  }
  if (!/^\d\d:\d\d$/.test(arg) || hhmmToMinutes(arg) === null) {
    throw new StrideError("bad_cutoff", "The hard stop must be a 24-hour time, HH:MM.", "Work out AM or PM from context and pass 24-hour time, e.g. 15:30.");
  }
  const fields: Record<string, unknown> = { cutoff: arg, cutoffSet: localHHMM(now), cutoffLabel: opt.label?.trim() || undefined };
  return writeJournal(journalFields(text, fields), { cutoff: arg, cutoffSet: fields.cutoffSet, cutoffLabel: fields.cutoffLabel ?? null });
}

function floor() {
  const sprint = sprintInfo();
  const { text, exists } = journalTextOrNew(root, config, day);
  const fm = exists ? parseNote(text, `the ${day} journal`).data : {};
  const status = {
    sprint: sprint?.id ?? null,
    floor: sprint?.floor ?? { kind: "journal", task: null, text: "Open and close the day's journal." },
    floorMet: typeof fm.floorMet === "boolean" ? fm.floorMet : null,
    floorNote: typeof fm.floorNote === "string" ? fm.floorNote : null,
    journalFloorMetNow: journalFloorMet(text),
  };
  if (opt.met === undefined) return { ok: true, date: day, ...status };
  const met = yesNo(opt.met, "--met");
  const note = need(opt.note, "--note").replace(/[\r\n]+/g, " ").replaceAll(" · ", ", ");
  const line = `- Floor: ${met ? "met" : "not met"} · ${note}`;
  const reviewLines = sectionLines(text, "Closing Review");
  const kept = reviewLines.filter((l) => !l.startsWith("- Floor: ") && !/^\s*<!--.*-->\s*$/.test(l));
  while (kept.length > 0 && kept[kept.length - 1].trim() === "") kept.pop();
  while (kept.length > 0 && kept[0].trim() === "") kept.shift();
  const next = journalFields(setSection(text, "Closing Review", [...kept, line]), { floorMet: met, floorNote: note });
  return writeJournal(next, { floorMet: met, floorNote: note, line });
}

await runMain(async () => {
  setup();
  switch (command) {
    case "gather":
      return gather();
    case "plan":
      return plan();
    case "review":
      return review();
    case "log":
      return log();
    case "logtime":
      return logtime();
    case "done":
      return done();
    case "park":
      return park();
    case "timer":
      return timer();
    case "cutoff":
      return cutoff();
    case "floor":
      return floor();
    default:
      throw new StrideError("bad_command", command ? `Unknown command "${command}".` : "No command given.", "Commands: gather, plan, review, log, logtime, done, park, timer, cutoff, floor.");
  }
});
