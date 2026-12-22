import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { categoryLabel, DEFAULT_CONFIG, loadConfig, logCategory, writeConfig } from "../lib/config.ts";
import { currentSprint, sprintEnd, sprintId, sprintStart, sprintStartFor } from "../lib/sprint.ts";
import { addDays, daysBetween, parseLocalDate, parseTimestamp } from "../lib/time.ts";
import { inVault } from "../lib/vault.ts";

function vault(config?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), "stride-cfg-"));
  mkdirSync(join(root, ".agents"));
  if (config !== undefined) writeFileSync(join(root, ".agents/config.json"), typeof config === "string" ? config : JSON.stringify(config));
  return root;
}

// Maintainer-only: a user's config.json is theirs to change, so this runs only with STRIDE_MAINTAINER=1.
test("the shipped config.json equals the defaults in code", { skip: process.env.STRIDE_MAINTAINER !== "1" && "maintainer check (set STRIDE_MAINTAINER=1)" }, () => {
  const shipped = JSON.parse(readFileSync(fileURLToPath(new URL("../../config.json", import.meta.url)), "utf8"));
  assert.deepEqual(shipped, DEFAULT_CONFIG);
});

test("missing keys default, unknown keys are ignored, bad values warn", () => {
  const { config, warnings, writable } = loadConfig(
    vault({ roleNames: { daily: "chief of staff" }, candour: "brutal", futureKey: 1, sprint: { lengthWeeks: 0 }, folders: { journal: "../outside" } }),
  );
  assert.equal(config.roleNames.daily, "chief of staff");
  assert.equal(config.roleNames.weekly, "manager");
  assert.equal(config.candour, "candid");
  assert.equal(config.sprint.lengthWeeks, 1);
  assert.equal(config.folders.journal, "Journal");
  assert.equal(warnings.length, 3);
  assert.ok(writable);
});

test("bad categories fall back to the default set", () => {
  for (const categories of [[{ key: "other", label: "x", role: "neutral" }], [{ key: "a", role: "neutral" }], [{ key: "A", label: "x", role: "neutral" }], "x"]) {
    const { config, warnings } = loadConfig(vault({ categories }));
    assert.equal(config.categories.length, DEFAULT_CONFIG.categories.length);
    assert.equal(warnings.length, 1);
  }
});

test("Time log keys: unknown and productive count as other; labels come from tiers", () => {
  const { config } = loadConfig(vault({ tiers: { p0: "Career" } }));
  assert.deepEqual(logCategory(config, "health"), { key: "health", role: "well-spent" });
  assert.deepEqual(logCategory(config, "errand"), { key: "other", role: "neutral" });
  assert.deepEqual(logCategory(config, "p0"), { key: "other", role: "neutral" });
  assert.equal(categoryLabel(config, "p0"), "Career");
  assert.equal(categoryLabel(config, "life"), "Life admin");
});

test("invalid JSON throws with a fix", () => {
  assert.throws(() => loadConfig(vault("{ nope")), { code: "config_invalid_json" });
});

test("writeConfig merges, keeps unknown keys, validates, and refuses a newer schema", () => {
  const root = vault({ schemaVersion: 1, futureKey: "kept", goals: { dailyProductiveHours: 4 } });
  writeConfig(root, { goals: { weeklyHours: { health: 3 } } });
  const written = JSON.parse(readFileSync(join(root, ".agents/config.json"), "utf8"));
  assert.equal(written.futureKey, "kept");
  assert.deepEqual(written.goals, { dailyProductiveHours: 4, weeklyHours: { health: 3 } });
  assert.throws(() => writeConfig(root, { candour: "brutal" }), { code: "config_invalid_change" });
  assert.equal(JSON.parse(readFileSync(join(root, ".agents/config.json"), "utf8")).candour, undefined);

  const newer = vault({ schemaVersion: 2, candour: "blunt" });
  assert.equal(loadConfig(newer).writable, false);
  assert.equal(loadConfig(newer).config.candour, "blunt");
  assert.throws(() => writeConfig(newer, { candour: "gentle" }), { code: "config_newer_schema" });
});

