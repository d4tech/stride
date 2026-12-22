# Contract: the daily journal note

`<folders.journal>/YYYY-MM-DD.md`, one per day, made from `Templates/Journal.md`. Its sections, in order: `## Plan`, `## Time log`, `## Closing Review`, `## Notes`. The Time log has [its own contract](time-log.md). Every section runs from its heading to the next heading of any level.

## `## Plan`: the Opening Plan

Up to three ranked Daily Priorities, as a numbered list, and nothing else: no schedule, no next actions.

```markdown
## Plan

1. [[Retry handler]] — merge it before the release cut
2. Draft the talk outline
3. [[Read a chapter]]
```

- A priority is free text. A tracked task is named by its wikilink (`[[filename]]`), optionally followed by ` — ` and why it matters today.
- A replan rewrites the list (after the user confirms) and adds a line under it: `_Replanned at HH:MM._`
- Readers take the numbered lines in order; other lines are not priorities.

## `## Closing Review`

One line per priority, in the Plan's order, then optional lines.

```markdown
## Closing Review

1. [[Retry handler]] · done · merged after review · next: none
2. Draft the talk outline · partial · the prod alert took the afternoon · next: carry forward
3. [[Read a chapter]] · not started · chose rest instead · next: defer
- Floor: met · opened and closed the journal
```

- A priority line is `N. <priority> · <outcome> · <reason> · next: <disposition>`.
  - `outcome`: `done`, `partial` or `not started`.
  - `disposition`: `carry forward`, `revise`, `delegate`, `defer`, `drop`, or `none` (only when the outcome is `done`).
- `- Floor: met · <note>` or `- Floor: not met · <reason>` records the Floor (also in frontmatter, below).
- Any other line is free text.

## `## Notes`

Free text. Parked ideas are lines of the form:

```markdown
- Parked HH:MM: <idea> (<url>)
```

The URL is optional. A parked idea is not an Interruption and has no time.

## Frontmatter

| Key | Written by | Meaning |
|---|---|---|
| `date` | the template | `YYYY-MM-DD`. |
| `cutoff`, `cutoffSet`, `cutoffLabel` | `daily-loop`, Cadence | Today's hard stop: see the [Time log contract](time-log.md#journal-frontmatter-read-by-cadence). |
| `floorMet` | `daily-loop` (Closing Review) | `true` or `false`: whether the day's Floor was met. Absent means not recorded. |
| `floorNote` | same | What was done, or why not. Required whenever `floorMet` is set. |

The journal Floor (the default; see [Sprint Plan](sprint-plan.md)) is met when the day's `## Plan` and `## Closing Review` both have at least one priority line. Journal notes have no `dateModified`.
