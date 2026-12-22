// sprint's engine: the Plan note, rollover, the board, the Floor pool and the burndown.
// Every write command takes --preview, which returns exactly what would be written.
//
//   node .agents/skills/sprint/scripts/sprint.ts <command> [options]
//
//   status                         the current and next sprint, open tickets, the last Review's outcomes and Floor
//   plan      --json - [--start YYYY-MM-DD] [--starter]
//             {"outcomes": [...], "floor": "journal" | "[[Task]]", "floorText": "…", "tasks": ["…"]}
//   rollover  --from <id> --to <id> --json -    {"carry": ["…"], "backlog": ["…"]}
//   assign    --sprint <id> --json -   ["task", …]  puts existing tickets in a sprint
//   add-task  --json -   {"title", "priority"?, "epic"?, "due"?, "estimate"?, "sprint"?, "floorEligible"?}
//   floor-pool                     candidates for the Floor
//   burndown  [--sprint <id>]      writes <id> Burndown.svg and the Plan's ## Burndown numbers
//
// Common options: --date YYYY-MM-DD (default today), --preview, --vault <path>.
// Pass the user's words on stdin with a quoted heredoc (`--json -`).

import { parseArgs } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { loadConfig, WEEKDAYS, type Config } from "../../../scripts/lib/config.ts";
import { runMain, StrideError } from "../../../scripts/lib/errors.ts";
import { parseNote, readNote, serializeNote, setFields, updateNoteFields } from "../../../scripts/lib/frontmatter.ts";
import { sectionLines, setSection } from "../../../scripts/lib/journal.ts";
import { currentSprint, listSprints, planPath, sprintEnd, sprintEndOf, sprintId, sprintStart, sprintStartFor } from "../../../scripts/lib/sprint.ts";
import { findTask, isDone, listEpics, listTasks, newTaskNote, taskTier, timeEntriesOf, MAX_ENTRY_MINUTES, wikilinkTarget, type Task } from "../../../scripts/lib/tasks.ts";
import { addDays, daysBetween, localDate, parseLocalDate, parseTimestamp, weekdayOf } from "../../../scripts/lib/time.ts";
import { inVault, readText, vaultRoot, writeTextAtomic } from "../../../scripts/lib/vault.ts";

const OPTIONS = {
  json: { type: "string" },
  start: { type: "string" },
  starter: { type: "boolean" },
  from: { type: "string" },
  to: { type: "string" },
  sprint: { type: "string" },
  date: { type: "string" },
  preview: { type: "boolean" },
  vault: { type: "string" },
} as const;

type Opts = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>["values"];

let opt: Opts;
let command: string | undefined;
let root: string;
let config: Config;
let today: string;
let preview: boolean;

function setup(): void {
  let parsed;
  try {
    parsed = parseArgs({ options: OPTIONS, allowPositionals: true });
  } catch (err) {
    throw new StrideError("bad_option", (err as Error).message, "See the usage at the top of sprint.ts.");
  }
  opt = parsed.values;
  command = parsed.positionals[0];
  root = vaultRoot(opt.vault);
  ({ config } = loadConfig(root));
  today = opt.date ?? localDate();
  parseLocalDate(today);
  preview = opt.preview === true;
}

const need = (v: string | undefined, flag: string): string => {
  if (v === undefined || v.trim() === "") throw new StrideError("missing_option", `${command} needs ${flag}.`, "");
  return v.trim();
};

let stdinCache: string | null = null;
function parseJson(v: string | undefined): Record<string, unknown> {
  let text = need(v, "--json");
  if (text === "-") text = (stdinCache ??= readFileSync(0, "utf8")).trim();
  let out: unknown;
  try {
    out = JSON.parse(text);
  } catch {
    throw new StrideError("bad_json", "--json isn't valid JSON.", "Pass it on stdin with a quoted heredoc: --json - <<'EOF' … EOF.");
  }
  if (typeof out !== "object" || out === null || Array.isArray(out)) throw new StrideError("bad_json", "--json must be a JSON object.", "");
  return out as Record<string, unknown>;
}

