# Stride

Stride is a Second Brain Starter Kit that turns your Obsidian vault into a second brain, and your Claude Code or Codex into two people in your corner: one who walks through each day with you, and one who reviews your week. It helps you plan, keeps your time, notices when you drift, and helps you build the growth habits you choose, holding you, kindly, to what you said mattered.

`Obsidian` · `Claude Code / Codex` · `local-first` · `MIT`

## A day with Stride

Not three check-ins: one conversation that runs alongside your day.

<!-- TODO(build ticket 11): Sam's day as a timeline (Sam only; doubles as the video script). -->

▶ <!-- TODO: YouTube link --> Watch that day in Sam's vault (3 minutes)

👉 **See it lived in:** <!-- TODO: link --> `stride-demo`, Sam's fictional vault after a month.

## Who's in your corner

**Coach · every day.** Your coach is with you through the day: plans three outcomes against what matters to you, keeps your timer and sprint, notices when you drift and makes the next step smaller, and helps you through the work you'd rather avoid and the habits you're building.

**Manager · every week.** Once a week your manager looks at your effort across everything, says honestly what's working and what's slipping, and brings a plan for next week to confirm.

Meet your coach and manager, or rename them on day one: manager & director, chief of staff & director, or chief of staff & manager.

Already use Slack, email, a calendar or Jira? If your Claude Code or Codex is connected to them, your coach uses them to keep you in the loop. Stride asks about them on day one.

**Nothing changes without your yes.**

## Get started (about 10 minutes)

You need Obsidian, Node 22.18 or newer, and Claude Code or Codex.

```sh
git clone https://github.com/<owner>/stride.git my-vault
cd my-vault && git remote rename origin upstream
```

1. Open the folder as a vault in Obsidian.
2. Install these community plugins: **TaskNotes**, **Cadence** (through BRAT until the directory approves it), and **Claude Sidebar** or **Codex Panel**.
3. Open the agent panel and say **hello**.

Day 1 is a light ten-minute conversation. The deeper "what matters to you" questions are spread across your first week.

### Keeping up to date

Say **"update the kit"**. Your agent fetches the latest Stride, tells you what changed, and merges only after you confirm. Your notes, priorities and config are yours and are never overwritten. Put your own rules in `AGENTS.local.md`; it wins over `AGENTS.md` wherever they disagree.

## Vault layout

| Folder | What lives there |
|---|---|
| [`Journal/`](Journal/README.md) | One note per day: plan, time log, closing review |
| [`TaskNotes/Tasks/`](TaskNotes/Tasks/README.md) | Your tickets |
| [`TaskNotes/Sprints/`](TaskNotes/Sprints/README.md) | Weekly sprint plans and reviews |
| [`Projects/`](Projects/README.md) | Epics, each with a tier |
| [`Tracks/`](Tracks/README.md) | What you're learning |
| `Priorities.md` | Your season and priorities, written with you on day one |

## How it's built

Plain Markdown files are the contract. Four agent skills (`introspection`, `daily-loop`, `weekly-review`, `sprint`) read and write them, Cadence tracks time, and TaskNotes holds tickets. Your agent, your subscription: nothing hosted. The file formats are in [`docs/contracts/`](docs/contracts/README.md).

The Floor, the smallest task that keeps a habit alive, is always something you can do. Small, guaranteed wins are the point: see Maier & Seligman (2016), "Learned helplessness at fifty", and Rosenbaum & Ben-Ari (1985) on learned resourcefulness.

## Why I built this

<!-- TODO(maintainer): one paragraph, freshly written, in your own words. -->

## Privacy, status and support

Nothing leaves your machine except your own agent's calls. No telemetry, no account, no server.

Tested on macOS with Claude Code. Linux, Windows and Codex should work but aren't tested yet.

Stride is maintained by one person on a best-effort basis, with no guaranteed response time. Report bugs and ideas in GitHub Issues, and please never paste your notes there.

This is a productivity tool, not therapy. If you're struggling, call your local emergency number, 988 in the US, or find a line at findahelpline.com.
