# Contract: the sprint Plan note

## Sprint id

`<sprint.prefix>-yyyymmdd`, where the date is the sprint's first day. With the default prefix: `Sprint-20260105`. Sprints start on `sprint.startDay` and last `sprint.lengthWeeks` weeks, except a new user's **starter sprint**, which starts on Day 1 (any weekday) and ends the day before the next start day (at least three days).

## Plan note

- Path: `<folders.sprints>/<sprint id> Plan.md`, for example `TaskNotes/Sprints/Sprint-20260105 Plan.md`.
- The **current sprint** is the Plan note whose id sorts highest among those whose date is on or before today. Days before its start date are closed; readers may cache their totals.
- Frontmatter:

```yaml
sprint: Sprint-20260105
start: 2026-01-05
end: 2026-01-11               # the last day; authoritative (a starter sprint is shorter)
starter: true                 # only on a starter sprint
floor: journal                # optional: journal (the default) or a task wikilink, e.g. "[[Read a chapter]]"
tags:
  - sprint-plan
```

- Headings readers may rely on:
  - `## Weekly Outcomes`: a numbered list of up to three ranked outcomes for the sprint.
  - `## Floor`: one line naming the Floor (the bare-minimum task that keeps a habit alive), in words.
  - `## Board`: free-form (the sprint skill embeds `Sprint board.base`, which shows the embedding Plan's tickets). Not parsed.
  - `## Burndown`: free-form (an embedded `<sprint id> Burndown.svg` and one line of numbers). Not parsed.
- The `floor` key says what the Floor is for readers: `journal` (open and close the day's journal; met when the day's Plan and Closing Review both have a priority line, see [Journal](journal.md)) or a wikilink to a task. Missing means `journal`. A new user's first sprints use the journal Floor until a Weekly Review proposes graduating it and the user confirms.
- If `end` is missing or invalid, readers use `start + 7 × lengthWeeks − 1`.

## Task membership

A task belongs to a sprint through its frontmatter:

```yaml
sprint: Sprint-20260105
```

A plain string, not a link. Rolling a task over rewrites this field to the new id and adds 1 to the task's `rollovers` (a whole number, absent means 0). A task tagged `floor-eligible` may be picked as a Floor.

Readers also use TaskNotes' own `timeEstimate` (whole minutes) to compare an estimate with tracked time.

## Review note

The Weekly Review writes `<folders.sprints>/<sprint id> Review.md`. Sprint planning reads only:

- `## Weekly Outcomes`: a numbered list of one to three ranked outcomes, which seed the next Plan's.
- frontmatter `nextFloor` (optional): `journal` or a task wikilink, the Floor the user agreed for the next sprint.

The other sections (Evidence, Named patterns, Review, Changes proposed) are for people, not parsers.