const strings = (v: unknown, what: string, max = Infinity): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some((s) => typeof s !== "string" || s.trim() === "")) throw new StrideError("bad_json", `${what} must be a list of non-empty strings.`, "");
  if (v.length > max) throw new StrideError("bad_json", `${what} can have at most ${max} entries.`, "");
  return (v as string[]).map((s) => s.replace(/[\r\n]+/g, " ").trim());
};

const BOARD = "Sprint board.base";
const boardPath = () => inVault(root, config.folders.sprints, BOARD);
const burndownName = (id: string) => `${id} Burndown.svg`;

function validId(id: string, flag: string): string {
  if (sprintStart(config, id) === null) throw new StrideError("bad_sprint", `${flag} "${id}" isn't a sprint id (${config.sprint.prefix}-yyyymmdd).`, "");
  return id;
}

/**
 * The next sprint's start: the day after the current one ends. After a skipped week (that day
 * is already a full sprint ago), the sprint containing today instead, so nothing starts in the past.
 */
function nextStart(): string {
  const cur = currentSprint(root, config, today);
  if (!cur) return sprintStartFor(root, config, today);
  const after = addDays(sprintEndOf(root, config, cur), 1);
  return addDays(after, 7 * config.sprint.lengthWeeks) <= today ? sprintStartFor(root, config, today) : after;
}

/** A starter sprint runs from Day 1 to the day before the next start day, at least three days. */
function starterEnd(start: string): string {
  const want = WEEKDAYS.indexOf(config.sprint.startDay as (typeof WEEKDAYS)[number]);
  let days = (want - weekdayOf(start) + 7) % 7 || 7;
  if (days < 3) days += 7;
  return addDays(start, days - 1);
}

const brief = (t: Task) => ({ title: t.title, name: t.name, status: t.status, priority: t.priority, rollovers: typeof t.data.rollovers === "number" ? t.data.rollovers : 0 });

// ---- status ---------------------------------------------------------------------------------

function lastReview(before: string) {
  for (const id of listSprints(root, config).filter((s) => s <= before).reverse()) {
    const path = inVault(root, config.folders.sprints, `${id} Review.md`);
    const text = readText(path);
    if (text === null) continue;
    const fm = parseNote(text, `${id} Review.md`).data;
    return {
      sprint: id,
      outcomes: sectionLines(text, "Weekly Outcomes").map((l) => /^\d+\.\s+(.*\S)/.exec(l)?.[1]).filter((s): s is string => s !== undefined),
      nextFloor: typeof fm.nextFloor === "string" ? fm.nextFloor : null,
    };
  }
  return null;
}

function status() {
  const cur = currentSprint(root, config, today);
  const tasks = listTasks(root, config);
  const curStart = cur ? sprintStart(config, cur)! : null;
  const curEnd = cur ? sprintEndOf(root, config, cur) : null;
  const ns = nextStart();
  const next = sprintId(config, ns);
  const planNote = cur ? readNote(planPath(root, config, cur)) : null;
  return {
    ok: true,
    date: today,
    settings: config.sprint,
    current: cur
      ? {
          id: cur,
          start: curStart,
          end: curEnd,
          daysLeft: Math.max(0, daysBetween(today, curEnd!) + 1),
          ended: today > curEnd!,
          floor: typeof planNote?.data.floor === "string" ? planNote.data.floor : "journal",
          open: tasks.filter((t) => t.sprint === cur && !isDone(t)).map(brief),
          doneCount: tasks.filter((t) => t.sprint === cur && isDone(t)).length,
          reviewWritten: existsSync(inVault(root, config.folders.sprints, `${cur} Review.md`)),
        }
      : null,
    next: { id: next, start: ns, end: sprintEnd(config, ns), planExists: existsSync(planPath(root, config, next)) },
    starterStartToday: { id: sprintId(config, today), start: today, end: starterEnd(today) },
    lastReview: lastReview(cur ?? next),
    backlog: tasks.filter((t) => !isDone(t) && t.sprint === null).map(brief),
    boardExists: existsSync(boardPath()),
  };
}

