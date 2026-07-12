# Todo: X Bookmarks → Obsidian Sync

Detailed criteria per task: see `tasks/plan.md`.

## Phase 1: Deterministic Foundation
- [x] Task 1: Project scaffold (pinned deps, strict tsconfig, config.json, gitignore) — S
- [x] Task 2: State module (`synced.json`, atomic, corruption-safe) — S
- [x] Task 3: Note writer (types, frontmatter w/ `x_id`, threads, slugs, golden tests) — M
- [x] **Checkpoint 1:** 52 tests green; sample note verified via CLI smoke test
      (open one in Obsidian after setting vaultPath to confirm rendering)

## Phase 2: Capture Path
- [x] Task 4: Sync processor (pending JSON → notes, idempotent, crash-safe) — M
- [x] Task 5: Login script (headed, persistent `profile/`) — code done;
      ⏳ live: run `npm run login` on the dedicated machine
- [x] Task 6: Fetch script (GraphQL intercept, early-stop @3 known, exit codes) — code done;
      exit-code 2 path verified live (no session); ⏳ live: `npm run fetch -- --limit 3` after login
- [x] Task 7: Media downloads (assets/, graceful failure) — S
- [ ] **Checkpoint 2:** live bookmark → note in real vault; immediate refetch = `0 new`
      ⚠ needs vaultPath in config.json + `npm run login`

## Phase 3: Intelligence & Operations
- [x] Task 8: Skill (`.claude/skills/sync-x-bookmarks/SKILL.md`) — enrichment, verify counts,
      self-repair protocol, login alerts, backfill procedure; ⏳ live: `claude -p "/sync-x-bookmarks"`
- [x] Task 9: Wrapper + launchd installer (gated `claude -p`, logs, reboot-safe) — code done;
      ⏳ live: `npm run service:install` after Checkpoint 2 passes
- [x] Task 10: `state:rebuild` from vault frontmatter — code done;
      ⏳ recovery drill after real notes exist
- [x] Task 11: Backfill mode (`--no-stop --paced`, batched via skill) — code done;
      ⏳ live: run once, attended
- [ ] **Checkpoint 3:** backfill complete; 7-day unattended soak; 20-note quality sample

## Remaining inputs / live steps (in order)
1. Set `vaultPath` in `config.json` (absolute path to the Obsidian vault)
2. `npm run login` on the dedicated machine
3. `npm run fetch -- --limit 3 && npm run sync:process` → check notes in Obsidian (Checkpoint 2)
4. `claude -p "/sync-x-bookmarks"` → verify enrichment
5. `npm run service:install` → watch `logs/sync.log`
6. Backfill: `claude -p "/sync-x-bookmarks backfill the full bookmark history"`
