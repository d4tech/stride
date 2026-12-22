// weekly-review's engine. The numbers come from here; the judgment comes from the agent.
// Every write command takes --preview, which returns exactly what would be written.
//
//   node .agents/skills/weekly-review/scripts/weekly.ts <command> [options]
//
//   factsheet     [--sprint <id>] [--prev N]          the week's evidence, read only
//   write-review  --sprint <id> --json -               the Review note (re-running replaces it)
//   config        --json -                             confirmed bar, target or tier-label changes
//   epic          --name "…" --tier p0..p3 [--mode advance|steady-state] --json -
//   link          --name "<epic>" --json - (a list of task names)  makes it each task's first epic
//
// Common options: --date YYYY-MM-DD (default today), --preview, --vault <path>.
// Pass the user's words and the review text on stdin with a quoted heredoc (`--json -`).

import { parseArgs } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { categoryLabel, checkConfigPatch, isTierKey, loadConfig, roleOf, TIER_KEYS, writeConfig, type Config, type TierKey } from "../../../scripts/lib/config.ts";
import { runMain, StrideError } from "../../../scripts/lib/errors.ts";
import { parseNote, readNote, serializeNote, setFields, updateNoteFields } from "../../../scripts/lib/frontmatter.ts";
import { dayTotals, journalPath, parseClosingReview, parsePlan, sectionLines } from "../../../scripts/lib/journal.ts";
import { currentSprint, listSprints, planPath, sprintEndOf, sprintStart } from "../../../scripts/lib/sprint.ts";
import { findTask, isDone, listEpics, listTasks, wikilinkTarget, MAX_ENTRY_MINUTES, taskTier, timeEntriesOf, type Epic, type Task } from "../../../scripts/lib/tasks.ts";
import { addDays, localDate, parseLocalDate } from "../../../scripts/lib/time.ts";
import { inVault, readText, vaultRoot, writeTextAtomic } from "../../../scripts/lib/vault.ts";

const OPTIONS = {
  sprint: { type: "string" },
  prev: { type: "string" },
  json: { type: "string" },
  name: { type: "string" },
  tier: { type: "string" },
  mode: { type: "string" },
  date: { type: "string" },
  preview: { type: "boolean" },
  vault: { type: "string" },
} as const;

type Opts = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>["values"];

let opt: Opts;
let command: string | undefined;
let root: string;
let config: Config;
let warnings: string[];
let today: string;
let preview: boolean;

function setup(): void {
  let parsed;
  try {
    parsed = parseArgs({ options: OPTIONS, allowPositionals: true });
  } catch (err) {
    throw new StrideError("bad_option", (err as Error).message, "See the usage at the top of weekly.ts.");
  }
  opt = parsed.values;
  command = parsed.positionals[0];
  root = vaultRoot(opt.vault);
  ({ config, warnings } = loadConfig(root));
  today = opt.date ?? localDate();
  parseLocalDate(today);
  preview = opt.preview === true;
}


const need = (v: string | undefined, flag: string): string => {
  if (v === undefined || v.trim() === "") throw new StrideError("missing_option", `${command} needs ${flag}.`, "");
  return v.trim();
};

