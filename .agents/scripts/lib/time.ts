// Local dates and timestamps. Every timestamp carries the machine's own UTC offset,
// worked out for that instant (so daylight saving is right); none is ever hardcoded.

import { StrideError } from "./errors.ts";

const pad = (n: number, width = 2) => String(Math.trunc(Math.abs(n))).padStart(width, "0");

/** The local offset for this instant, as `+HH:MM` or `-HH:MM`. */
export function localOffset(d: Date = new Date()): string {
  const minutes = -d.getTimezoneOffset();
  const sign = minutes >= 0 ? "+" : "-";
  return `${sign}${pad(Math.abs(minutes) / 60)}:${pad(Math.abs(minutes) % 60)}`;
}

/** `YYYY-MM-DDTHH:MM:SS±HH:MM` in local time: the form TaskNotes writes. */
export function localIso(d: Date = new Date()): string {
  return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${localOffset(d)}`;
}

/** `YYYY-MM-DD` for the local day of this instant. */
export function localDate(d: Date = new Date()): string {
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `HH:MM` in local time. */
export function localHHMM(d: Date = new Date()): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse `YYYY-MM-DD` as local midnight. Throws on anything else, including 2026-02-30. */
export function parseLocalDate(s: string): Date {
  const m = DATE_RE.exec(s);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (localDate(d) === s) return d;
  }
  throw new StrideError("bad_date", `Not a date: ${JSON.stringify(s)}`, "Use YYYY-MM-DD.");
}

/** Add whole days on the calendar (safe across daylight-saving changes). */
export function addDays(day: string, n: number): string {
  const d = parseLocalDate(day);
  d.setDate(d.getDate() + n);
  return localDate(d);
}

/** 0 = Sunday … 6 = Saturday, for a `YYYY-MM-DD`. */
export function weekdayOf(day: string): number {
  return parseLocalDate(day).getDay();
}

/** Whole days from `a` to `b` (negative when b is earlier). */
export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/**
 * Parse an ISO timestamp (TaskNotes `timeEntries`). TaskNotes writes UTC (`…Z`); older or
 * hand-written entries may use a space for the `T`, an offset, or six-digit fractions.
 * Returns null when it isn't a timestamp.
 */
export function parseTimestamp(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}[T ]\d\d:\d\d/.test(value)) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Minutes since midnight for `HH:MM`, or null. */
export function hhmmToMinutes(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}
