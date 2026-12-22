# Shared script library

Helpers every skill script imports. Plain TypeScript run by `node file.ts` (Node 22.18 or newer), with `yaml` as the only dependency. Import with a relative path and the `.ts` extension, for example from `.agents/skills/daily-loop/scripts/`:

```ts
import { runMain } from "../../../scripts/lib/errors.ts";
```

| Module | What it gives you |
|---|---|
| `errors.ts` | `StrideError` (code, message, hint, details) and `runMain`, which prints a script's result as JSON and turns a `StrideError` into `{ ok: false, … }` with exit code 1. |
| `vault.ts` | `vaultRoot()` (from the script's own location, or `STRIDE_VAULT`), `inVault()` (refuses paths outside the vault), atomic writes. |
| `config.ts` | `loadConfig()` with every default in code, `logCategory()`, `roleOf()`, `categoryLabel()`, and `writeConfig()` for confirmed changes. See [the config contract](../../../docs/contracts/config.md). |
| `time.ts` | Local dates and timestamps with the machine's own UTC offset (`localIso`, `localDate`, `localHHMM`, `addDays`). |
| `frontmatter.ts` | `parseNote`, `setFields`, `serializeNote`, `updateNoteFields`: change keys in place, keeping comments, order and the body; set `dateModified` on every change. Malformed YAML throws and is never rewritten. |
| `timelog.ts` | The `## Time log` grammar: `parseTimeLog`, `durationMinutes`, `formatLogEntry`, `appendLogEntry`. See [the Time log contract](../../../docs/contracts/time-log.md). |
| `tasks.ts` | `listTasks`, `listEpics`, `findTask`, `taskTier`, `timeEntriesOf`, `productiveMinutes`, and `addTimeEntry`: time already spent on a task, written as a finished `timeEntries` span (the path when the live timer isn't available). |
| `journal.ts` | `journalPath`, `appendToJournal`, and `dayTotals`, which counts a day exactly as the contract says. |
| `sprint.ts` | `sprintId`, `currentSprint`, `sprintStartFor`, `planPath`. See [the sprint Plan contract](../../../docs/contracts/sprint-plan.md). |
| `tasknotes-api.ts` | `TaskNotesClient`: start, pause, resume and stop the Pomodoro timer, and read its state, through TaskNotes' local HTTP API. |

## Rules these helpers keep

- **Nothing is written until the user has confirmed the bundle.** The helpers write when called; the skill decides when to call them.
- **The TaskNotes token never leaves the client.** It is read from the plugin's settings at runtime and is never printed, logged, written to a note, or passed as an argument. Requests go only to `127.0.0.1`. When Obsidian is closed, the call fails with the fix and is not retried.
- **No fixed UTC offset anywhere.** Use `time.ts`.

## Tests

`npm test` in `.agents/` (maintainers: `STRIDE_MAINTAINER=1 npm test`). The contract fixture test runs the shared reader against `docs/contracts/fixtures/` and must match `expected.json`.