let stdinCache: string | null = null;
function parseJson(v: string | undefined): unknown {
  let text = need(v, "--json");
  if (text === "-") text = (stdinCache ??= readFileSync(0, "utf8")).trim();
  try {
    return JSON.parse(text);
  } catch {
    throw new StrideError("bad_json", "--json isn't valid JSON.", "Pass it on stdin with a quoted heredoc: --json - <<'EOF' … EOF.");
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function resolveSprint(): string {
  if (opt.sprint) {
    if (sprintStart(config, opt.sprint) === null) throw new StrideError("bad_sprint", `"${opt.sprint}" isn't a sprint id (${config.sprint.prefix}-yyyymmdd).`, "");
    return opt.sprint;
  }
  const id = currentSprint(root, config, today);
  if (!id) throw new StrideError("no_sprint", "There's no sprint Plan note yet, so there's no week to review.", "Plan a sprint first with the sprint skill.");
  return id;
}

function days(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Tracked minutes per task within [start, end] (local days of each entry's start). */
function trackedIn(task: Task, start: string, end: string): number {
  let total = 0;
  for (const e of timeEntriesOf(task)) {
    if (e.end === null || e.minutes <= 0 || e.minutes > MAX_ENTRY_MINUTES) continue;
    const d = localDate(e.start);
    if (d >= start && d <= end) total += e.minutes;
  }
  return Math.round(total);
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// ---- factsheet ------------------------------------------------------------------------------

interface DayFacts {
  date: string;
  hasJournal: boolean;
  plan: string[];
  review: { priority: string; outcome: string | null; reason: string; next: string | null }[];
  floorMet: boolean | null;
  floorNote: string | null;
  productiveMinutes: number;
  minutesByCategory: Record<string, number>;
  entries: { time: string; category: string; minutes: number; text: string; trigger: string | null; displaced: string | null }[];
}

function dayFacts(date: string): DayFacts {
  const text = readText(journalPath(root, config, date));
  const totals = dayTotals(root, config, date);
  const fm = text ? parseNote(text, `the ${date} journal`).data : {};
  return {
    date,
    hasJournal: text !== null,
    plan: text ? parsePlan(text).map((p) => p.text) : [],
    review: text ? parseClosingReview(text).items.map(({ priority, outcome, reason, next }) => ({ priority, outcome, reason, next })) : [],
    floorMet: typeof fm.floorMet === "boolean" ? fm.floorMet : null,
    floorNote: typeof fm.floorNote === "string" ? fm.floorNote : null,
    productiveMinutes: totals.totals.productive,
    minutesByCategory: totals.minutesByCategory,
    entries: totals.entries.map((e) => ({ time: e.time, category: e.category, minutes: e.minutes, text: e.text, trigger: e.trigger, displaced: e.displaced })),
  };
}

const TAIL_KEYS = new Set(["drift", "avoidance", "recovery"]);

/**
 * Interruption episodes, mechanically: an `interruption` entry opens a span; following days that
 * log only drift, avoidance or recovery attach as its tail; a day with neither closes it. Each day
 * is labelled `shrunk` (some productive time) or `zeroed` (none). Judgment is the agent's job.
 */
function episodes(facts: DayFacts[]) {
  const out: { start: string; end: string; triggers: string[]; displaced: string[]; days: { date: string; label: string; productiveMinutes: number; floorMet: boolean | null; floorNote: string | null }[] }[] = [];
  let open: (typeof out)[number] | null = null;
  for (const d of facts) {
    const opens = d.entries.filter((e) => e.category === "interruption");
    const tail = d.entries.some((e) => TAIL_KEYS.has(e.category));
    if (opens.length > 0) {
      open = { start: d.date, end: d.date, triggers: [], displaced: [], days: [] };
      out.push(open);
    } else if (!(open && tail)) {
      open = null;
      continue;
    }
    open!.end = d.date;
    for (const e of opens) {
      if (e.trigger) open!.triggers.push(e.trigger);
      if (e.displaced) open!.displaced.push(e.displaced);
    }
    open!.days.push({ date: d.date, label: d.productiveMinutes > 0 ? "shrunk" : "zeroed", productiveMinutes: d.productiveMinutes, floorMet: d.floorMet, floorNote: d.floorNote });
  }
  return out;
}

/** Priorities whose Closing Review said "carry forward" on two or more days. */
function repeatedCarries(facts: DayFacts[]) {
  // Match case-insensitively, but report the priority as the user first wrote it.
  const counts = new Map<string, { priority: string; dates: string[] }>();
  for (const d of facts) {
    for (const r of d.review) {
      if (r.next !== "carry forward") continue;
      const key = r.priority.toLowerCase().replace(/\s+/g, " ").trim();
      const seen = counts.get(key) ?? { priority: r.priority.trim(), dates: [] };
      seen.dates.push(d.date);
      counts.set(key, seen);
    }
  }
  return [...counts.values()].filter((c) => c.dates.length >= 2);
}

function taskFacts(task: Task, epics: Map<string, Epic>, start: string, end: string) {
  const tier = taskTier(task, epics);
  const tracked = trackedIn(task, start, end);
  const estimate = num(task.data.timeEstimate);
  const rollovers = num(task.data.rollovers) ?? 0;
  const flags: string[] = [];
  if (tier === "p0" && !isDone(task)) flags.push("tier1-open");
  if (rollovers >= 2) flags.push("rolled-repeatedly");
  if (estimate !== null && tracked > estimate * 1.5) flags.push("over-estimate");
  if (isDone(task) && tracked === 0) flags.push("done-untracked");
  if (!isDone(task) && tracked === 0) flags.push("untouched-on-timer");
  if (task.projects.length === 0) flags.push("no-epic");
  return { title: task.title, name: task.name, status: task.status, priority: task.priority, tier, trackedMinutes: tracked, estimateMinutes: estimate, rollovers, flags };
}

function factsheet() {
  const id = resolveSprint();
  const start = sprintStart(config, id)!;
  const end = sprintEndOf(root, config, id);
  const until = today < end ? today : end;
  const live = today <= end;
  const tasks = listTasks(root, config);
  const epics = listEpics(root, config);
  const mine = tasks.filter((t) => t.sprint === id);

  // Group by first epic, in tier order (Tier 1 first), then unassigned.
  const groups = new Map<string, ReturnType<typeof taskFacts>[]>();
  for (const t of mine) {
    const key = t.projects[0] && epics.has(t.projects[0]) ? t.projects[0] : "(no epic)";
    groups.set(key, [...(groups.get(key) ?? []), taskFacts(t, epics, start, until)]);
  }
  const tierRank = (k: string) => (k === "(no epic)" ? 9 : TIER_KEYS.indexOf(epics.get(k)!.tier));
  const byEpic = [...groups.entries()]
    .sort((a, b) => tierRank(a[0]) - tierRank(b[0]) || a[0].localeCompare(b[0]))
    .map(([name, list]) => {
      const epic = epics.get(name);
      const epicText = epic ? readText(epic.path) ?? "" : "";
      const rationale = sectionLines(epicText, "Tier rationale").join(" ").trim();
      const gateLines = sectionLines(epicText, "Gates").map((l) => /^- \[( |x|X)\] (.*?)(?: — ✓.*)?$/.exec(l.trimEnd())).filter((m): m is RegExpExecArray => m !== null);
      const k = num(epic?.data.pareto_trigger_k) ?? gateLines.length;
      const gates = epic?.data.progress_mode === "advance" && gateLines.length > 0
        ? { done: gateLines.filter((m) => m[1] !== " ").length, total: gateLines.length, paretoK: k, paretoDone: gateLines.slice(0, k).every((m) => m[1] !== " "), next: gateLines.find((m) => m[1] === " ")?.[2] ?? null }
        : null;
      return {
        epic: name,
        tier: epic?.tier ?? null,
        tierLabel: epic ? config.tiers[epic.tier] : null,
        tierRationale: rationale || null,
        progressMode: epic ? (epic.data.progress_mode === "advance" ? "advance" : "steady-state") : null,
        gates,
        done: list.filter((t) => t.status === "done").length,
        total: list.length,
        trackedMinutes: list.reduce((s, t) => s + t.trackedMinutes, 0),
        tasks: list,
      };
    });

  const facts = days(start, until).map(dayFacts);
  const minutesByCategory: Record<string, number> = {};
  for (const d of facts) for (const [k, m] of Object.entries(d.minutesByCategory)) minutesByCategory[k] = (minutesByCategory[k] ?? 0) + m;
  const daysElapsed = facts.length;
  const productive = TIER_KEYS.reduce((s, k) => s + (minutesByCategory[k] ?? 0), 0);
  const weeklyTargets = Object.entries(config.goals.weeklyHours).map(([key, hours]) => ({
    key,
    label: categoryLabel(config, key),
    targetMinutes: Math.round(hours * 60),
    actualMinutes: minutesByCategory[key] ?? 0,
  }));

  // Trend: earlier sprints, by what the task notes say now (rolled-over tasks moved on, so this undercounts their misses).
  const prevN = opt.prev ? Number(opt.prev) : 2;
  const earlier = listSprints(root, config).filter((s) => s < id).slice(-Math.max(0, prevN));
  const trend = earlier.map((sid) => {
    const s = sprintStart(config, sid)!;
    const e = sprintEndOf(root, config, sid);
    const list = tasks.filter((t) => t.sprint === sid);
    let mins = 0;
    for (const t of tasks) mins += trackedIn(t, s, e);
    return { sprint: sid, done: list.filter(isDone).length, total: list.length, productiveMinutes: mins };
  });

  const planText = readText(planPath(root, config, id)) ?? "";
  const planNote = readNote(planPath(root, config, id));
  const pText = readText(inVault(root, "Priorities.md"));
  const pData = pText ? parseNote(pText, "Priorities.md").data : {};
  const reviewsSoFar = listSprints(root, config).filter((s) => existsSync(reviewPath(s)));
  const firstReview = reviewsSoFar.filter((s) => s !== id).length === 0;
  const pausedUntil = typeof pData.introspectionPausedUntil === "string" ? pData.introspectionPausedUntil : null;

  return {
    ok: true,
    sprint: id,
    start,
    end,
    live,
    daysElapsed,
    roleNames: config.roleNames,
    candour: config.candour,
    configWarnings: warnings,
    firstReview,
    priorities: {
      state: pData.stride === "stub" || pData.stride === "provisional" ? pData.stride : pText === null ? "stub" : "set",
      introspectionPausedUntil: pausedUntil,
      // A wellbeing pause covers part of this window: never read those days as avoidance.
      pauseOverlapsWeek: pausedUntil !== null && pausedUntil > start,
    },
    weeklyOutcomes: sectionLines(planText, "Weekly Outcomes").map((l) => /^\d+\.\s+(.*\S)/.exec(l)?.[1]).filter((s): s is string => s !== undefined),
    floor: { kind: typeof planNote?.data.floor === "string" && planNote.data.floor !== "journal" ? "task" : "journal", value: planNote?.data.floor ?? "journal", daysMet: facts.filter((d) => d.floorMet === true).length, daysNotMet: facts.filter((d) => d.floorMet === false).length, daysUnrecorded: facts.filter((d) => d.floorMet === null).length },
    byEpic,
    days: facts,
    rituals: { opened: facts.filter((d) => d.plan.length > 0).length, closed: facts.filter((d) => d.review.length > 0).length, days: daysElapsed },
    repeatedCarryForwards: repeatedCarries(facts),
    episodes: episodes(facts),
    totals: {
      minutesByCategory,
      productiveMinutes: productive,
      dailyAverageProductive: daysElapsed ? Math.round(productive / daysElapsed) : 0,
      dailyBarMinutes: Math.round(config.goals.dailyProductiveHours * 60),
      daysAtBar: facts.filter((d) => d.productiveMinutes >= config.goals.dailyProductiveHours * 60).length,
      wellSpentMinutes: Object.entries(minutesByCategory).filter(([k]) => roleOf(config, k) === "well-spent").reduce((s, [, m]) => s + m, 0),
      weeklyTargets,
    },
    trend,
  };
}

// ---- writes ---------------------------------------------------------------------------------

function reviewPath(id: string): string {
  return inVault(root, config.folders.sprints, `${id} Review.md`);
}

function writeReview() {
  const id = resolveSprint();
  const raw = parseJson(opt.json);
  if (!isObj(raw)) throw new StrideError("bad_review", "The review must be a JSON object.", "");
  const text = (k: string, required = true): string => {
    const v = raw[k];
    if (typeof v === "string" && v.trim() !== "") return v.trim();
    if (required) throw new StrideError("bad_review", `The review needs "${k}" (markdown text).`, "");
    return "";
  };
  const outcomes = raw.outcomes;
  if (!Array.isArray(outcomes) || outcomes.length < 1 || outcomes.length > 3 || outcomes.some((o) => typeof o !== "string" || o.trim() === "")) {
    throw new StrideError("bad_review", "outcomes must be one to three ranked Weekly Outcomes (strings).", "");
  }
  const nextFloor = raw.nextFloor;
  if (nextFloor !== undefined && (typeof nextFloor !== "string" || !(nextFloor === "journal" || /^\[\[[^\]]+\]\]$/.test(nextFloor)))) {
    throw new StrideError("bad_review", 'nextFloor must be "journal" or a task wikilink like "[[Read a chapter]]".', "");
  }
  const start = sprintStart(config, id)!;
  const fm: Record<string, unknown> = { sprint: id, start, end: sprintEndOf(root, config, id), reviewed: today, tags: ["sprint-review"] };
  if (nextFloor !== undefined) fm.nextFloor = nextFloor;
  const body = [
    `Plan: [[${id} Plan]]`,
    "",
    "## Evidence",
    "",
    text("evidence"),
    "",
    "## Named patterns",
    "",
    text("patterns"),
    "",
    "## Review",
    "",
    text("review"),
    "",
    "## Changes proposed",
    "",
    text("changes", false) || "None.",
    "",
    "## Weekly Outcomes",
    "",
    ...outcomes.map((o, i) => `${i + 1}. ${String(o).replace(/[\r\n]+/g, " ").trim()}`),
    "",
  ].join("\n");
  const note = setFields(parseNote(""), fm);
  const out = serializeNote({ ...note, body: "\n" + body });
  const path = reviewPath(id);
  const replaced = existsSync(path);
  if (!preview) writeTextAtomic(path, out);
  return { ok: true, preview, path: `${config.folders.sprints}/${id} Review.md`, replaced, text: out };
}

/** Confirmed config changes: goals, tier labels, categories. Shows before and after. */
function configChange() {
  const patch = parseJson(opt.json);
  if (!isObj(patch)) throw new StrideError("bad_config_change", "The change must be a JSON object, e.g. {\"goals\": {\"dailyProductiveHours\": 3}}.", "");
  const allowed = new Set(["goals", "tiers", "categories"]);
  const extra = Object.keys(patch).filter((k) => !allowed.has(k));
  if (extra.length) throw new StrideError("bad_config_change", `The weekly review changes only goals, tiers and categories, not ${extra.join(", ")}.`, "");
  const before = loadConfig(root).config;
  const pick = (c: Config) => Object.fromEntries(Object.keys(patch).map((k) => [k, (c as unknown as Record<string, unknown>)[k]]));
  if (preview) {
    const after = checkConfigPatch(root, patch); // same checks as the write, nothing written
    return { ok: true, preview, before: pick(before), after: pick(after) };
  }
  writeConfig(root, patch);
  return { ok: true, preview, before: pick(before), after: pick(loadConfig(root).config) };
}

function epic() {
  const name = need(opt.name, "--name").replace(/[\\/:*?"<>|#^[\]]/g, "").trim();
  const tier = need(opt.tier, "--tier");
  if (!isTierKey(tier)) throw new StrideError("bad_epic", "--tier must be p0, p1, p2 or p3.", "");
  const mode = opt.mode ?? "steady-state";
  if (mode !== "advance" && mode !== "steady-state") throw new StrideError("bad_epic", "--mode must be advance or steady-state.", "");
  const raw = parseJson(opt.json);
  if (!isObj(raw) || typeof raw.rationale !== "string" || raw.rationale.trim() === "") throw new StrideError("bad_epic", 'The epic needs {"rationale": "why it sits at this tier, in the user\'s words"}.', "");
  const gates = raw.gates === undefined ? [] : raw.gates;
  if (!Array.isArray(gates) || gates.some((g) => typeof g !== "string")) throw new StrideError("bad_epic", "gates must be a list of strings.", "");
  if (mode === "steady-state" && gates.length) throw new StrideError("bad_epic", "Only an advance epic has gates.", "");
  const path = inVault(root, config.folders.projects, `${name}.md`);
  if (existsSync(path)) throw new StrideError("epic_exists", `An epic called "${name}" already exists.`, "Pick another name, or edit the existing note.");
  const body = ["", "## Tier rationale", "", raw.rationale.trim(), ""];
  if (mode === "advance") body.push("## Gates", "", ...gates.map((g) => `- [ ] ${g.trim()}`), "");
  const note = setFields(parseNote(""), { title: name, tags: ["epic"], tier, progress_mode: mode });
  const out = serializeNote({ ...note, body: body.join("\n") });
  if (!preview) writeTextAtomic(path, out);
  return { ok: true, preview, path: `${config.folders.projects}/${name}.md`, tierLabel: config.tiers[tier as TierKey], text: out };
}

/** Make an epic the first link in each task's `projects:` (so its tier counts), keeping the others. */
function link() {
  const name = need(opt.name, "--name");
  const epics = listEpics(root, config);
  if (!epics.has(name)) throw new StrideError("epic_not_found", `There's no epic called "${name}".`, "Create it first with the epic command.");
  const raw = parseJson(opt.json);
  if (!Array.isArray(raw) || raw.length === 0 || raw.some((q) => typeof q !== "string")) throw new StrideError("bad_link", "Pass a list of task names.", "");
  const tasks = listTasks(root, config);
  const changes = (raw as string[]).map((q) => {
    const task = findTask(tasks, q, { includeDone: true });
    const current = Array.isArray(task.data.projects) ? (task.data.projects as unknown[]).map(String) : task.data.projects ? [String(task.data.projects)] : [];
    const rest = current.filter((p) => wikilinkTarget(p) !== name);
    return { task, before: current, after: [`[[${name}]]`, ...rest] };
  });
  if (!preview) for (const c of changes) updateNoteFields(c.task.path, { projects: c.after });
  return { ok: true, preview, epic: name, tier: epics.get(name)!.tier, changes: changes.map((c) => ({ task: c.task.title, before: c.before, after: c.after })) };
}

await runMain(async () => {
  setup();
  switch (command) {
    case "factsheet":
      return factsheet();
    case "write-review":
      return writeReview();
    case "config":
      return configChange();
    case "epic":
      return epic();
    case "link":
      return link();
    default:
      throw new StrideError("bad_command", command ? `Unknown command "${command}".` : "No command given.", "Commands: factsheet, write-review, config, epic, link.");
  }
});

