# Contract: the `## Time log` section

Each day's journal note, `<folders.journal>/YYYY-MM-DD.md`, has a `## Time log` section. Each line in it is a **Log Entry**: time the user spent on something other than a tracked task, or a note of an Interruption.

## Line grammar

```
- HH:MM [<category>] (<duration>) — <text> · trigger: <trigger> · displaced: <task or block>
```

| Part | Required | Meaning |
|---|---|---|
| `HH:MM` | yes | 24-hour local time the entry starts (or was logged). |
| `[<category>]` | yes | A category `key` from [config](config.md). Characters `[A-Za-z0-9_-]`. |
| `(<duration>)` | no | How long it took (forms below). Absent means 0 minutes: no time is invented. |
| `— <text>` | yes | An em dash, then free text. |
| `· trigger: …` | no | What set it off. |
| `· displaced: …` | no | The task or block it cost. |

Canonical regular expression (group 3 is the whole duration expression):

```
^- (\d\d:\d\d) \[([\w-]+)\](?: \(([^)]+)\))? — (.*?)(?: · trigger: (.*?))?(?: · displaced: (.*?))?$
```

### Duration forms

| Form | Example | Minutes |
|---|---|---|
| Span `HH:MM→HH:MM` (or `-`, spaces allowed around it) | `(09:00→10:00)` | end − start; if end ≤ start the span crossed midnight |
| Hours `Nh` | `(2h)`, `(1.5h)` | N × 60, rounded |
| Minutes `Nm` | `(45m)` | N |
| `half-day` / `full-day` (also `halfday` / `fullday`) | `(half-day)` | 240 / 480 |

A leading `~` ("about") is ignored on any form: `(~2h)`, `(~45m)`. Span times need two-digit hours (`09:00`, not `9:00`). Anything else inside the parentheses counts as 0 minutes.

A line is matched after trailing whitespace is removed. Leading whitespace is not removed, so an indented line is a sub-bullet and is ignored.

## The section

- It starts at the line `## Time log` and ends at the next Markdown heading of any level.
- Lines that don't match the grammar are ignored (blank lines, prose, sub-bullets).
- Entries are appended in time order by `daily-loop`; readers must not depend on order.

## How minutes are counted

- A Log Entry's minutes go to its category. An unknown key counts as `other` (neutral).
- **Productive time never comes from the Time log.** A Log Entry whose category has role `productive` counts as `other`, so it is never counted twice. Productive minutes come from task `timeEntries` (TaskNotes' own field): each finished entry's minutes go to the tier of the task's first linked epic (see [Epic](epic.md)), or `p3` when the task links none. A single entry longer than 12 hours is ignored as a timer left running.
- Nothing subtracts. Neutral minutes are shown and never counted toward either total.

## Journal frontmatter read by Cadence

| Key | Written by | Meaning |
|---|---|---|
| `cutoff` | `daily-loop` (cutoff mode), Cadence | Today's hard stop, `"HH:MM"`. Absent means none. |
| `cutoffSet` | same | When the cutoff was set, `"HH:MM"`. |
| `cutoffLabel` | same | Optional reason, e.g. "daycare pickup". |

The Floor keys (`floorMet`, `floorNote`) are in the [Journal contract](journal.md).
