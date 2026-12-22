// `.agents/config.json`: see docs/contracts/config.md.
// A missing file or key means its default; unknown keys are ignored when reading
// and kept when writing; a file from a newer schema is read but never written.

import { StrideError } from "./errors.ts";
import { inVault, readText, writeTextAtomic } from "./vault.ts";

export const SCHEMA_VERSION = 1;
export const CONFIG_PATH = ".agents/config.json";
export const TIER_KEYS = ["p0", "p1", "p2", "p3"] as const;
export type TierKey = (typeof TIER_KEYS)[number];
export type Role = "productive" | "well-spent" | "neutral";
export type Candour = "gentle" | "candid" | "blunt";

export interface Category {
  key: string;
  label?: string;
  role: Role;
  colour?: string;
}

export interface Config {
  schemaVersion: number;
  dayStart: string;
  roleNames: { daily: string; weekly: string };
  candour: Candour;
  folders: { journal: string; tasks: string; sprints: string; projects: string; tracks: string; introspection: string };
  sprint: { prefix: string; startDay: string; lengthWeeks: number };
  tiers: Record<TierKey, string>;
  categories: Category[];
  goals: { dailyProductiveHours: number; weeklyHours: Record<string, number> };
}

export const DEFAULT_CONFIG: Config = {
  schemaVersion: SCHEMA_VERSION,
  dayStart: "07:00",
  roleNames: { daily: "coach", weekly: "manager" },
  candour: "candid",
  folders: {
    journal: "Journal",
    tasks: "TaskNotes/Tasks",
    sprints: "TaskNotes/Sprints",
    projects: "Projects",
    tracks: "Tracks",
    introspection: "Introspection",
  },
  sprint: { prefix: "Sprint", startDay: "monday", lengthWeeks: 1 },
  tiers: { p0: "Tier 1", p1: "Tier 2", p2: "Tier 3", p3: "Tier 4" },
  categories: [
    { key: "p0", role: "productive" },
    { key: "p1", role: "productive" },
    { key: "p2", role: "productive" },
    { key: "p3", role: "productive" },
    { key: "family", label: "Family", role: "well-spent" },
    { key: "health", label: "Health", role: "well-spent" },
    { key: "recovery", label: "Recovery", role: "well-spent" },
    { key: "interruption", label: "Interruption", role: "neutral" },
    { key: "drift", label: "Drift", role: "neutral" },
    { key: "avoidance", label: "Avoidance", role: "neutral" },
    { key: "meeting", label: "Meeting", role: "neutral" },
    { key: "life", label: "Life admin", role: "neutral" },
  ],
  goals: { dailyProductiveHours: 4, weeklyHours: {} },
};

export const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const ROLES: readonly Role[] = ["productive", "well-spent", "neutral"];
const CANDOURS: readonly Candour[] = ["gentle", "candid", "blunt"];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const CATEGORY_KEY = /^[a-z0-9-]+$/;

export interface LoadedConfig {
  config: Config;
  /** The parsed file as written, unknown keys included (null when there is no file). */
  raw: Record<string, unknown> | null;
  /** Values that were invalid and fell back to their default, in plain words. */
  warnings: string[];
  /** False when the file comes from a newer Stride: read it, never write it. */
  writable: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmptyString = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

function clone<T>(v: T): T {
  return structuredClone(v);
}

export function loadConfig(root: string): LoadedConfig {
  const path = inVault(root, CONFIG_PATH);
  const text = readText(path);
  if (text === null) return { config: clone(DEFAULT_CONFIG), raw: null, warnings: [], writable: true };

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new StrideError("config_invalid_json", `${CONFIG_PATH} isn't valid JSON: ${(err as Error).message}`, "Fix the JSON syntax (a missing comma or quote is the usual cause), or restore the file from git.");
  }
  if (!isObj(raw)) {
    throw new StrideError("config_invalid_json", `${CONFIG_PATH} must hold a JSON object.`, "Restore the file from git.");
  }
  return { ...interpret(root, raw), raw };
}

