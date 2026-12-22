# The timer and the hard stop

## Timer

The timer is TaskNotes' Pomodoro, driven through its local HTTP API. Starting it on a ticket also starts time tracking on that ticket; stopping it, even early, saves the time on the ticket.

```
daily.ts timer start "<task>" [--minutes N]
daily.ts timer stop | pause | resume | status
daily.ts timer reset "<task>" [--minutes N]
```

The user rarely says "timer". Read it from what they're doing:

- **start**: when they say they're starting on a ticket ("starting on the retry handler"). After the Opening Plan, offer it on priority 1. Saying they're starting is the consent; no preview needed.
- **reset**: "I've been drifting, please reset my timer" means stop the current session (its time is kept), log the drift if they want (see [logging.md](logging.md)), then start fresh on the ticket.
- **stop**: before `done`, before logging an Interruption, and at the end of the day. If nothing is running, that's fine.
- **status**: at midday, or when asked.

`start` won't replace an existing session, paused or not (`timer_already_active`). Ask whether to stop it first, or use `reset`.

### When it fails

Tell the user the message and the hint in plain words. Run the command again only once the cause is fixed.

- `obsidian_unreachable`: Obsidian is closed or its HTTP API is off. Offer to record the time afterwards with `logtime <task> --start HH:MM --end HH:MM`.
- `api_disabled`, `api_no_token`, `tasknotes_not_found`: one-time setup. In Obsidian, open Settings → TaskNotes → HTTP API, turn it on and set an auth token. Until then, use `logtime`.
- `api_unauthorized`: the token changed; reloading Obsidian usually fixes it.
- `timer_unconfirmed`: TaskNotes accepted the change but its state doesn't show it. Ask the user to check the timer in Obsidian.

Never ask the user for the token, and never read, print or repeat it.

## Hard stop (cutoff)

A time the user has to finish by ("I need to leave by 4", "out at five today") becomes today's cutoff. Cadence counts down to it.

```
daily.ts cutoff 15:30 [--label "pickup"]
daily.ts cutoff +15          # "give me 15 more minutes"
daily.ts cutoff -10
daily.ts cutoff --clear
```

- The script takes 24-hour time only. Decide AM or PM from what the user is doing (school pickup at "3" is 15:00, not 03:00), and read the time back in the preview.
- A nudge (`+N`, `-N`) moves the stop and keeps when it was set; a new time starts over.
- Never invent a hard stop the user didn't name.
- Clear it if they say they're staying on, or leave it: it lives in today's journal and doesn't carry to tomorrow.
