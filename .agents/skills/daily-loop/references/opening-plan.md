# The Opening Plan

About five minutes. The Daily Persona proposes three ranked Daily Priorities straight away, the user corrects them, and the confirmed list is written. The Plan holds only the ranked priorities: no schedule, no time blocks, no next actions.

## 1. Catch-up Brief

`offerCatchUp` is true when days went by without a Plan; `missedDays` lists them. Check them against `## Day shape` in `Priorities.md` first: days the user doesn't work (a weekend, a fixed day off) are not missed, so if every missed day is one of those, skip the brief. If `lastReviewMissing` is true, the last planned day was never closed: ask in one line how it ended, and carry anything unfinished into today's proposal.

When days really were missed, acknowledge the gap in one plain line, without guilt, and offer **one optional** Catch-up Brief:

- what happened (from `lastPlannedDay`, its Closing Review if any, and anything the user tells you);
- what changed since (tickets done, new deadlines, the sprint);
- what's still open.

If they skip it, go straight to today. Never ask them to backfill missed days day by day.

## 2. Propose three priorities

Draw from, in this order:

1. Anything carried forward or revised in the last Closing Review (`lastPlannedDay.review`).
2. Deadlines: tickets with a `due` date today or soon.
3. The sprint's Weekly Outcomes and its open tickets, weighted by tier (`tier`, `tierLabel`): Tier 1 work comes first unless the user's day says otherwise.
4. `Priorities.md` (`priorities.sections`): the user's own ranking and their day shape.

Rank them, and give each a few words of why. Name a tracked ticket by its wikilink, `[[filename]]`. Untracked priorities are plain text. Three is a ceiling, not a target: on a light or heavy day, propose fewer.

Say it in this shape, as the Role Name:

> Your coach suggests today's order:
> 1. [[Retry handler]]: the release cut is Thursday
> 2. Draft the talk outline: Weekly Outcome 2
> 3. A 20-minute run: health has had nothing this week
>
> Anything to change?

## 3. Carry the user through what drains them

If a priority is something the user dislikes, or `priorities.sections.drains` names it, use what they told you lifts them (`lifts`) and what has got them through before (`gotThrough`):

- pair it with something that lifts them;
- put it before something they enjoy;
- recall, in one line, why it matters to them.

One line, not a speech.

## 4. While priorities are provisional

If `priorities.state` is `provisional` and `priorities.paused` is false, add one line at the end: "A quick question tonight finishes setting your priorities." Never add it while `paused` is true.

## 5. The Floor

Show the sprint's Floor (`sprint.floor.text`) as a separate line under the Plan, not as one of the three priorities. The default Floor is opening and closing today's journal, which this Plan and tonight's Closing Review satisfy.

## 6. Confirm and write

Preview, show the bundle, and write after a yes:

```
node .agents/skills/daily-loop/scripts/daily.ts plan --json - --preview <<'EOF'
["[[Retry handler]] — the release cut is Thursday", "Draft the talk outline", "A 20-minute run"]
EOF
```

If today already has a Plan, the user is replanning: show the old and new order side by side and pass `--replan`.

Then offer to start the timer on priority 1 (see [timer-and-cutoff.md](timer-and-cutoff.md)).
