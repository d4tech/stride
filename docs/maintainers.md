# Maintaining Stride

Notes for whoever releases Stride. Users don't need any of this.

## The four gates

Every public Stride repo passes four gates before anything is pushed:

1. **Secret scan.** gitleaks runs on every commit (`.githooks/pre-commit`).
2. **Private-term blocklist.** `.githooks/pre-push` refuses a push if any file, commit message, author or diff contains a term from your private list. The list lives at `~/.config/stride/blocklist.txt` (or `$STRIDE_BLOCKLIST`), one term per line, and is **never committed**.
3. **Folder allowlist.** `.githooks/pre-commit` refuses any path not matched by `.githooks/allowlist.txt`.
4. **Sign-off.** The maintainer reads the diff and approves each release by hand.

Turn the hooks on in your kit clone once:

```sh
brew install gitleaks          # or your platform's package
git config core.hooksPath .githooks
mkdir -p ~/.config/stride && $EDITOR ~/.config/stride/blocklist.txt
```

In v1 there is no CI: the hooks are the gates. CI (gitleaks, the skills-mirror drift check, schema and fixture checks) arrives in v2.

## Before tagging a release

- [ ] `cd .agents && npm run sync-skills` (and `node scripts/sync-skills.ts --check` passes).
- [ ] `cd .agents && STRIDE_MAINTAINER=1 npm test` passes. The flag turns on the check that the shipped `.agents/config.json` still equals the defaults in code; it is off for users, whose config is theirs to change.
- [ ] A fresh clone's first commit contains no `Introspection/`, `.obsidian/` or `Cadence/time-cache.json`.
- [ ] The hand-run end-to-end pass on macOS with Claude Code (see the release checklist).
- [ ] Sign-off.

## Releasing from a live vault

If you use Stride yourself, your own vault is a kit user: its `upstream` push address is disabled (`git remote set-url --push upstream DISABLED`). Kit changes are made only in a separate kit clone with the hooks enabled.