/** Apply a parsed config object over the defaults, collecting a warning for each bad value. */
function interpret(root: string, raw: Obj): { config: Config; warnings: string[]; writable: boolean } {
  const config = clone(DEFAULT_CONFIG);
  const warnings: string[] = [];
  const bad = (key: string, why: string) => warnings.push(`${key}: ${why}; using the default.`);

  const version = raw.schemaVersion;
  let writable = true;
  if (version !== undefined) {
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) bad("schemaVersion", "not a positive whole number");
    else if (version > SCHEMA_VERSION) writable = false;
  }

  if (raw.dayStart !== undefined) {
    if (typeof raw.dayStart === "string" && HHMM.test(raw.dayStart)) config.dayStart = raw.dayStart;
    else bad("dayStart", "expected HH:MM");
  }

  if (isObj(raw.roleNames)) {
    for (const k of ["daily", "weekly"] as const) {
      const v = raw.roleNames[k];
      if (v === undefined) continue;
      if (nonEmptyString(v)) config.roleNames[k] = v.trim();
      else bad(`roleNames.${k}`, "expected a name");
    }
  }

  if (raw.candour !== undefined) {
    if (CANDOURS.includes(raw.candour as Candour)) config.candour = raw.candour as Candour;
    else bad("candour", "expected gentle, candid or blunt");
  }

  if (isObj(raw.folders)) {
    for (const k of Object.keys(config.folders) as (keyof Config["folders"])[]) {
      const v = raw.folders[k];
      if (v === undefined) continue;
      if (nonEmptyString(v)) {
        try {
          inVault(root, v);
          config.folders[k] = v.trim().replace(/\/+$/, "");
        } catch {
          bad(`folders.${k}`, "points outside the vault");
        }
      } else bad(`folders.${k}`, "expected a folder path");
    }
  }

  if (isObj(raw.sprint)) {
    const s = raw.sprint;
    if (s.prefix !== undefined) {
      if (typeof s.prefix === "string" && /^[A-Za-z0-9_-]+$/.test(s.prefix)) config.sprint.prefix = s.prefix;
      else bad("sprint.prefix", "expected letters, digits, - or _");
    }
    if (s.startDay !== undefined) {
      const day = typeof s.startDay === "string" ? s.startDay.toLowerCase() : "";
      if ((WEEKDAYS as readonly string[]).includes(day)) config.sprint.startDay = day;
      else bad("sprint.startDay", "expected a weekday name");
    }
    if (s.lengthWeeks !== undefined) {
      if (typeof s.lengthWeeks === "number" && Number.isInteger(s.lengthWeeks) && s.lengthWeeks >= 1) config.sprint.lengthWeeks = s.lengthWeeks;
      else bad("sprint.lengthWeeks", "expected a whole number of at least 1");
    }
  }

  if (isObj(raw.tiers)) {
    for (const k of TIER_KEYS) {
      const v = raw.tiers[k];
      if (v === undefined) continue;
      if (nonEmptyString(v)) config.tiers[k] = v.trim();
      else bad(`tiers.${k}`, "expected a label");
    }
  }

  if (raw.categories !== undefined) {
    const cats = parseCategories(raw.categories);
    if (typeof cats === "string") bad("categories", cats);
    else config.categories = cats;
  }

  if (isObj(raw.goals)) {
    const g = raw.goals;
    if (g.dailyProductiveHours !== undefined) {
      if (typeof g.dailyProductiveHours === "number" && g.dailyProductiveHours >= 0 && g.dailyProductiveHours <= 24) config.goals.dailyProductiveHours = g.dailyProductiveHours;
      else bad("goals.dailyProductiveHours", "expected hours between 0 and 24");
    }
    if (g.weeklyHours !== undefined) {
      if (isObj(g.weeklyHours) && Object.values(g.weeklyHours).every((h) => typeof h === "number" && h >= 0)) {
        config.goals.weeklyHours = g.weeklyHours as Record<string, number>;
      } else bad("goals.weeklyHours", "expected { category: hours }");
    }
  }

  return { config, warnings, writable };
}

