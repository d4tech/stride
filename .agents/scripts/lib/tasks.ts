// Task notes (tag `task`) and epics (tag `epic`): see AGENTS.md and docs/contracts/epic.md.

import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { isTierKey, type Config, type TierKey } from "./config.ts";
import { StrideError } from "./errors.ts";
import { appendToList, parseNote, readNote, serializeNote, setFields, tagsOf } from "./frontmatter.ts";
import { localDate, localIso, parseTimestamp } from "./time.ts";
import { inVault, vaultRelative, writeTextAtomic } from "./vault.ts";

/** A timer entry longer than this is a timer left running, and is ignored. */
export const MAX_ENTRY_MINUTES = 12 * 60;

export interface Task {
  path: string;
  /** Vault-relative path with forward slashes: TaskNotes' task id. */
  id: string;
  /** Filename without `.md`: what wikilinks resolve to. */
  name: string;
  title: string;
  status: string;
  priority: string;
  sprint: string | null;
  /** Linked epic names, in order, resolved from `[[wikilinks]]`. */
  projects: string[];
  tags: string[];
  data: Record<string, unknown>;
}

export interface Epic {
  path: string;
  name: string;
  title: string;
  tier: TierKey;
  /** False when the note's `tier` was missing or invalid (counted as p3). */
  tierValid: boolean;
  data: Record<string, unknown>;
}

/** Every `.md` file under a folder, skipping dot-folders. Missing folder: none. */
export function listMarkdown(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listMarkdown(full));
    else if (entry.isFile() && entry.name.endsWith(".md")) out.push(full);
  }
  return out.sort();
}

/** The note name a wikilink points at: `[[Folder/Name#Heading|alias]]` → `Name`. */
export function wikilinkTarget(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = /\[\[([^\]]+)\]\]/.exec(value);
  const inner = (m ? m[1] : value).split("|")[0].split("#")[0].trim();
  if (inner === "") return null;
  return basename(inner).replace(/\.md$/, "");
}

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : v == null ? fallback : String(v));

export function listTasks(root: string, config: Config): Task[] {
  const tasks: Task[] = [];
  for (const path of listMarkdown(inVault(root, config.folders.tasks))) {
    const note = readNote(path);
    if (!note) continue;
    const tags = tagsOf(note.data);
    if (!tags.includes("task")) continue;
    const name = basename(path, ".md");
    const projectsRaw = note.data.projects;
    const projects = (Array.isArray(projectsRaw) ? projectsRaw : projectsRaw ? [projectsRaw] : [])
      .map(wikilinkTarget)
      .filter((p): p is string => p !== null);
    tasks.push({
      path,
      id: vaultRelative(root, path),
      name,
      title: str(note.data.title, name) || name,
      status: str(note.data.status, "open"),
      priority: str(note.data.priority, "normal"),
      sprint: typeof note.data.sprint === "string" && note.data.sprint !== "" ? note.data.sprint : null,
      projects,
      tags,
      data: note.data,
    });
  }
  return tasks;
}

export function listEpics(root: string, config: Config): Map<string, Epic> {
  const epics = new Map<string, Epic>();
  for (const path of listMarkdown(inVault(root, config.folders.projects))) {
    const note = readNote(path);
    if (!note || !tagsOf(note.data).includes("epic")) continue;
    const name = basename(path, ".md");
    const tierRaw = str(note.data.tier);
    const tierValid = isTierKey(tierRaw);
    epics.set(name, {
      path,
      name,
      title: str(note.data.title, name) || name,
      tier: tierValid ? (tierRaw as TierKey) : "p3",
      tierValid,
      data: note.data,
    });
  }
  return epics;
}

/** The tier a task's tracked time counts toward: its first linked epic's, else p3. */
export function taskTier(task: Task, epics: Map<string, Epic>): TierKey {
  const first = task.projects[0];
  return (first !== undefined && epics.get(first)?.tier) || "p3";
}

export const isDone = (t: Task) => t.status === "done";
export const inSprint = (tasks: Task[], sprintId: string) => tasks.filter((t) => t.sprint === sprintId);

/**
 * Find one task by name or title. Exact matches (case ignored) win; otherwise a unique
 * substring match. Done tasks are skipped unless asked for. Ambiguity throws with candidates.
 */
export function findTask(tasks: Task[], query: string, opts: { includeDone?: boolean } = {}): Task {
  const q = query.trim().toLowerCase();
  if (q === "") throw new StrideError("task_query_empty", "Which task?", "Name the task.");
  const pool = opts.includeDone ? tasks : tasks.filter((t) => !isDone(t));
  const exact = pool.filter((t) => t.name.toLowerCase() === q || t.title.toLowerCase() === q || t.id.toLowerCase() === q);
  const hits = exact.length > 0 ? exact : pool.filter((t) => t.name.toLowerCase().includes(q) || t.title.toLowerCase().includes(q));
  if (hits.length === 1) return hits[0];
  if (hits.length === 0) {
    throw new StrideError("task_not_found", `No ${opts.includeDone ? "" : "open "}task matches "${query}".`, "Check the name, or create the task first.");
  }
  throw new StrideError("task_ambiguous", `"${query}" matches ${hits.length} tasks.`, "Say which one.", {
    candidates: hits.map((t) => ({ title: t.title, id: t.id, status: t.status })),
  });
}

