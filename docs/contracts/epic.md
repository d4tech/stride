# Contract: epics

An epic is a tiered body of work: a note in `<folders.projects>/` tagged `epic`. Tasks join an epic by linking it in their `projects:` list.

## Frontmatter

```yaml
title: Ship the payments migration
tags:
  - epic
tier: p0                      # p0 | p1 | p2 | p3; labels come from config `tiers`
progress_mode: advance        # advance | steady-state
pareto_trigger_k: 3           # advance only, optional: how many leading gates mark the 80% point
```

| Key | Required | Meaning |
|---|---|---|
| `title` | no | Display name. Defaults to the filename. Task links resolve by filename. |
| `tags` | yes | Must include `epic`. |
| `tier` | yes | Strategic tier. A task's tracked time counts toward its first linked epic's tier. |
| `progress_mode` | no | `advance`: progress is the `## Gates` checklist. `steady-state` (default): ongoing work; readers flag it as cooling after three sprints with nothing done. |
| `pareto_trigger_k` | no | For `advance`: the first k gates. Defaults to the number of gates. |

## Body

- `## Tier rationale`: why the epic sits at its tier, in the user's words. Written when the tier is set or changed (always with the user's confirmation).
- `## Gates` (`advance` only): a checklist, one gate per line, `- [ ] <gate>` or `- [x] <gate>`. Text after ` — ✓` on a gate line is an attestation stamp and is not part of the label.

## Tasks

A task note (tag `task`) links epics as wikilinks by filename:

```yaml
projects:
  - "[[Ship the payments migration]]"
```

Only the first link sets the tier for time counting.
