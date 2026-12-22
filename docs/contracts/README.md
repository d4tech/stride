# Contracts

A contract is the written format of a file that two separately updated programs both rely on. Stride's skills (in this repo) and the Cadence plugin (its own repo, released on its own schedule) both read and write these files, so neither side may change a format without changing its contract here first.

| Contract | File it governs | Written by | Read by |
|---|---|---|---|
| [Config](config.md) | `.agents/config.json` | the agent (on confirmation), Cadence's settings screen | every skill, Cadence |
| [Journal](journal.md) | `Journal/YYYY-MM-DD.md`: Plan, Closing Review, parked ideas, Floor keys | `daily-loop` | `daily-loop`, `weekly-review` |
| [Priorities](priorities.md) | `Priorities.md` | `introspection` (on confirmation), the user | every skill |
| [Time log](time-log.md) | the `## Time log` section of `Journal/YYYY-MM-DD.md` | `daily-loop` | `daily-loop`, `weekly-review`, Cadence |
| [Epic](epic.md) | notes tagged `epic` in `Projects/` | `weekly-review`, `sprint`, the user | `daily-loop`, `weekly-review`, `sprint`, Cadence |
| [Sprint Plan](sprint-plan.md) | `TaskNotes/Sprints/<prefix>-yyyymmdd Plan.md` and task `sprint:` fields | `sprint` | `daily-loop`, `weekly-review`, Cadence |

The sprint Review note (`<prefix>-yyyymmdd Review.md`) is **not** a contract: only Stride's own skills read it.

## Versioning

`.agents/config.json` carries `schemaVersion`. Cadence pins the highest version it understands and shows a notice when it meets a newer one. A change that only adds optional keys does not bump the version; new keys get defaults in code.

## Fixture

[`fixtures/`](fixtures/) holds a tiny vault and the totals any reader must compute from it (`fixtures/expected.json`). Both repos test against the same fixture.