// ---- plan -----------------------------------------------------------------------------------

function boardText(): string {
  // One board for every sprint: embedded in a Plan note, `this` is that note, so it shows that sprint's tickets.
  return [
    "# Written by Stride's sprint skill. Embedded in a sprint Plan note, it shows that sprint's tickets.",
    "filters:",
    "  and:",
    '    - file.hasTag("task")',
    "    - sprint == this.sprint",
    "formulas:",
    '  priorityWeight: if(priority == "high", 3, if(priority == "normal", 2, if(priority == "low", 1, 0)))',
    "views:",
    "  - type: tasknotesKanban",
    "    name: Board",
    "    groupBy:",
    "      property: status",
    "      direction: ASC",
    "    order:",
    "      - file.name",
    "      - status",
    "      - priority",
    "      - projects",
    "      - due",
    "    sort:",
    "      - property: formula.priorityWeight",
    "        direction: DESC",
    "  - type: table",
    "    name: List",
    "    order:",
    "      - file.name",
    "      - status",
    "      - priority",
    "      - projects",
    "      - rollovers",
    "      - due",
    "    sort:",
    "      - property: status",
    "        direction: ASC",
    "      - property: formula.priorityWeight",
    "        direction: DESC",
    "",
  ].join("\n");
}

function plan() {
  const input = parseJson(opt.json);
  const outcomes = strings(input.outcomes, "outcomes", 3);
  if (outcomes.length === 0) throw new StrideError("bad_plan", "A sprint needs one to three ranked Weekly Outcomes.", "");
  const floor = input.floor === undefined ? "journal" : input.floor;
  if (typeof floor !== "string" || !(floor === "journal" || /^\[\[[^\]]+\]\]$/.test(floor))) throw new StrideError("bad_plan", 'floor must be "journal" or a task wikilink like "[[Read a chapter]]".', "");
  const tasks = listTasks(root, config);
  if (floor !== "journal") findTask(tasks, wikilinkTarget(floor)!, { includeDone: true }); // must exist
  const floorText = typeof input.floorText === "string" && input.floorText.trim() !== "" ? input.floorText.trim() : floor === "journal" ? "Open and close the day's journal." : `${floor}, every day.`;
  const starter = opt.starter === true;
  const start = opt.start ?? (starter ? today : nextStart());
  parseLocalDate(start);
  const end = starter ? starterEnd(start) : sprintEnd(config, start);
  const id = sprintId(config, start);
  const path = planPath(root, config, id);
  if (existsSync(path)) throw new StrideError("plan_exists", `${id} already has a Plan note.`, "Edit it in Obsidian, or plan a different start date.");
  const overlapping = listSprints(root, config).find((s) => {
    const st = sprintStart(config, s)!;
    return st <= end && sprintEndOf(root, config, s) >= start;
  });
  if (overlapping) throw new StrideError("sprint_overlap", `${id} would overlap ${overlapping}.`, `Start on or after the day after ${overlapping} ends.`);

  const names = strings(input.tasks, "tasks", starter ? 3 : Infinity);
  const picked = names.map((q) => findTask(tasks, q));
  const busy = picked.filter((t) => t.sprint !== null && t.sprint !== id);

  const fm: Record<string, unknown> = { sprint: id, start, end, floor, tags: ["sprint-plan"] };
  if (starter) fm.starter = true;
  const body = [
    "",
    "## Weekly Outcomes",
    "",
    ...outcomes.map((o, i) => `${i + 1}. ${o}`),
    "",
    "## Floor",
    "",
    floorText,
    "",
    "## Board",
    "",
    `![[${BOARD}]]`,
    "",
    "## Burndown",
    "",
    `![[${burndownName(id)}]]`,
    "",
  ].join("\n");
  const text = serializeNote({ ...setFields(parseNote(""), fm), body });
  const writesBoard = !existsSync(boardPath());
  if (!preview) {
    writeTextAtomic(path, text);
    if (writesBoard) writeTextAtomic(boardPath(), boardText());
    for (const t of picked) if (t.sprint !== id) updateNoteFields(t.path, { sprint: id });
  }
  return {
    ok: true,
    preview,
    sprint: id,
    start,
    end,
    starter,
    path: `${config.folders.sprints}/${id} Plan.md`,
    text,
    writesBoard,
    tasks: picked.map((t) => t.title),
    ...(busy.length ? { warning: `These tickets move from another sprint: ${busy.map((t) => `${t.title} (${t.sprint})`).join(", ")}. Prefer rollover for unfinished work.` } : {}),
  };
}

