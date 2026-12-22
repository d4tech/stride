# The starter sprint (Day 1)

A new user's first sprint runs from today to the day before the next start day (at least three days, so a late-week start runs on into the following week). It ends at the first Weekly Review.

- **At most three tickets** in `plan`, plus the Floor. The aim is a first small win, not a full week. Add more only if the user explicitly asks to put their whole week in: then `assign --sprint <starter id>` (or `add-task` with `"sprint"`) after the plan is written.
- **Floor:** the journal Floor ("Open and close the day's journal."). It graduates at a later Weekly Review, never on Day 1.
- **Outcomes:** one to three, in the user's words, from what they said matters this week. Provisional, like the priorities.
- **Tickets:** create any that don't exist with `add-task` (no epic yet: epics are proposed at the first Weekly Review), then plan:

```
node .agents/skills/sprint/scripts/sprint.ts plan --starter --json - --preview <<'EOF'
{"outcomes": ["Get the grant draft to a first full version"], "floor": "journal", "tasks": ["Draft grant budget section"]}
EOF
```

Show the preview (it says the end date), confirm, write. The first `plan` also writes `Sprint board.base`.

Tell the user, in one line, when the first Weekly Review falls (the starter's last day) and that the regular sprints begin after it.
