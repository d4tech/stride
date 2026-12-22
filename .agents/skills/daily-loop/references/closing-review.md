# The Closing Review

About five minutes, run after `timer stop` and `gather --for end`.

## 1. Each priority

Go through today's Plan (`today.plan`) in order. For each priority, ask or confirm:

- **Outcome:** `done`, `partial` or `not started`.
- **Why**, in a few of the user's words.
- **Next**, for anything not done: `carry forward` (it's on tomorrow's list), `revise` (change its scope), `delegate`, `defer` (later, not tomorrow), or `drop`. A done priority has no next step.

Propose what the evidence suggests (timer time on the ticket, Time log entries, what they told you during the day) and let them correct it. If a priority has now been carried forward twice in a row, name that plainly and suggest revising or dropping it; don't lecture.

Mark finished tickets done as part of the same bundle (`done <task>`).

If there was no Plan today, skip this step: the review records only what the user wants to say, and the journal Floor is not met.

## 2. The Interruption question

Every day, flatly, the same words: **"Any Interruption today you haven't logged?"** No reaction to the answer, no follow-up beyond what's needed to log it. If yes, log each one (see [logging.md](logging.md)) before writing the review.

## 3. The Floor

- **Journal Floor** (`floorStatus.kind: "journal"`, the default): writing this review meets it if today had a Plan. Nothing to ask.
- **Task Floor:** ask "Did you get to the Floor?" and record the answer with a note either way: `--floor-met yes --floor-note "what was done"` or `--floor-met no --floor-note "why not"`. State it as a fact. Never soften it ("no pressure", "only if you can") and never scold.

## 4. Confirm and write

Preview the whole review as one bundle:

```
node .agents/skills/daily-loop/scripts/daily.ts review --json - --preview <<'EOF'
[
  {"priority": "[[Retry handler]]", "outcome": "done", "reason": "merged after review"},
  {"priority": "Draft the talk outline", "outcome": "partial", "reason": "the alert took the afternoon", "next": "carry forward"}
]
EOF
```

Show it plainly, write after a yes.

## 5. Close warmly, then one optional question

Two or three lines: what got done, what the day cost and why, said kindly. Then:

- If `closingQuestion.ask` is true and `closingQuestion.file` is set, read that file and follow it: it says how to choose one optional question (two or three minutes, easy to skip) and where the answer is kept. If the user skips it, that's fine; say so lightly.
- If `closingQuestion.ask` is false, or there's no file, ask nothing more.

If the user is clearly tired or the day was hard, skip the question without comment.
