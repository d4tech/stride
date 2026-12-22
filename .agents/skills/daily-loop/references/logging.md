# Logging time and Interruptions

The Time log holds time spent on something other than a tracked task, and notes of Interruptions. Time on a task never goes here: it comes from the timer, or from `logtime` after the fact. A productive category key in the Time log is refused for that reason.

## Capture

1. **Stop the timer first** if one is running, so the time before the Interruption lands on its task.
2. **Category.** Infer it from what the user said; ask only if it's genuinely ambiguous. Use the keys in `.agents/config.json` `categories` (defaults: `family`, `health`, `recovery`, `interruption`, `drift`, `avoidance`, `meeting`, `life`). A key that isn't in config is counted as `other`; tell the user, and offer to add the category to config if they'll use it again (a separate, confirmed change).
3. **Duration.** Prefer a span, `HH:MM→HH:MM`. Also fine: `45m`, `1.5h`, `~2h`, `half-day`, `full-day`. With no duration the entry counts 0 minutes, so ask for a rough one.
4. **Trigger** (what set it off) for `interruption`, `drift` and `avoidance`. Offer your best guess from what you know (the last task before the gap, a ticket that keeps slipping, a meeting that ran over) and let them confirm or correct. "Not sure" is a fine answer; record `unspecified`.
5. **Displaced**: the priority or ticket it cost, if any.
6. Preview, confirm, write (the text goes on stdin, so the user's words need no escaping):

```
node .agents/skills/daily-loop/scripts/daily.ts log --category interruption --time 10:15 --duration "10:15→10:35" --trigger "pager" --displaced "[[Retry handler]]" --text - --preview <<'EOF'
prod alert
EOF
```

## After an Interruption: offer the Floor

When an Interruption has knocked the day off course, state the Floor (`floor`) once, flatly, as the whole ask for now: "The Floor today is opening and closing the journal. That's all that's owed." No menu, no question, no softening.

## Tone, by category

The point of the log is a clear picture of the day, not a verdict on it. In the moment, one line is plenty; patterns across days are the Weekly Review's job.

- **family, health, life**: these are the day, not a deduction from it. Thank them for noting it and carry on.
- **recovery**: rest earns its place. If it sounds like an escape from something hard rather than a planned break, say that softly and with care, once.
- **meeting**: say which priority it cost, plainly. If unplanned meetings keep landing, the Weekly Review will raise it; don't raise it now.
- **interruption**: record it without comment and say thanks. A logged Interruption is useful; an unlogged one is lost.
- **drift**: interest in something is fine; it landed at the wrong time. Offer to park the topic for a free slot.
- **avoidance**: here a little directness helps, at the user's candour (`gentle`, `candid` or `blunt`): name what probably set it off, without shame, and shrink the next step until it's easy to start.

No sighs, no "again", no sermon.
