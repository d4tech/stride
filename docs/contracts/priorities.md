# Contract: `Priorities.md`

The Priorities Profile, at the vault root: the user's own statement of what matters. `introspection` writes it, always as a diff the user confirms. The user may edit it by hand at any time. Every skill ranks against it.

## Frontmatter

| Key | Values | Meaning |
|---|---|---|
| `stride` | `stub` \| `provisional` \| `set` | `stub`: not onboarded; run introspection's Day 1 before planning. `provisional`: Day 1 is done, the deeper questions are still being gathered (week one). `set`: confirmed at a Weekly Review. Missing or unknown means `set`. |
| `introspectionPausedUntil` | `YYYY-MM-DD` | Optional. Set when introspection stopped for the user's wellbeing. Until this date no skill asks introspection questions or mentions introspection. After it, at most one gentle "whenever you're ready", never repeated. |

## Sections

Readers look for these headings and tolerate any of them being missing or empty:

- `## Your season`: one or two sentences: role, current aim, main constraint.
- `## Priorities`: ranked life priorities, in the user's words.
- `## Tiers`: what Tier 1 to Tier 4 mean for this user (the labels themselves are in config `tiers`).
- `## Day shape`: when the day starts and ends, the deep-work window, fixed commitments.
- `## What lifts you`, `## What drains you`, `## What's got you through before`: in the user's words. The Daily Persona uses them to carry the user through a task they dislike: pair it with something that lifts them, put it before something they enjoy, and recall why it matters.

Anything else in the note is the user's and is left alone.
