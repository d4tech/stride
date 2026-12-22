// The journal's `## Time log` section: see docs/contracts/time-log.md.

import { StrideError } from "./errors.ts";
import { hhmmToMinutes } from "./time.ts";

/** The contract's canonical line pattern. Group 3 is the whole duration expression. */
export const LOG_LINE_RE = /^- (\d\d:\d\d) \[([\w-]+)\](?: \(([^)]+)\))? — (.*?)(?: · trigger: (.*?))?(?: · displaced: (.*?))?$/;

const SECTION_HEADING = /^## Time log[ \t]*$/;
const ANY_HEADING = /^#{1,6}[ \t]/;

export interface LogEntry {
  time: string;
  category: string;
  /** The text inside the parentheses, or null when there was none. */
  duration: string | null;
  minutes: number;
  text: string;
  trigger: string | null;
  displaced: string | null;
  /** 0-based line number in the note. */
  line: number;
}

/** Minutes for a duration expression; anything unrecognised is 0 (no time is invented). */
export function durationMinutes(expr: string | null | undefined): number {
  if (!expr) return 0;
  const s = expr.trim().replace(/^~\s*/, ""); // a leading ~ ("about") is ignored on any form
  const span = /^(\d\d:\d\d)\s*[→-]\s*(\d\d:\d\d)$/.exec(s);
  if (span) {
    const a = hhmmToMinutes(span[1]);
    const b = hhmmToMinutes(span[2]);
    if (a === null || b === null) return 0;
    return b > a ? b - a : b + 1440 - a; // end ≤ start: crossed midnight
  }
  const hours = /^(\d+(?:\.\d+)?)h$/.exec(s);
  if (hours) return Math.round(Number(hours[1]) * 60);
  const mins = /^(\d+)m$/.exec(s);
  if (mins) return Number(mins[1]);
  if (s === "half-day" || s === "halfday") return 240;
  if (s === "full-day" || s === "fullday") return 480;
  return 0;
}

/** [start, end) line range of the section's content, or null when the note has none. */
function sectionRange(lines: string[]): [number, number] | null {
  const start = lines.findIndex((l) => SECTION_HEADING.test(l));
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && !ANY_HEADING.test(lines[end])) end++;
  return [start + 1, end];
}

/** Every valid Log Entry in the note's `## Time log` section. Other lines are ignored. */
export function parseTimeLog(noteText: string): LogEntry[] {
  const lines = noteText.split(/\r?\n/);
  const range = sectionRange(lines);
  if (!range) return [];
  const out: LogEntry[] = [];
  for (let i = range[0]; i < range[1]; i++) {
    const m = LOG_LINE_RE.exec(lines[i].trimEnd());
    if (!m) continue;
    out.push({
      time: m[1],
      category: m[2],
      duration: m[3] ?? null,
      minutes: durationMinutes(m[3]),
      text: m[4],
      trigger: m[5] ?? null,
      displaced: m[6] ?? null,
      line: i,
    });
  }
  return out;
}

export interface NewLogEntry {
  time: string;
  category: string;
  duration?: string | null;
  text: string;
  trigger?: string | null;
  displaced?: string | null;
}

/** One Log Entry line. Throws if the result wouldn't read back as the same entry. */
export function formatLogEntry(e: NewLogEntry): string {
  const clean = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
  const text = clean(e.text);
  if (!/^\d\d:\d\d$/.test(e.time) || hhmmToMinutes(e.time) === null) throw new StrideError("bad_log_entry", `Not a time: ${e.time}`, "Use 24-hour HH:MM.");
  if (!/^[\w-]+$/.test(e.category)) throw new StrideError("bad_log_entry", `Not a category key: ${e.category}`, "Use a key from .agents/config.json.");
  if (text === "") throw new StrideError("bad_log_entry", "A Log Entry needs some text.", "Say briefly what happened.");
  let line = `- ${e.time} [${e.category}]`;
  if (e.duration) line += ` (${clean(e.duration)})`;
  line += ` — ${text}`;
  if (e.trigger) line += ` · trigger: ${clean(e.trigger)}`;
  if (e.displaced) line += ` · displaced: ${clean(e.displaced)}`;
  const back = LOG_LINE_RE.exec(line);
  const same =
    back !== null &&
    back[2] === e.category &&
    (back[3] ?? null) === (e.duration ? clean(e.duration) : null) &&
    back[4] === text &&
    (back[5] ?? null) === (e.trigger ? clean(e.trigger) : null) &&
    (back[6] ?? null) === (e.displaced ? clean(e.displaced) : null);
  if (!same) {
    throw new StrideError("bad_log_entry", "That entry wouldn't read back correctly (its text may contain ' · trigger:', ' · displaced:' or a ')').", "Reword the text and try again.");
  }
  return line;
}

/**
 * Add a Log Entry to a note's Time log, in time order (after any entry at the same time).
 * Creates the section (before `## Closing Review`, or at the end) if the note has none.
 */
export function appendLogEntry(noteText: string, entry: NewLogEntry): string {
  const line = formatLogEntry(entry);
  const eol = noteText.includes("\r\n") ? "\r\n" : "\n";
  const lines = noteText.split(/\r?\n/);
  let range = sectionRange(lines);

  if (!range) {
    let at = lines.findIndex((l) => /^## Closing Review[ \t]*$/.test(l));
    if (at === -1) {
      while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
      if (lines.length > 0) lines.push("");
      at = lines.length;
    }
    lines.splice(at, 0, "## Time log", "", "");
    range = [at + 1, at + 3];
  }

  const [start, end] = range;
  const newMin = hhmmToMinutes(entry.time) ?? 0;
  // Insert after the last entry whose time is ≤ the new one; otherwise before the first later entry.
  let insertAt = -1;
  let firstLater = -1;
  let lastContent = start - 1;
  for (let i = start; i < end; i++) {
    if (lines[i].trim() !== "") lastContent = i;
    const m = LOG_LINE_RE.exec(lines[i]);
    if (!m) continue;
    const t = hhmmToMinutes(m[1]) ?? 0;
    if (t <= newMin) insertAt = i + 1;
    else if (firstLater === -1) firstLater = i;
  }
  if (insertAt === -1) {
    if (firstLater !== -1) insertAt = firstLater;
    else if (lastContent >= start) insertAt = lastContent + 1;
    else insertAt = start < end && lines[start] === "" ? start + 1 : start; // empty section: keep the blank under the heading
  }
  // Keep any sub-bullets that belong to the entry we insert after.
  while (insertAt < end && /^[ \t]+\S/.test(lines[insertAt])) insertAt++;

  lines.splice(insertAt, 0, line);
  // Keep one blank line between the section and the next heading.
  const after = insertAt + 1;
  if (after < lines.length && ANY_HEADING.test(lines[after])) lines.splice(after, 0, "");
  return lines.join(eol);
}
