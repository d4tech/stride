// Sprint ids and Plan notes: see docs/contracts/sprint-plan.md.

import { readdirSync, existsSync } from "node:fs";
import { WEEKDAYS, type Config } from "./config.ts";
import { addDays, localDate, parseLocalDate, weekdayOf } from "./time.ts";
import { readNote } from "./frontmatter.ts";
import { inVault } from "./vault.ts";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `<prefix>-yyyymmdd` for a sprint starting on `start` (YYYY-MM-DD). */
export function sprintId(config: Config, start: string): string {
  parseLocalDate(start);
  return `${config.sprint.prefix}-${start.replaceAll("-", "")}`;
}

/** The start date (YYYY-MM-DD) in a sprint id, or null if it isn't one for this prefix. */
export function sprintStart(config: Config, id: string): string | null {
  const m = new RegExp(`^${escapeRe(config.sprint.prefix)}-(\\d{4})(\\d{2})(\\d{2})$`).exec(id);
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  try {
    parseLocalDate(day);
    return day;
  } catch {
    return null;
  }
}

/** The last day of a sprint that starts on `start`. */
export function sprintEnd(config: Config, start: string): string {
  return addDays(start, 7 * config.sprint.lengthWeeks - 1);
}

/**
 * The last day of sprint `id`: the Plan note's `end` when it has a valid one (a starter
 * sprint is shorter than usual), otherwise the configured length from its start.
 */
export function sprintEndOf(root: string, config: Config, id: string): string {
  const start = sprintStart(config, id);
  if (start === null) throw new Error(`not a sprint id: ${id}`);
  const end = readNote(planPath(root, config, id))?.data.end;
  if (typeof end === "string" && /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start) {
    try {
      parseLocalDate(end);
      return end;
    } catch {
      // fall through to the configured length
    }
  }
  return sprintEnd(config, start);
}

export function planPath(root: string, config: Config, id: string): string {
  return inVault(root, config.folders.sprints, `${id} Plan.md`);
}

/** Sprint ids that have a Plan note, oldest first. */
export function listSprints(root: string, config: Config): string[] {
  const dir = inVault(root, config.folders.sprints);
  if (!existsSync(dir)) return [];
  const re = new RegExp(`^(${escapeRe(config.sprint.prefix)}-\\d{8}) Plan\\.md$`);
  return readdirSync(dir)
    .map((f) => re.exec(f)?.[1])
    .filter((id): id is string => id !== undefined && sprintStart(config, id) !== null)
    .sort();
}

/** The current sprint: the Plan note with the highest id whose date is on or before `today`. */
export function currentSprint(root: string, config: Config, today: string = localDate()): string | null {
  const ids = listSprints(root, config).filter((id) => (sprintStart(config, id) as string) <= today);
  return ids.length > 0 ? ids[ids.length - 1] : null;
}

/**
 * The start of the sprint that would contain `day` if sprints ran back to back from the
 * current one; with no sprint yet, the latest `sprint.startDay` on or before `day`.
 */
export function sprintStartFor(root: string, config: Config, day: string = localDate()): string {
  const current = currentSprint(root, config, day);
  const len = 7 * config.sprint.lengthWeeks;
  if (current) {
    const start = sprintStart(config, current) as string;
    let next = addDays(sprintEndOf(root, config, current), 1);
    if (next > day) return start;
    while (addDays(next, len) <= day) next = addDays(next, len);
    return next;
  }
  const want = WEEKDAYS.indexOf(config.sprint.startDay as (typeof WEEKDAYS)[number]);
  const back = (weekdayOf(day) - want + 7) % 7;
  return addDays(day, -back);
}