// ---- rollover -------------------------------------------------------------------------------

function rollover() {
  const from = validId(need(opt.from, "--from"), "--from");
  const to = validId(need(opt.to, "--to"), "--to");
  if (to <= from) throw new StrideError("bad_rollover", "--to must be a later sprint than --from.", "");
  const input = parseJson(opt.json);
  const tasks = listTasks(root, config);
  const open = tasks.filter((t) => t.sprint === from && !isDone(t));
  const pick = (list: string[]) => list.map((q) => findTask(open, q));
  const carry = pick(strings(input.carry, "carry"));
  const backlog = pick(strings(input.backlog, "backlog"));
  const both = carry.filter((t) => backlog.includes(t));
  if (both.length) throw new StrideError("bad_rollover", `Listed in both carry and backlog: ${both.map((t) => t.title).join(", ")}.`, "");
  const unassigned = open.filter((t) => !carry.includes(t) && !backlog.includes(t));
  if (unassigned.length) {
    throw new StrideError("rollover_incomplete", `${unassigned.length} open ticket(s) in ${from} need a decision: carry or backlog.`, "Ask the user about each one.", { unassigned: unassigned.map(brief) });
  }
  const changes = [
    ...carry.map((t) => ({ task: t, fields: { sprint: to, rollovers: (typeof t.data.rollovers === "number" ? t.data.rollovers : 0) + 1 } as Record<string, unknown> })),
    ...backlog.map((t) => ({ task: t, fields: { sprint: undefined } as Record<string, unknown> })),
  ];
  if (!preview) for (const c of changes) updateNoteFields(c.task.path, c.fields);
  return {
    ok: true,
    preview,
    from,
    to,
    carried: carry.map((t) => ({ title: t.title, rollovers: (typeof t.data.rollovers === "number" ? t.data.rollovers : 0) + 1 })),
    toBacklog: backlog.map((t) => t.title),
    ...(existsSync(planPath(root, config, to)) ? {} : { note: `${to} has no Plan note yet: plan it next.` }),
  };
}

// ---- assign ---------------------------------------------------------------------------------

function assign() {
  const id = validId(need(opt.sprint, "--sprint"), "--sprint");
  if (!existsSync(planPath(root, config, id))) throw new StrideError("no_plan", `${id} has no Plan note.`, "Plan the sprint first.");
  const raw = (stdinCache ??= opt.json === "-" ? readFileSync(0, "utf8") : need(opt.json, "--json")).trim();
  let names: unknown;
  try {
    names = JSON.parse(raw);
  } catch {
    throw new StrideError("bad_json", "--json isn't valid JSON.", "Pass a list of ticket names on stdin.");
  }
  const list = strings(names, "the ticket list");
  if (list.length === 0) throw new StrideError("bad_json", "Name at least one ticket.", "");
  const tasks = listTasks(root, config);
  const picked = list.map((q) => findTask(tasks, q));
  const moving = picked.filter((t) => t.sprint !== null && t.sprint !== id);
  if (!preview) for (const t of picked) if (t.sprint !== id) updateNoteFields(t.path, { sprint: id });
  return {
    ok: true,
    preview,
    sprint: id,
    assigned: picked.map((t) => ({ title: t.title, from: t.sprint })),
    ...(moving.length ? { warning: `Moved from another sprint: ${moving.map((t) => `${t.title} (${t.sprint})`).join(", ")}. Unfinished work from a closed sprint should go through rollover.` } : {}),
  };
}

