// Daily journal notes (`<folders.journal>/YYYY-MM-DD.md`) and the day's time totals.

import type { Config, TierKey } from "./config.ts";
import { logCategory, roleOf, TIER_KEYS } from "./config.ts";
import { parseNote } from "./frontmatter.ts";
import { listEpics, listTasks, productiveMinutes } from "./tasks.ts";
import { parseLocalDate } from "./time.ts";
import { appendLogEntry, parseTimeLog, type LogEntry, type NewLogEntry } from "./timelog.ts";
import { inVault, readText, writeTextAtomic } from "./vault.ts";

const TEMPLATE = "Templates/Journal.md";
const FALLBACK = "---\ndate: {{date:YYYY-MM-DD}}\n---\n\n## Plan\n\n## Time log\n\n## Closing Review\n\n## Notes\n";

export function journalPath(root: string, config: Config, day: string): string {
  parseLocalDate(day); // validates
  return inVault(root, config.folders.journal, `${day}.md`);
}

/** Today's note text, or a new one from `Templates/Journal.md` (not written until you write it). */
export function journalTextOrNew(root: string, config: Config, day: string): { text: string; exists: boolean } {
  const existing = readText(journalPath(root, config, day));
  if (existing !== null) return { text: existing, exists: true };
  const template = readText(inVault(root, TEMPLATE)) ?? FALLBACK;
  return { text: template.replace(/\{\{date(?::YYYY-MM-DD)?\}\}/g, day), exists: false };
}

/** Append a confirmed Log Entry to a day's Time log, creating the note if needed. */
export function appendToJournal(root: string, config: Config, day: string, entry: NewLogEntry): string {
  const { text } = journalTextOrNew(root, config, day);
  const next = appendLogEntry(text, entry);
  writeTextAtomic(journalPath(root, config, day), next);
  return next;
}

export interface DayTotals {
  day: string;
  /** Minutes per category key, only keys with time. `other` collects unknown and productive Log Entry keys. */
  minutesByCategory: Record<string, number>;
  totals: { productive: number; wellSpent: number; neutral: number };
  /** Today's hard stop, if set. */
  cutoff: string | null;
  cutoffLabel: string | null;
  entries: LogEntry[];
}

/**
 * The day's time, counted exactly as docs/contracts/time-log.md says:
 * productive minutes from task timers by epic tier, everything else from the Time log.
 */
export function dayTotals(root: string, config: Config, day: string): DayTotals {
  const text = readText(journalPath(root, config, day));
  const minutes: Record<string, number> = {};
  const add = (key: string, n: number) => {
    if (n > 0) minutes[key] = (minutes[key] ?? 0) + n;
  };

  const productive = productiveMinutes(listTasks(root, config), listEpics(root, config), day);
  for (const k of TIER_KEYS) add(k, productive[k as TierKey]);

  let entries: LogEntry[] = [];
  let cutoff: string | null = null;
  let cutoffLabel: string | null = null;
  if (text !== null) {
    entries = parseTimeLog(text);
    for (const e of entries) add(logCategory(config, e.category).key, e.minutes);
    const fm = parseNote(text, `the ${day} journal`).data;
    if (typeof fm.cutoff === "string" && fm.cutoff !== "") cutoff = fm.cutoff;
    if (typeof fm.cutoffLabel === "string" && fm.cutoffLabel !== "") cutoffLabel = fm.cutoffLabel;
  }

  const totals = { productive: 0, wellSpent: 0, neutral: 0 };
  for (const [key, n] of Object.entries(minutes)) {
    const role = roleOf(config, key);
    if (role === "productive") totals.productive += n;
    else if (role === "well-spent") totals.wellSpent += n;
    else totals.neutral += n;
  }
  return { day, minutesByCategory: minutes, totals, cutoff, cutoffLabel, entries };
}

// ---- Sections of the journal: see docs/contracts/journal.md -----------------------------

export const SECTION_ORDER = ["Plan", "Time log", "Closing Review", "Notes"] as const;
const HEADING = /^#{1,6}[ \t]/;

function bounds(lines: string[], name: string): [number, number] | null {
  const h = lines.findIndex((l) => l.trimEnd() === `## ${name}`);
  if (h === -1) return null;
  let end = h + 1;
  while (end < lines.length && !HEADING.test(lines[end])) end++;
  return [h, end];
}

/** The content lines of a `## <name>` section (without the heading), or [] when absent. */
export function sectionLines(text: string, name: string): string[] {
  const lines = text.split(/\r?\n/);
  const b = bounds(lines, name);
  return b ? lines.slice(b[0] + 1, b[1]) : [];
}

