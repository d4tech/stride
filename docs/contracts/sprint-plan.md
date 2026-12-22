# Contract: the sprint Plan note

## Sprint id

`<sprint.prefix>-yyyymmdd`, where the date is the sprint's first day (a `sprint.startDay`). With the default prefix: `Sprint-20260105`.

## Plan note

- Path: `<folders.sprints>/<sprint id> Plan.md`, for example `TaskNotes/Sprints/Sprint-20260105 Plan.md`.
- The **current sprint** is the Plan note whose id sorts highest among those whose date is on or before today. Days before its start date are closed; readers may cache their totals.
- Frontmatter:

```yaml
sprint: Sprint-20260105
start: 2026-01-05
end: 2026-01-11
floor: journal                # optional: journal (the default) or a task wikilink, e.g. "[[Read a chapter]]"
tags:
  - sprint-plan
```

- Headings readers may rely on:
  - `## Weekly Outcomes`: a numbered list of up to three ranked outcomes for the sprint.
  - `## Floor`: one line naming the Floor (the bare-minimum task that keeps a habit alive), in words.
- The `floor` key says what the Floor is for readers: `journal` (open and close the day's journal; met when the day's Plan and Closing Review both have a priority line, see [Journal](journal.md)) or a wikilink to a task. Missing means `journal`. A new user's first sprints use the journal Floor until a Weekly Review proposes graduating it and the user confirms.
  - `## Board`: free-form (an embedded TaskNotes view or a list). Not parsed.

## Task membership

A task belongs to a sprint through its frontmatter:

```yaml
sprint: Sprint-20260105
```

A plain string, not a link. Rolling a task over rewrites this field to the new id and adds 1 to the task's `rollovers` (a whole number, absent means 0). A task tagged `floor-eligible` may be picked as a Floor.

Readers also use TaskNotes' own `timeEstimate` (whole minutes) to compare an estimate with tracked time.