// ---- add-task -------------------------------------------------------------------------------

function addTask() {
  const input = parseJson(opt.json);
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title === "") throw new StrideError("bad_task", "A ticket needs a title.", "");
  const priority = input.priority ?? "normal";
  if (!["low", "normal", "high"].includes(String(priority))) throw new StrideError("bad_task", "priority must be low, normal or high.", "");
  const epics = listEpics(root, config);
  const epic = typeof input.epic === "string" && input.epic.trim() !== "" ? wikilinkTarget(input.epic)! : null;
  if (epic && !epics.has(epic)) throw new StrideError("epic_not_found", `There's no epic called "${epic}".`, "Leave the epic out, or create it at the Weekly Review.");
  const due = typeof input.due === "string" && input.due !== "" ? (parseLocalDate(input.due), input.due) : null;
  const estimate = input.estimate === undefined ? null : Number(input.estimate);
  if (estimate !== null && (!Number.isInteger(estimate) || estimate <= 0)) throw new StrideError("bad_task", "estimate is whole minutes.", "");
  const sprint = input.sprint === undefined ? null : validId(String(input.sprint), "sprint");
  const { filename, text } = newTaskNote({ title, priority: priority as "low" | "normal" | "high", sprint, projects: epic ? [epic] : [], due, timeEstimate: estimate, tags: input.floorEligible === true ? ["floor-eligible"] : [] });
  const path = inVault(root, config.folders.tasks, `${filename}.md`);
  if (existsSync(path)) throw new StrideError("task_exists", `A ticket called "${filename}" already exists.`, "Use it, or pick another title.");
  if (!preview) writeTextAtomic(path, text);
  return { ok: true, preview, path: `${config.folders.tasks}/${filename}.md`, tier: epic ? epics.get(epic)!.tier : "p3", text };
}

// ---- floor pool -----------------------------------------------------------------------------

function floorPool() {
  const tasks = listTasks(root, config);
  const doneOn = (t: Task) => (typeof t.data.completedDate === "string" ? t.data.completedDate : "");
  return {
    ok: true,
    // The Floor must be doable on the worst day: small, familiar, always within reach.
    eligible: tasks.filter((t) => t.tags.includes("floor-eligible")).map((t) => ({ title: t.title, name: t.name, status: t.status })),
    recentlyDone: tasks
      .filter((t) => isDone(t))
      .sort((a, b) => doneOn(b).localeCompare(doneOn(a)))
      .slice(0, 10)
      .map((t) => ({ title: t.title, name: t.name, completedDate: doneOn(t) || null })),
    journal: "Open and close the day's journal (the default Floor).",
  };
}

// ---- burndown -------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function doneDay(t: Task): string | null {
  if (!isDone(t)) return null;
  if (typeof t.data.completedDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(t.data.completedDate)) return t.data.completedDate.slice(0, 10);
  const mod = parseTimestamp(t.data.dateModified);
  return mod ? localDate(mod) : null;
}

export function burndownSvg(id: string, days: string[], total: number, remaining: (number | null)[]): string {
  const W = 640, H = 300, L = 48, R = 16, T = 32, B = 40;
  const pw = W - L - R, ph = H - T - B;
  const max = Math.max(total, 1);
  const x = (i: number) => L + (days.length === 1 ? pw / 2 : (i * pw) / (days.length - 1));
  const y = (v: number) => T + ph - (v / max) * ph;
  const ideal = `M ${x(0).toFixed(1)} ${y(total).toFixed(1)} L ${x(days.length - 1).toFixed(1)} ${y(0).toFixed(1)}`;
  const pts = remaining.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter((p): p is string => p !== null);
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, sans-serif" font-size="12">`,
    `<title>${esc(id)} burndown</title>`,
    `<rect width="${W}" height="${H}" fill="none"/>`,
    `<text x="${L}" y="20" font-size="14" font-weight="600" fill="#888">${esc(id)}: tickets remaining</text>`,
    ...ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#8884" stroke-width="1"/><text x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" fill="#888">${v}</text>`),
    ...days.map((d, i) => `<text x="${x(i).toFixed(1)}" y="${H - B + 18}" text-anchor="middle" fill="#888">${d.slice(5)}</text>`),
    `<path d="${ideal}" stroke="#888" stroke-width="1.5" stroke-dasharray="5 4" fill="none"/>`,
    pts.length > 1 ? `<polyline points="${pts.join(" ")}" stroke="#3b82f6" stroke-width="2.5" fill="none"/>` : "",
    ...pts.map((p) => `<circle cx="${p.split(",")[0]}" cy="${p.split(",")[1]}" r="3" fill="#3b82f6"/>`),
    `<text x="${W - R}" y="20" text-anchor="end" fill="#888">dashed: ideal · blue: actual</text>`,
    "</svg>",
    "",
  ].filter((l) => l !== "").join("\n");
}

