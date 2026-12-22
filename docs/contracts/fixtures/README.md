# Contract fixture

A minimal vault for one day, 2026-01-06, and the totals every reader must compute from it ([`expected.json`](expected.json)). All names are invented.

It exercises: every duration form (including `~` on minutes), an unparseable duration, an indented sub-bullet (ignored), a missing duration, an unknown category (counted as `other`), a productive key in the Time log (counted as `other`), a task linked to an epic (time goes to the epic's tier), a task with no epic (time goes to `p3`), an unfinished timer entry (ignored), a timer left running over 12 hours (ignored), and a line after the next heading (outside the section).
