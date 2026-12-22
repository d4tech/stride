# Contract: `.agents/config.json`

The one home for the settings that the skills and Cadence share. It is **user-owned**: kit updates never overwrite it. The agent proposes changes and writes them only after the user confirms. Cadence watches the file and its settings screen edits the same file. Cadence's own `data.json` keeps display settings only.

Machine-checkable schema: [`config.schema.json`](config.schema.json).

## Keys (`schemaVersion: 1`)

| Key | Type | Default | Meaning |
|---|---|---|---|
| `schemaVersion` | integer | `1` | Contract version. |
| `dayStart` | `"HH:MM"` | `"07:00"` | When the user's day starts; Cadence measures "awake so far" from here. |
| `roleNames.daily` | string | `"coach"` | The Daily Persona's Role Name (runs `daily-loop`). |
| `roleNames.weekly` | string | `"manager"` | The Weekly Persona's Role Name (runs `weekly-review`). |
| `candour` | `"gentle"` \| `"candid"` \| `"blunt"` | `"candid"` | How directly the Weekly Persona names patterns. |
| `folders.journal` | path | `"Journal"` | Daily notes, `YYYY-MM-DD.md`. |
| `folders.tasks` | path | `"TaskNotes/Tasks"` | Task notes (tag `task`). |
| `folders.sprints` | path | `"TaskNotes/Sprints"` | Sprint Plan and Review notes. |
| `folders.projects` | path | `"Projects"` | Epics (tag `epic`). |
| `folders.tracks` | path | `"Tracks"` | Learning Tracks. |
| `folders.introspection` | path | `"Introspection"` | Dated introspection summaries (gitignored). |
| `sprint.prefix` | string | `"Sprint"` | Sprint id prefix: ids are `<prefix>-yyyymmdd`. |
| `sprint.startDay` | weekday name | `"monday"` | The weekday a sprint starts on. |
| `sprint.lengthWeeks` | integer ≥ 1 | `1` | Sprint length. |
| `tiers` | object | see below | Display labels for the four tiers `p0`–`p3`. Keys are fixed; labels are set during introspection. |
| `categories` | array | see below | Time categories (see below). |
| `goals.dailyProductiveHours` | number | `4` | The daily productive bar. Proposed at the first Weekly Review. |
| `goals.weeklyHours` | object | `{}` | Weekly target hours per category key, e.g. `{ "health": 3 }`. Proposed at the first Weekly Review. |

## Categories

Each category is `{ "key", "label", "role", "colour"? }`.

- `key`: `[a-z0-9-]+`, unique. It is the token written in Time log lines, so renaming a key orphans old entries. Change `label` instead.
- `role`: one of
  - `productive`: the four tier keys `p0`–`p3`. Their minutes come **only** from task `timeEntries` (see [Time log](time-log.md)).
  - `well-spent`: time that counts toward "time well spent" but not toward the productive bar.
  - `neutral`: shown in the day's breakdown, never counted toward either total.
- `colour`: optional CSS colour or variable; Cadence picks one if absent.
- For the four `productive` categories, the display label always comes from `tiers` (`tiers.p0` for `p0`, and so on); their own `label` is ignored and may be omitted. Rename a tier by changing `tiers`.
- `other` is reserved. It is never listed; any unknown key in a Time log line is counted as `other` (neutral).

**Nothing subtracts.** No role reduces another total.

Default set:

| key | label | role |
|---|---|---|
| `p0` | `tiers.p0` | productive |
| `p1` | `tiers.p1` | productive |
| `p2` | `tiers.p2` | productive |
| `p3` | `tiers.p3` | productive |
| `family` | Family | well-spent |
| `health` | Health | well-spent |
| `recovery` | Recovery | well-spent |
| `interruption` | Interruption | neutral |
| `drift` | Drift | neutral |
| `avoidance` | Avoidance | neutral |
| `meeting` | Meeting | neutral |
| `life` | Life admin | neutral |

Default tier labels: `p0` "Tier 1", `p1` "Tier 2", `p2` "Tier 3", `p3` "Tier 4".

## Readers must

- Treat a missing file or missing key as its default.
- Ignore keys they don't know.
- Refuse to write a file whose `schemaVersion` is higher than they understand, and tell the user.