function burndown() {
  const id = opt.sprint ? validId(opt.sprint, "--sprint") : currentSprint(root, config, today);
  if (!id) throw new StrideError("no_sprint", "There's no sprint to chart yet.", "Plan a sprint first.");
  const path = planPath(root, config, id);
  const text = readText(path);
  if (text === null) throw new StrideError("no_plan", `${id} has no Plan note.`, "Plan the sprint first.");
  const start = sprintStart(config, id)!;
  const end = sprintEndOf(root, config, id);
  const days: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  const tasks = listTasks(root, config).filter((t) => t.sprint === id);
  const total = tasks.length;
  const remaining = days.map((d) => (d > today ? null : total - tasks.filter((t) => { const dd = doneDay(t); return dd !== null && dd <= d; }).length));
  const asOf = today < end ? today : end;
  const doneCount = tasks.filter(isDone).length;
  const elapsed = Math.min(days.length, Math.max(0, daysBetween(start, asOf) + 1));
  const ideal = days.length > 1 ? Math.round(total - (total * (elapsed - 1)) / (days.length - 1)) : 0;
  const epics = listEpics(root, config);
  let tracked = 0;
  let tier1 = 0;
  for (const t of tasks) {
    for (const e of timeEntriesOf(t)) {
      if (e.end === null || e.minutes <= 0 || e.minutes > MAX_ENTRY_MINUTES) continue;
      const d = localDate(e.start);
      if (d < start || d > asOf) continue;
      tracked += e.minutes;
      if (taskTier(t, epics) === "p0") tier1 += e.minutes;
    }
  }
  const h = (m: number) => `${(Math.round(m / 6) / 10).toFixed(1)}h`;
  const numbers = [`![[${burndownName(id)}]]`, "", `As of ${asOf}: ${doneCount} of ${total} tickets done, ${total - doneCount} remaining (on the ideal line: ${ideal} remaining). Tracked on sprint tickets: ${h(tracked)}, of which ${config.tiers.p0}: ${h(tier1)}.`];
  const svg = burndownSvg(id, days, total, remaining);
  if (!preview) {
    writeTextAtomic(inVault(root, config.folders.sprints, burndownName(id)), svg);
    writeTextAtomic(path, setSection(text, "Burndown", numbers));
  }
  return { ok: true, preview, sprint: id, asOf, total, done: doneCount, remaining: total - doneCount, idealRemaining: ideal, trackedMinutes: Math.round(tracked), tier1Minutes: Math.round(tier1), series: days.map((d, i) => ({ day: d, remaining: remaining[i] })), svg: `${config.folders.sprints}/${burndownName(id)}` };
}

await runMain(async () => {
  setup();
  switch (command) {
    case "status":
      return status();
    case "plan":
      return plan();
    case "rollover":
      return rollover();
    case "assign":
      return assign();
    case "add-task":
      return addTask();
    case "floor-pool":
      return floorPool();
    case "burndown":
      return burndown();
    default:
      throw new StrideError("bad_command", command ? `Unknown command "${command}".` : "No command given.", "Commands: status, plan, rollover, assign, add-task, floor-pool, burndown.");
  }
});