/** Returns the parsed list, or a reason it can't be used. */
function parseCategories(v: unknown): Category[] | string {
  if (!Array.isArray(v)) return "expected a list";
  const out: Category[] = [];
  const seen = new Set<string>();
  for (const item of v) {
    if (!isObj(item)) return "every entry must be an object";
    const { key, label, role, colour } = item;
    if (typeof key !== "string" || !CATEGORY_KEY.test(key)) return `bad key ${JSON.stringify(key)} (use a-z, 0-9 and -)`;
    if (key === "other") return "\"other\" is reserved and can't be listed";
    if (seen.has(key)) return `key "${key}" appears twice`;
    if (!ROLES.includes(role as Role)) return `category "${key}" needs a role: productive, well-spent or neutral`;
    if (role !== "productive" && !nonEmptyString(label)) return `category "${key}" needs a label`;
    seen.add(key);
    const cat: Category = { key, role: role as Role };
    if (nonEmptyString(label)) cat.label = label;
    if (nonEmptyString(colour)) cat.colour = colour;
    out.push(cat);
  }
  return out;
}

export function isTierKey(key: string): key is TierKey {
  return (TIER_KEYS as readonly string[]).includes(key);
}

/**
 * The role a Time log key counts under. Unknown keys count as `other` (neutral), and so do
 * productive keys: productive time comes only from task timers (docs/contracts/time-log.md).
 */
export function logCategory(config: Config, key: string): { key: string; role: Role } {
  const cat = config.categories.find((c) => c.key === key);
  if (!cat || cat.role === "productive") return { key: "other", role: "neutral" };
  return { key: cat.key, role: cat.role };
}

/** The role of a category key for totals; `other` and unknown keys are neutral. */
export function roleOf(config: Config, key: string): Role {
  if (isTierKey(key)) return config.categories.find((c) => c.key === key)?.role ?? "productive";
  return config.categories.find((c) => c.key === key)?.role ?? "neutral";
}

/** Display label: tiers for p0–p3, otherwise the category's label (or the key itself). */
export function categoryLabel(config: Config, key: string): string {
  if (isTierKey(key)) return config.tiers[key];
  if (key === "other") return "Other";
  return config.categories.find((c) => c.key === key)?.label ?? key;
}

/**
 * Write config changes the user has confirmed. `patch` is merged over the file as written,
 * so unknown keys survive. Refuses a file from a newer schema.
 */
export function writeConfig(root: string, patch: Record<string, unknown>): void {
  const merged = mergedPatch(root, patch);
  writeTextAtomic(inVault(root, CONFIG_PATH), JSON.stringify(merged, null, 2) + "\n");
}

/** Validate a change exactly as writeConfig would, and return the resulting config. Writes nothing. */
export function checkConfigPatch(root: string, patch: Record<string, unknown>): Config {
  return interpret(root, mergedPatch(root, patch)).config;
}

function mergedPatch(root: string, patch: Record<string, unknown>): Obj {
  const loaded = loadConfig(root);
  if (!loaded.writable) {
    throw new StrideError(
      "config_newer_schema",
      `${CONFIG_PATH} was written by a newer version of Stride (schemaVersion ${String(loaded.raw?.schemaVersion)}), so it won't be changed.`,
      "Update the kit (ask your agent to update Stride), then try again.",
    );
  }
  const base: Obj = loaded.raw ? clone(loaded.raw) : clone(DEFAULT_CONFIG) as unknown as Obj;
  const merged = mergeDeep(base, patch);
  merged.schemaVersion = SCHEMA_VERSION;
  const check = interpret(root, merged);
  if (check.warnings.length > 0) {
    throw new StrideError("config_invalid_change", `That change would make ${CONFIG_PATH} invalid: ${check.warnings.join(" ")}`, "Nothing was written. Adjust the change and try again.");
  }
  return merged;
}

/** Objects merge key by key; arrays and scalars replace. */
function mergeDeep(base: Obj, patch: Obj): Obj {
  const out: Obj = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isObj(v) && isObj(out[k]) ? mergeDeep(out[k] as Obj, v) : clone(v);
  }
  return out;
}