export interface TimeEntry {
  task: Task;
  start: Date;
  end: Date | null;
  minutes: number;
}

/** A task's `timeEntries` (TaskNotes' field). Entries without a valid start are skipped. */
export function timeEntriesOf(task: Task): TimeEntry[] {
  const raw = task.data.timeEntries;
  if (!Array.isArray(raw)) return [];
  const out: TimeEntry[] = [];
  for (const e of raw) {
    if (typeof e !== "object" || e === null) continue;
    const start = parseTimestamp((e as Record<string, unknown>).startTime);
    if (!start) continue;
    const end = parseTimestamp((e as Record<string, unknown>).endTime);
    out.push({ task, start, end, minutes: end ? (end.getTime() - start.getTime()) / 60_000 : 0 });
  }
  return out;
}

/** Entries still running (no end) across tasks: what the files say about an active timer. */
export function runningEntries(tasks: Task[]): TimeEntry[] {
  return tasks.flatMap(timeEntriesOf).filter((e) => e.end === null);
}

/**
 * Productive minutes per tier for a local day. Each finished entry counts on the local day it
 * started, toward its task's tier; unfinished entries and entries over 12 hours are ignored.
 */
export function productiveMinutes(tasks: Task[], epics: Map<string, Epic>, day: string): Record<TierKey, number> {
  const out: Record<TierKey, number> = { p0: 0, p1: 0, p2: 0, p3: 0 };
  for (const task of tasks) {
    const tier = taskTier(task, epics);
    for (const e of timeEntriesOf(task)) {
      if (e.end === null || e.minutes <= 0 || e.minutes > MAX_ENTRY_MINUTES) continue;
      if (localDate(e.start) !== day) continue;
      out[tier] += e.minutes;
    }
  }
  for (const k of Object.keys(out) as TierKey[]) out[k] = Math.round(out[k]);
  return out;
}

/**
 * Record time already spent on a task, as a finished `timeEntries` span: the file-based path
 * when the live timer isn't available. Timestamps use the local offset; `dateModified` is set.
 * Refuses an empty or backwards span, one over 12 hours, and one that ends in the future.
 */
export function addTimeEntry(task: Task, start: Date, end: Date, opts: { description?: string; now?: Date } = {}): Task {
  const now = opts.now ?? new Date();
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  if (!(minutes > 0)) throw new StrideError("bad_time_entry", "A time entry must end after it starts.", "Check the start and end times.");
  if (minutes > MAX_ENTRY_MINUTES) throw new StrideError("bad_time_entry", "A single time entry can't be longer than 12 hours.", "Split it into separate entries.");
  if (end.getTime() > now.getTime() + 60_000) throw new StrideError("bad_time_entry", "A time entry can't end in the future.", "Log it once the time has been spent, or start the timer instead.");
  const note = readNote(task.path);
  if (note === null) throw new StrideError("note_not_found", `The task note is missing: ${task.id}`, "Check the task still exists.");
  const entry: Record<string, string> = { startTime: localIso(start), endTime: localIso(end) };
  if (opts.description && opts.description.trim() !== "") entry.description = opts.description.trim();
  const next = setFields(appendToList(note, "timeEntries", entry), { dateModified: localIso(now) });
  writeTextAtomic(task.path, serializeNote(next));
  return { ...task, data: next.data };
}

export interface NewTask {
  title: string;
  priority?: "low" | "normal" | "high";
  sprint?: string | null;
  /** Epic note names; the first sets the tier. */
  projects?: string[];
  due?: string | null;
  timeEstimate?: number | null;
  tags?: string[];
}

/** A safe filename (no extension) for a task title. Wikilinks resolve by filename. */
export function taskFilename(title: string): string {
  const name = title.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120).trim();
  if (name === "" || name.startsWith(".")) throw new StrideError("bad_task", `"${title}" can't be used as a task name.`, "Use a short plain title.");
  return name;
}

/** The text of a new task note, in the AGENTS.md task format. Nothing is written here. */
export function newTaskNote(task: NewTask, now: Date = new Date()): { filename: string; text: string } {
  const filename = taskFilename(task.title);
  const stamp = localIso(now);
  const fields: Record<string, unknown> = { title: task.title.trim(), status: "open", priority: task.priority ?? "normal" };
  if (task.sprint) fields.sprint = task.sprint;
  if (task.projects && task.projects.length) fields.projects = task.projects.map((p) => `[[${p}]]`);
  if (task.due) fields.due = task.due;
  if (task.timeEstimate) fields.timeEstimate = task.timeEstimate;
  fields.tags = ["task", ...(task.tags ?? []).filter((t) => t !== "task")];
  fields.dateCreated = stamp;
  fields.dateModified = stamp;
  return { filename, text: serializeNote(setFields(parseNote(""), fields)) };
}

/** Create a task note in `folders.tasks`. Refuses to overwrite an existing note. */
export function createTask(root: string, config: Config, task: NewTask, now: Date = new Date()): string {
  const { filename, text } = newTaskNote(task, now);
  const path = inVault(root, config.folders.tasks, `${filename}.md`);
  if (existsSync(path)) throw new StrideError("task_exists", `A task called "${filename}" already exists.`, "Use the existing task, or pick another title.");
  writeTextAtomic(path, text);
  return path;
}