function eolOf(text: string): string {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

/** Insert a missing `## <name>` heading in its canonical place; returns lines and the heading index. */
function ensureSection(lines: string[], name: string): number {
  const at = bounds(lines, name);
  if (at) return at[0];
  const idx = SECTION_ORDER.indexOf(name as (typeof SECTION_ORDER)[number]);
  // Journal sections go in their canonical place; any other section goes at the end.
  const later = idx === -1 ? [] : SECTION_ORDER.slice(idx + 1);
  for (const next of later) {
    const b = bounds(lines, next);
    if (b) {
      lines.splice(b[0], 0, `## ${name}`, "");
      return b[0];
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  if (lines.length > 0) lines.push("");
  lines.push(`## ${name}`, "");
  return lines.length - 2;
}

/**
 * Replace a section's content. Comment lines (`<!-- … -->`) from the template are kept above
 * the new content; one blank line follows the heading and precedes the next heading.
 */
export function setSection(text: string, name: string, content: string[]): string {
  const eol = eolOf(text);
  const lines = text.split(/\r?\n/);
  const trailingNewline = text.endsWith("\n");
  const h = ensureSection(lines, name);
  const b = bounds(lines, name)!;
  const comments = lines.slice(h + 1, b[1]).filter((l) => /^\s*<!--.*-->\s*$/.test(l));
  const isLast = b[1] >= lines.length;
  const body = ["", ...comments, ...content, ...(isLast ? [] : [""])];
  lines.splice(h + 1, b[1] - (h + 1), ...body);
  let out = lines.join(eol);
  if (trailingNewline && !out.endsWith(eol)) out += eol;
  return out;
}

/** Add one line at the end of a section's content (creating the section if needed). */
export function appendToSection(text: string, name: string, line: string): string {
  const isComment = (l: string) => /^\s*<!--.*-->\s*$/.test(l);
  // setSection keeps the template's comment lines itself, so pass only the real content.
  const rest = sectionLines(text, name).filter((l) => !isComment(l));
  while (rest.length > 0 && rest[rest.length - 1].trim() === "") rest.pop();
  while (rest.length > 0 && rest[0].trim() === "") rest.shift();
  return setSection(text, name, [...rest, line]);
}

export interface PlanItem {
  rank: number;
  text: string;
  /** The linked task's note name, when the priority starts with a wikilink. */
  task: string | null;
}

const NUMBERED = /^(\d+)\.\s+(.*\S)\s*$/;
const LINK_AT_START = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/;

export function parsePlan(text: string): PlanItem[] {
  const out: PlanItem[] = [];
  for (const line of sectionLines(text, "Plan")) {
    const m = NUMBERED.exec(line);
    if (!m) continue;
    const link = LINK_AT_START.exec(m[2]);
    out.push({ rank: Number(m[1]), text: m[2], task: link ? link[1].split("/").pop()!.trim() : null });
  }
  return out;
}

export const OUTCOMES = ["done", "partial", "not started"] as const;
export const DISPOSITIONS = ["carry forward", "revise", "delegate", "defer", "drop", "none"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type Disposition = (typeof DISPOSITIONS)[number];

export interface ReviewItem {
  rank: number;
  priority: string;
  outcome: Outcome | null;
  reason: string;
  next: Disposition | null;
}

export interface ClosingReview {
  items: ReviewItem[];
  floor: { met: boolean; note: string } | null;
}

export function parseClosingReview(text: string): ClosingReview {
  const items: ReviewItem[] = [];
  let floor: ClosingReview["floor"] = null;
  for (const line of sectionLines(text, "Closing Review")) {
    const f = /^- Floor: (met|not met)(?: · (.*))?$/.exec(line.trimEnd());
    if (f) {
      floor = { met: f[1] === "met", note: f[2] ?? "" };
      continue;
    }
    const m = NUMBERED.exec(line);
    if (!m) continue;
    const parts = m[2].split(" · ");
    const nextPart = parts.length >= 4 ? parts[parts.length - 1] : "";
    const next = nextPart.startsWith("next: ") ? nextPart.slice(6).trim() : "";
    const outcome = parts.length >= 4 ? parts[parts.length - 3].trim() : "";
    items.push({
      rank: Number(m[1]),
      priority: parts.length >= 4 ? parts.slice(0, parts.length - 3).join(" · ") : m[2],
      outcome: (OUTCOMES as readonly string[]).includes(outcome) ? (outcome as Outcome) : null,
      reason: parts.length >= 4 ? parts[parts.length - 2].trim() : "",
      next: (DISPOSITIONS as readonly string[]).includes(next) ? (next as Disposition) : null,
    });
  }
  return { items, floor };
}

/** Whether the journal Floor is met: the Plan and the Closing Review both have a priority line. */
export function journalFloorMet(text: string): boolean {
  return parsePlan(text).length > 0 && parseClosingReview(text).items.length > 0;
}