test("paths can't escape the vault", () => {
  assert.throws(() => inVault("/v", "../x"), { code: "path_outside_vault" });
  assert.throws(() => inVault("/v", "/etc"), { code: "path_outside_vault" });
  assert.equal(inVault("/v", "Journal", "2026-01-06.md"), "/v/Journal/2026-01-06.md");
});

test("local timestamps use the zone's own offset, including half-hour and DST zones", () => {
  const lib = fileURLToPath(new URL("../lib/time.ts", import.meta.url));
  const script = `import { localIso, localDate } from ${JSON.stringify(lib)};
    const jan = new Date(Date.UTC(2026, 0, 6, 12, 0, 0)), jul = new Date(Date.UTC(2026, 6, 6, 12, 0, 0));
    console.log(JSON.stringify([localIso(jan), localIso(jul), localDate(new Date(Date.UTC(2026, 0, 6, 23, 30)))]));`;
  const run = (tz: string) => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TZ: tz }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(run("UTC"), ["2026-01-06T12:00:00+00:00", "2026-07-06T12:00:00+00:00", "2026-01-06"]);
  assert.deepEqual(run("Asia/Kathmandu"), ["2026-01-06T17:45:00+05:45", "2026-07-06T17:45:00+05:45", "2026-01-07"]);
  assert.deepEqual(run("America/St_Johns"), ["2026-01-06T08:30:00-03:30", "2026-07-06T09:30:00-02:30", "2026-01-06"]);
});

test("calendar helpers", () => {
  assert.equal(addDays("2026-03-28", 2), "2026-03-30");
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(daysBetween("2026-01-05", "2026-01-11"), 6);
  assert.throws(() => parseLocalDate("2026-02-30"), { code: "bad_date" });
  assert.equal(parseTimestamp("2026-01-06 09:00:00.123456+01:00")?.toISOString(), "2026-01-06T08:00:00.123Z");
  assert.equal(parseTimestamp("2026-01-06T09:00:00.000Z")?.toISOString(), "2026-01-06T09:00:00.000Z");
  assert.equal(parseTimestamp("2026-01-06"), null);
  assert.equal(parseTimestamp("soon"), null);
});

test("sprint ids, start days and lengths come from config", () => {
  const root = vault({ sprint: { prefix: "Cycle", startDay: "sunday", lengthWeeks: 2 } });
  const { config } = loadConfig(root);
  assert.equal(sprintId(config, "2026-01-04"), "Cycle-20260104");
  assert.equal(sprintStart(config, "Cycle-20260104"), "2026-01-04");
  assert.equal(sprintStart(config, "Sprint-20260104"), null);
  assert.equal(sprintStart(config, "Cycle-20260231"), null);
  assert.equal(sprintEnd(config, "2026-01-04"), "2026-01-17");
  assert.equal(sprintStartFor(root, config, "2026-01-07"), "2026-01-04"); // latest Sunday, no plans yet

  mkdirSync(join(root, "TaskNotes/Sprints"), { recursive: true });
  writeFileSync(join(root, "TaskNotes/Sprints/Cycle-20260104 Plan.md"), "");
  writeFileSync(join(root, "TaskNotes/Sprints/Cycle-20260118 Plan.md"), "");
  writeFileSync(join(root, "TaskNotes/Sprints/Sprint-20260201 Plan.md"), "");
  assert.equal(currentSprint(root, config, "2026-01-17"), "Cycle-20260104");
  assert.equal(currentSprint(root, config, "2026-02-10"), "Cycle-20260118");
  assert.equal(sprintStartFor(root, config, "2026-02-03"), "2026-02-01"); // back to back from the current sprint
});
