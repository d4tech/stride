// The contract fixture: every reader must compute docs/contracts/fixtures/expected.json.
process.env.TZ = "UTC";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../lib/config.ts";
import { dayTotals } from "../lib/journal.ts";
import { currentSprint } from "../lib/sprint.ts";

const fixtures = fileURLToPath(new URL("../../../docs/contracts/fixtures/", import.meta.url));
const root = fixtures + "vault";
const expected = JSON.parse(readFileSync(fixtures + "expected.json", "utf8"));

test("the fixture vault's config only sets schemaVersion, so defaults apply", () => {
  const { config, raw, warnings } = loadConfig(root);
  assert.deepEqual(raw, { schemaVersion: 1 });
  assert.deepEqual(warnings, []);
  assert.equal(config.sprint.prefix, "Sprint");
});

test("day totals match expected.json", () => {
  const { config } = loadConfig(root);
  const got = dayTotals(root, config, expected.day);
  assert.deepEqual(got.minutesByCategory, expected.minutesByCategory);
  assert.deepEqual(got.totals, expected.totals);
  assert.equal(got.cutoff, expected.cutoff);
});

test("current sprint matches expected.json", () => {
  const { config } = loadConfig(root);
  assert.equal(currentSprint(root, config, expected.day), expected.currentSprint);
  assert.equal(currentSprint(root, config, "2026-01-04"), null);
});
