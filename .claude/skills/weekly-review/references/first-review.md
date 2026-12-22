# The first Weekly Review

The first review (`firstReview: true`) does four extra things, after the ordinary review and before the Weekly Outcomes. Each is its own confirmed change; the user can take any of them and skip the rest.

## 1. Confirm priorities: the bull's-eye

If `priorities.state` is `provisional` and introspection isn't paused, hand this part to the `introspection` skill's bull's-eye step: it turns what was gathered during the week (the Closing Review questions and the days themselves) into ranked priorities and a firmer season, shown as a diff of `Priorities.md`. Only `introspection` writes `Priorities.md`; once the user confirms, priorities stop being provisional. Then come back here and finish the review.

If introspection is paused (`introspectionPausedUntil` is in the future), skip this step without comment. Priorities stay provisional and usable.

## 2. Propose the first epics

Day 1 created no epics. From the week's tickets and the confirmed priorities, propose one to three epics: a name, a tier (`p0`–`p3`, shown with its label from config `tiers`), whether it moves through gates (`advance`) or is ongoing (`steady-state`), and one sentence of tier rationale in the user's words. For each confirmed epic:

```
node .agents/skills/weekly-review/scripts/weekly.ts epic --name "Ship the beta" --tier p0 --mode advance --json - --preview <<'EOF'
{"rationale": "It decides whether the side project becomes income.", "gates": ["Private beta with five users", "Public launch"]}
EOF
```

Offer to link the week's tickets to their epics afterwards, one confirmed bundle per epic: `link --name "Ship the beta" --json -` with a list of ticket names on stdin. The epic becomes each ticket's first link, so its time counts toward that tier.

## 3. Propose the daily bar and weekly targets

Kit defaults stay in place until now. With a week of real data in `totals`:

- **Daily productive bar** (`goals.dailyProductiveHours`): propose something a little above the typical day (`dailyAverageProductive`, and how many days reached the current bar), not an aspiration. Round to the half hour.
- **Weekly targets** (`goals.weeklyHours`): one or two categories the user cares about (from their priorities), set near what they actually did plus a small stretch.

```
node .agents/skills/weekly-review/scripts/weekly.ts config --json - --preview <<'EOF'
{"goals": {"dailyProductiveHours": 3, "weeklyHours": {"health": 3}}}
EOF
```

Show the before and after from the preview. Cadence picks up the change by itself.

## 4. The Floor

Keep the journal Floor for now unless the user asks for more. It graduates at a later review, by the rule in [review-method.md](review-method.md).
