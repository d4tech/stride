# How to read the week

The factsheet's numbers are reliable; what they mean is not obvious. Treat every flag as a question to answer from the record, then judge.

## Flags are questions

For each flagged ticket, open the ticket note and read its body, and read the journal days around it, before saying anything critical.

- **`done-untracked`**: the timer wasn't used. Deciding, reading and writing often happen off the timer. It's a measurement gap, not evidence the work didn't happen.
- **`untouched-on-timer`**: same caution. Check the Closing Reviews and the ticket body for work done without the timer.
- **`rolled-repeatedly`**: a ticket moved on two or more times. Was it put off on purpose (waiting on someone, deliberately sequenced later) or quietly avoided? The ticket note or the journal usually says. If it's too big, propose splitting it.
- **`over-estimate`**: tracked time ran well past the estimate. Worth naming as a planning point (for the Daily Persona), rarely as a criticism of the user.
- **`tier1-open`**: Tier 1 work not finished. Weigh it against what the epic's next gate needs (`gates.next`).
- **`no-epic`**: a ticket with no epic counts as Tier 4. Usually a planning gap: suggest linking it.

If the record doesn't say why, **ask the user** one short question before writing a critical call on it. A correct gentle call is worth more than a sharp wrong one.

## Interruption episodes

`episodes` groups days mechanically: an Interruption opens a span, following days with only drift, avoidance or recovery entries attach to it, and each day is labelled `shrunk` (some productive time) or `zeroed` (none). In the review:

- write **one line per episode** instead of a day-by-day critique of those days: the span, the trigger, the Floor status on those days, and what it displaced;
- the `shrunk` and `zeroed` labels are context, not a verdict;
- judge whether the response was reasonable, not whether the Interruption should have happened.

Days outside any episode are reviewed normally.

## The Floor

- Show how many days the Floor was met (`floor.daysMet`, `daysNotMet`, `daysUnrecorded`).
- A day marked **not met with a reason** is an honest record: read the reason and judge it plainly, as you would any other call.
- Days **unrecorded** are a process gap for the Daily Persona (the Closing Review didn't happen or didn't ask), not a verdict on the user.
- **Graduating the Floor.** The journal Floor stays until a review proposes something more and the user agrees. Propose it only when the journal Floor was met on most days for at least a full sprint, and suggest a small, always-doable task that fits the user's season (a short practice rep, a paragraph, a few minutes on Tier 1 work). Record a confirmed change as `nextFloor`.

## Repeated carry-forwards

A priority carried forward on two or more days (`repeatedCarryForwards`) gets named: plainly, once, with the dates. Suggest revising it, splitting it or dropping it. Don't speculate about why if the user hasn't said.

## Candour

- **gentle**: lead with what went well; name a pattern as an observation and a question ("Ship beta moved twice. Is it too big?").
- **candid** (default): name the pattern directly and kindly, with the evidence, and a smaller next step.
- **blunt**: short and unsoftened ("Ship beta rolled twice and Tier 1 didn't move. Cut it in half or drop it."), still fair and still cited.

Whatever the setting: no contempt, no catastrophising, no guessing at motives.

## The verdict

One or two sentences, Tier 1 first: did the week move what matters most? Then the two or three things to change. A week can be good with few tickets done, and weak with many.
