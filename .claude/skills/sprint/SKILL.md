---
name: sprint
description: >-
  Sprint planning and upkeep for this Stride vault: rolls the finished sprint over
  (each open ticket carried forward or sent to the backlog), writes the next sprint's
  Plan note from the Weekly Review's outcomes and agreed Floor, keeps the sprint board,
  adds tickets, and draws the burndown. Use for "plan next week", "start the new sprint",
  "roll the sprint over", "what's carrying over", "add a ticket", "put this in the
  sprint", "show the burndown", "how's the sprint tracking", choosing a Floor, or right
  after a Weekly Review. Also sets up the short starter sprint on Day 1.
---
<!-- stride:generated from .agents/skills/sprint. Do not edit here: edit the source, then run npm run sync-skills in .agents/. -->

# sprint

Sprints are short (one week by default) and run back to back. Each has a Plan note in `TaskNotes/Sprints/` with up to three ranked Weekly Outcomes, the Floor, the board and the burndown. The prefix, start day and length come from `.agents/config.json` (`sprint`). Speak as `roleNames.weekly` (default **manager**) when planning straight after a review, otherwise plainly; never in the first person.

## Rules

- **Nothing changes without a yes.** Every write command takes `--preview`. Show what it would do in plain words, write only after the user confirms.
- **Every open ticket gets a decision at rollover**: carry forward, or back to the backlog. Nothing rolls silently.
- **A ticket that has rolled twice** (`rollovers` ≥ 2) gets one honest question before it rolls again: split it, shrink it, or drop it?
- **Weekly Outcomes guide, they don't dictate.** At most three, ranked. Tickets serve them; not every ticket needs one.
- **The Floor is the bare minimum** that keeps the habit alive on the worst day. Change it only when the Review's `nextFloor` says so or the user asks.
- **No per-ticket schedules or due dates** unless the user brings one up. Membership in the sprint is the plan.

## The engine

Run from the vault root:

```
node .agents/skills/sprint/scripts/sprint.ts <command> [options]
```

| Command | Does |
|---|---|
| `status` | The current sprint (end, days left, open tickets with rollovers, Floor, whether a Review exists), the next sprint's id and dates, the last Review's Weekly Outcomes and `nextFloor`, and the backlog. Read only. |
| `rollover --from <id> --to <id> --json -` | `{"carry": [...], "backlog": [...]}`. Refuses until every open ticket is in one list. Carrying adds 1 to `rollovers`. |
| `plan --json - [--start YYYY-MM-DD] [--starter]` | `{"outcomes": [...], "floor": "journal" or "[[Task]]", "floorText"?: "…", "tasks"?: [...]}`. Writes the Plan note (and the board, the first time), and puts the listed tickets in the sprint. Defaults to the next sprint. |
| `assign --sprint <id> --json -` | A list of existing ticket names: puts them in that sprint. Leaves `rollovers` alone. |
| `add-task --json -` | `{"title", "priority"?, "epic"?, "estimate"? (minutes), "sprint"?, "floorEligible"?}`. Creates a ticket. |
| `floor-pool` | Floor candidates: tickets tagged `floor-eligible` and recently finished ones. Read only. |
| `burndown [--sprint <id>]` | Writes `<id> Burndown.svg` (tickets remaining per day against the ideal line) and one line of numbers under the Plan's `## Burndown`. |

Pass the user's words on stdin with a quoted heredoc (`--json - <<'EOF' … EOF`). A failure is `{ "ok": false, "code", "message", "hint", "details"? }`: say it plainly; run again only once the cause is fixed. If a command fails with "Cannot find package 'yaml'", offer to run `npm install` in `.agents/`, and run it after the user agrees.

## What to do

- **After a Weekly Review, or "plan next week":** follow [references/weekly-planning.md](references/weekly-planning.md): status, rollover, plan, burndown of the sprint just closed.
- **Day 1 (from onboarding):** follow [references/starter-sprint.md](references/starter-sprint.md).
- **"Put X in the sprint":** if the ticket exists (it's in `status`'s backlog, say), preview `assign --sprint <current id>`; confirm; write. If it doesn't, preview `add-task` with `"sprint"` set to the current id.
- **"Add a ticket":** preview `add-task` (with `"sprint"` if the user wants it this week), confirm, write. Link it to an epic when one obviously fits; otherwise it counts as the lowest tier, so mention that once.
- **"How's the sprint going?":** run `burndown` (it writes only the chart and the numbers line, so a preview isn't needed unless asked) and read the numbers back: done against the ideal line, and how much time went to Tier 1 work. The judgment belongs to the Weekly Review.
- **The board:** `Sprint board.base` is embedded in each Plan note and shows that sprint's tickets (Board and List views). Opened on its own it shows nothing; that's expected.

Sprint settings (`prefix`, `startDay`, `lengthWeeks`) aren't changed here: a new prefix would orphan the existing sprint ids. If the user wants a different start day or length, say so and suggest they change `.agents/config.json` between sprints.
