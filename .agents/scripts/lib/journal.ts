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
