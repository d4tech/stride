// Mirror .agents/skills/ (kit) and .agents/local-skills/ (user) into .claude/skills/.
//
//   node scripts/sync-skills.ts           write the mirror
//   node scripts/sync-skills.ts --check   exit 1 if the mirror is out of date (writes nothing)
//
// Rules:
// - Each skill is a folder containing SKILL.md.
// - A name in both sources is a clash: nothing is written and the script exits 1.
// - A folder already in .claude/skills/ that this script didn't generate is never overwritten.
// - Generated SKILL.md files get a do-not-edit comment right after their frontmatter.
// - Generated folders whose source is gone are removed.
// - A skill's top-level scripts/ folder is not mirrored: scripts always run from
//   .agents/skills/<skill>/scripts/, so the mirror holds SKILL.md and references only.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MARKER = "<!-- stride:generated";

const here = dirname(fileURLToPath(import.meta.url));
const vault = resolve(here, "..", "..");
const sources = [
  { dir: join(vault, ".agents", "skills"), label: ".agents/skills" },
  { dir: join(vault, ".agents", "local-skills"), label: ".agents/local-skills" },
];
const target = join(vault, ".claude", "skills");
const checkOnly = process.argv.includes("--check");

interface Skill { name: string; from: string; label: string; }

function skillsIn(dir: string, label: string): Skill[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && existsSync(join(dir, d.name, "SKILL.md")))
    .map((d) => ({ name: d.name, from: join(dir, d.name), label }));
}

function filesUnder(dir: string, skipScripts = false): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".DS_Store" || entry.name === "node_modules") continue;
    if (skipScripts && entry.name === "scripts" && entry.isDirectory()) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(p));
    else if (entry.isFile()) out.push(p);
  }
  return out;
}

function withHeader(skillMd: string, sourceLabel: string, name: string): string {
  const note = `${MARKER} from ${sourceLabel}/${name}. Do not edit here: edit the source, then run npm run sync-skills in .agents/. -->`;
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(skillMd);
  if (!fm) return `${note}\n\n${skillMd}`;
  return `${fm[0]}${note}\n${skillMd.slice(fm[0].length)}`;
}

function isGenerated(dir: string): boolean {
  const md = join(dir, "SKILL.md");
  return existsSync(md) && readFileSync(md, "utf8").includes(MARKER);
}

// 1. Collect and check for clashes.
const all = sources.flatMap((s) => skillsIn(s.dir, s.label));
const byName = new Map<string, Skill[]>();
for (const s of all) byName.set(s.name, [...(byName.get(s.name) ?? []), s]);
const clashes = [...byName.entries()].filter(([, list]) => list.length > 1);
if (clashes.length) {
  console.error("sync-skills: these skill names exist in more than one place, so nothing was written:");
  for (const [name, list] of clashes) console.error(`  ${name}: ${list.map((s) => s.label).join(" and ")}`);
  console.error("Rename your copy in .agents/local-skills/ so each name is unique.");
  process.exit(1);
}

// 2. Refuse to overwrite folders this script didn't create.
const blocked = all.filter((s) => existsSync(join(target, s.name)) && !isGenerated(join(target, s.name)));
if (blocked.length) {
  console.error("sync-skills: these folders in .claude/skills/ weren't made by sync-skills, so nothing was written:");
  for (const s of blocked) console.error(`  .claude/skills/${s.name}`);
  console.error("Move each one into .agents/local-skills/ (it becomes yours there), then run sync-skills again.");
  process.exit(1);
}

// 3. Work out the expected mirror.
const expected = new Map<string, Buffer>(); // absolute target path -> bytes
for (const s of all) {
  for (const file of filesUnder(s.from, true)) {
    const rel = relative(s.from, file);
    const raw = readFileSync(file);
    const body = rel === "SKILL.md" ? Buffer.from(withHeader(raw.toString("utf8"), s.label, s.name), "utf8") : raw;
    expected.set(join(target, s.name, rel), body);
  }
}
const expectedNames = new Set(all.map((s) => s.name));
const stale = existsSync(target)
  ? readdirSync(target, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !expectedNames.has(d.name) && isGenerated(join(target, d.name)))
      .map((d) => join(target, d.name))
  : [];
const extraFiles = all.flatMap((s) => {
  const dir = join(target, s.name);
  return existsSync(dir) ? filesUnder(dir).filter((f) => !expected.has(f)) : [];
});

// 4. Check or write.
const changed = [...expected.entries()].filter(([p, body]) => !existsSync(p) || !readFileSync(p).equals(body));
if (checkOnly) {
  const drift = [...changed.map(([p]) => p), ...stale, ...extraFiles];
  if (drift.length) {
    console.error("sync-skills --check: .claude/skills/ is out of date:");
    for (const p of drift) console.error(`  ${relative(vault, p)}`);
    process.exit(1);
  }
  console.log(`sync-skills --check: up to date (${all.length} skills).`);
  process.exit(0);
}

for (const dir of stale) rmSync(dir, { recursive: true, force: true });
for (const f of extraFiles) rmSync(f, { force: true });
// Remove folders the extra files leave empty (e.g. an old mirrored scripts/).
function pruneEmpty(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sub = join(dir, entry.name);
    pruneEmpty(sub);
    if (readdirSync(sub).length === 0) rmSync(sub, { recursive: true, force: true });
  }
}
for (const s of all) if (existsSync(join(target, s.name))) pruneEmpty(join(target, s.name));
for (const [p, body] of changed) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, body);
}
mkdirSync(target, { recursive: true });
const readme = join(target, "README.md");
const readmeBody =
  "# Generated folder\n\nEverything here is copied from `.agents/skills/` and `.agents/local-skills/` by `npm run sync-skills`. Don't edit it: your changes would be overwritten. Edit the source folder, then sync again.\n";
if (!existsSync(readme) || readFileSync(readme, "utf8") !== readmeBody) writeFileSync(readme, readmeBody);

console.log(
  `sync-skills: ${all.length} skills mirrored into .claude/skills/` +
    ` (${changed.length} files written, ${stale.length} stale skills removed).`,
);
