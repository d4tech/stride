# Weekly sprint planning

About ten minutes, usually straight after the Weekly Review.

## 1. Read the state

Run `status`. Note:

- `current`: the sprint ending (or ended) and its open tickets with their `rollovers`;
- `next`: the id and dates of the sprint to plan;
- `lastReview`: the Weekly Outcomes and `nextFloor` just agreed. If `current.reviewWritten` is false, offer the `weekly-review` skill first; planning without a review is allowed if the user wants it, but say what's missing;
- `backlog`: open tickets in no sprint.

If `next.planExists` is true, the next sprint is already planned: show it and ask what the user wants to change instead of planning again.

## 2. Close the old sprint's chart

Run `burndown --sprint <current.id>` **before** rolling over, so the closed sprint's Plan keeps its final chart and numbers. After rollover its unfinished tickets belong to other sprints and the chart would wrongly show everything done.

## 3. Roll over

Go through the open tickets with the user, in tier order. For each: carry forward or back to the backlog? Suggest, don't decide:

- carry what still serves a Weekly Outcome;
- send back what no longer matters this week;
- for a ticket at `rollovers` ≥ 2, ask once whether to split, shrink or drop it. Splitting means `add-task` for the pieces (into the next sprint) and sending the original to the backlog or marking it done in Obsidian.

Then preview the whole decision in one bundle:

```
node .agents/skills/sprint/scripts/sprint.ts rollover --from Sprint-20260105 --to Sprint-20260112 --json - --preview <<'EOF'
{"carry": ["Ship beta"], "backlog": ["Tidy the garage"]}
EOF
```

A `rollover_incomplete` error lists the tickets still undecided in `details.unassigned`: ask about those.

## 4. Write the Plan

- **Outcomes:** start from `lastReview.outcomes`. The user may reword or reorder them; keep at most three.
- **Floor:** `lastReview.nextFloor` if present, otherwise the current Floor (`current.floor`). `floorText` is the line in words the user will see each day ("Read one page of the book."). For a new task Floor, `floor-pool` lists candidates.
- **Tickets:** the carried ones are already in. Offer backlog tickets that serve an outcome (list them in `tasks`), and new ones (`add-task` with `"sprint"` set to the new id). Keep the load honest: compare with what got done last sprint (`status` shows `current.doneCount`).

```
node .agents/skills/sprint/scripts/sprint.ts plan --json - --preview <<'EOF'
{"outcomes": ["Private beta live", "Two chapters drafted"], "floor": "journal", "tasks": ["Invite beta users"]}
EOF
```

Show the Plan text from the preview, confirm, write.

Then hand back: the new sprint starts on `next.start`; the Daily Persona picks it up in the next Opening Plan.
