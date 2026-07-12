# Implementation Plan: X Bookmarks → Obsidian Sync

Source spec: `SPEC.md` (v1 scope: Playwright capture, one rich note per bookmark,
summaries + auto-tags, launchd headless scheduling with Claude usage gate).

## Overview

Build the deterministic pipeline first (state → note rendering → sync processor), then
the browser capture path (login → fetch), then the intelligence and operations layer
(skill, launchd service, backfill). Every phase ends with the system in a working,
testable state. All development happens against fixtures and a scratch vault folder;
the real vault is only wired in at Checkpoint 2.

## Architecture Decisions (from SPEC.md, binding)

- Tweet status ID is the dedupe primary key; `state/synced.json` is the fast lookup,
  note frontmatter (`x_id`) is the rebuildable backup.
- Write ordering: note (atomic) → state (atomic). Idempotent re-runs.
- Fetch early-stop: paginate from top, stop after 3 consecutive known IDs.
- launchd runs a shell wrapper; `claude -p` is spawned only when `out/pending/` is non-empty.
- TypeScript strict, Node LTS, exact-pinned deps, Playwright pinned.
- Deterministic code does everything repeatable; Claude only judges (summary, tags,
  self-repair, alerts).

## Dependency Graph

```
Task 1 scaffold (config, tsconfig, vitest, eslint, gitignore)
  ├── Task 2 state module ────────────┐
  ├── Task 3 note writer ─────────────┤
  │                                   ├── Task 4 sync processor (pending JSON → notes)
  │                                   │       └── Task 7 media downloads
  ├── Task 5 login script (profile)   │
  │       └── Task 6 fetch script ────┘   (fetch needs state for early-stop)
  │
  ├── Task 8 skill (needs 4+6 working end-to-end)
  ├── Task 9 wrapper + launchd (needs 6+8)
  ├── Task 10 state:rebuild (needs 3's frontmatter schema)
  └── Task 11 backfill mode (needs 6, runs last)
```

---

## Phase 1: Deterministic Foundation

### Task 1: Project scaffold

**Description:** Initialize the repo: `package.json` (Node LTS engines field, exact-pinned
deps: typescript, vitest, eslint, playwright, yaml), strict `tsconfig.json`, `config.json`
(vaultPath, folderName `X Bookmarks`, syncIntervalMinutes 30, mediaMode `thumbnail`),
`.gitignore` (`profile/`, `out/`, `logs/`, `node_modules/`), directory skeleton, git init.

**Acceptance criteria:**
- [ ] `npm run typecheck`, `npm test`, `npm run lint` all run and pass (empty suites OK)
- [ ] `config.json` loads through a typed `src/config.ts` with clear error if vaultPath missing
- [ ] `git status` shows no secrets/artifacts trackable (profile/, out/, logs/ ignored)

**Verification:** run the three commands; `node -e` load of config module.
**Dependencies:** None. **Files:** ~6 config files + `src/config.ts`. **Size:** S

### Task 2: State module

**Description:** `src/state.ts` — load/create `state/synced.json`, `has(id)`, `add(ids)`,
atomic persist (temp file + rename), corruption detection (parse failure → clear error,
never silent reset).

**Acceptance criteria:**
- [ ] Re-running add with same IDs is a no-op; state survives process kill mid-write
- [ ] Corrupt JSON throws with actionable message (points to `state:rebuild`)

**Verification:** `npm test -- state` — unit tests incl. atomicity (write to temp dir, simulate partial write).
**Dependencies:** Task 1. **Files:** `src/state.ts`, `tests/state.test.ts`. **Size:** S

### Task 3: Note writer

**Description:** `src/note-writer.ts` — `Bookmark`/`Enrichment` types, `renderNote()`,
frontmatter (author, date, url, tags, `x_id`, synced), summary callout, thread unrolling
in body, media embeds (`![[assets/<id>_n.jpg]]`), filename slugging
(`YYYY-MM-DD <author> <slug>.md`, filesystem-safe, collision-suffixed).

**Acceptance criteria:**
- [ ] Golden-file snapshots for: plain tweet, thread, tweet with media, quote tweet
- [ ] Frontmatter survives hostile text: quotes, newlines, emoji, `---`, YAML-significant chars
- [ ] Slugs are deterministic, ≤ 80 chars, unique via suffix on collision

**Verification:** `npm test -- note-writer` with golden fixtures in `tests/fixtures/`.
**Dependencies:** Task 1. **Files:** `src/note-writer.ts`, `src/slug.ts`, tests + fixtures. **Size:** M

### Checkpoint 1: Foundation
- [ ] typecheck + lint + tests green
- [ ] Rendered sample note opens correctly in Obsidian (manual: paste into scratch vault)

---

## Phase 2: Capture Path (fixture-first, then live)

### Task 4: Sync processor

**Description:** `src/sync.ts` + CLI entry — consume `out/pending/*.json`, for each
bookmark: skip if in state, skip-and-backfill-state if a note with that `x_id` already
exists (crash recovery), else render → atomic write to vault folder → add to state →
delete pending file. `npm run sync:process`. Prints summary line (`written/skipped/failed`).

**Acceptance criteria:**
- [ ] Idempotent: second run over same pending set writes 0 files
- [ ] Kill mid-run + re-run: no duplicates, no lost bookmarks (test simulates)
- [ ] Never overwrites an existing note file

**Verification:** `npm test -- sync` against temp vault dir; manual run with fixture pending JSON.
**Dependencies:** Tasks 2, 3. **Files:** `src/sync.ts`, `scripts/sync-process.ts`, tests. **Size:** M

### Task 5: Login script

**Description:** `scripts/login.ts` — headed Chromium with persistent context in
`profile/`; navigates to x.com/login, waits until logged-in state detected, confirms and
exits. `npm run login`.

**Acceptance criteria:**
- [ ] After login, `profile/` persists a session that survives relaunch
- [ ] Script detects and reports already-logged-in state

**Verification:** manual — run it, log in, re-run shows "already logged in".
**Dependencies:** Task 1. **Files:** `scripts/login.ts`, `src/browser.ts` (shared launch opts). **Size:** S

### Task 6: Fetch script

**Description:** `scripts/fetch-bookmarks.ts` — open x.com/i/bookmarks with the
persistent profile, extract bookmarks (prefer intercepting X's GraphQL `Bookmarks`
responses over DOM scraping — more stable), map to `Bookmark` JSON, early-stop after
3 consecutive known IDs, write to `out/pending/`, exit codes: 0 = ran (prints `N new`),
distinct codes for `login-required` and `scrape-failure` (the skill keys off these).
Flags: `--limit N`, `--no-stop` (for backfill). Parser isolated in `src/extract.ts`,
tested against saved GraphQL response fixtures.

**Acceptance criteria:**
- [ ] Parser fixtures cover: plain tweet, thread, media tweet, deleted/withheld tweet
- [ ] Early-stop verified in unit test (mock ID stream + state)
- [ ] `login-required` detected and reported via dedicated exit code, not a crash

**Verification:** `npm test -- extract`; manual live smoke: `npm run fetch -- --limit 3`.
**Dependencies:** Tasks 2, 5. **Files:** `scripts/fetch-bookmarks.ts`, `src/extract.ts`, tests + fixtures. **Size:** M

### Task 7: Media downloads

**Description:** `src/media.ts` — download image/thumbnail URLs from pending bookmarks
into `<vault>/X Bookmarks/assets/` named `<id>_<n>.<ext>`; integrate into sync processor;
failures degrade gracefully (note still written, remote URL kept as fallback).

**Acceptance criteria:**
- [ ] Existing asset files are never re-downloaded or overwritten
- [ ] Download failure ≠ sync failure; note records original URL

**Verification:** `npm test -- media` (mock fetch); manual run with a real media bookmark.
**Dependencies:** Task 4. **Files:** `src/media.ts`, `src/sync.ts` (edit), tests. **Size:** S

### Checkpoint 2: End-to-end capture ⚠ requires real vault path in config.json
- [ ] Live flow: bookmark a tweet → `npm run fetch` → `npm run sync:process` → correct
      note + assets appear in the vault, visible in Obsidian
- [ ] Repeat fetch immediately: `0 new`
- [ ] Human reviews note format in Obsidian before enrichment work begins

---

## Phase 3: Intelligence & Operations

### Task 8: The skill

**Description:** `.claude/skills/sync-x-bookmarks/SKILL.md` — orchestration: run fetch →
if pending, scan vault tag vocabulary → for each pending bookmark produce summary + ≤4
tags → hand enrichment to sync processor (enrichment JSON alongside pending JSON) →
verify counts (written == fetched) → report. Encodes self-repair protocol (diagnose,
patch only selectors/waits w/o asking, `_system/` note documenting fix) and
`login-required` alert-note path. Skill never hand-formats notes.

**Acceptance criteria:**
- [ ] `claude -p "/sync-x-bookmarks"` completes a real sync with summaries + vault-vocab tags
- [ ] With nothing pending, run ends in one short turn (fetch says 0, skill stops)
- [ ] Simulated `login-required` exit code produces alert note in `_system/`, no patching

**Verification:** three manual headless runs covering the above; inspect notes.
**Dependencies:** Tasks 4, 6, 7 + Checkpoint 2. **Files:** `SKILL.md`, small changes to `src/sync.ts` (enrichment input). **Size:** M

### Task 9: Wrapper + launchd service

**Description:** `scripts/sync-wrapper.sh` (run fetch → if `out/pending/` non-empty,
`claude -p "/sync-x-bookmarks"`; append to `logs/sync.log` with timestamps) and
`scripts/install-service.ts` generating + loading a LaunchAgent plist
(`StartInterval` from config, `RunAtLoad`, log paths). `npm run service:install` /
`service:uninstall`.

**Acceptance criteria:**
- [ ] `launchctl list` shows the agent; forced run (`launchctl kickstart`) completes a cycle
- [ ] Empty interval leaves a one-line log entry and spawns no claude process
- [ ] Survives reboot (RunAtLoad verified)

**Verification:** install, kickstart, watch `logs/sync.log`; check `ps` during empty run.
**Dependencies:** Tasks 6, 8. **Files:** wrapper, installer, plist template. **Size:** S

### Task 10: State rebuild

**Description:** `scripts/state-rebuild.ts` — scan vault folder frontmatter for `x_id`,
regenerate `state/synced.json` (with confirmation prompt showing counts).
`npm run state:rebuild`.

**Acceptance criteria:**
- [ ] Deleting `state/synced.json` + rebuild + fetch ⇒ `0 new` (full recovery proven)

**Verification:** `npm test -- rebuild` + the manual recovery drill above.
**Dependencies:** Tasks 3, 4. **Files:** script + test. **Size:** S

### Task 11: Backfill mode

**Description:** `npm run fetch -- --no-stop --paced` — paginate entire bookmarks
history with human-like pacing (randomized delays, session time cap with resume from
`out/pending/` + state). Process in batches through the skill (enrichment in chunks, not
one giant run).

**Acceptance criteria:**
- [ ] Interrupt + resume continues where it left off, no duplicates
- [ ] Pacing: configurable delay bounds; a full run stays under X's soft rate limits
      (no logout/challenge triggered during test backfill)

**Verification:** live backfill of the user's real history, monitored; spot-check notes.
**Dependencies:** Tasks 6, 8. **Files:** fetch script (edit), config. **Size:** M

### Checkpoint 3: Production
- [ ] Backfill complete — full bookmark history in vault (count matches X UI ±deleted tweets)
- [ ] 7-day unattended soak: every interval logged, zero silent failures (SPEC success criterion 6)
- [ ] Human sign-off on note quality across a random sample of 20 notes

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| X markup/GraphQL change breaks fetch | High | Intercept GraphQL (stabler than DOM); parser isolated + fixture-tested; skill self-repair; distinct exit codes |
| Rate limit / account challenge during backfill | High | Paced backfill with resume; read-only, human-like cadence; backfill is last (Task 11), after weeks of gentle use |
| Session expiry mid-operation | Med | Dedicated exit code → alert note in vault (no futile retries) |
| Vault sync conflicts (Obsidian sync layer) | Med | Write-once notes, unique filenames, atomic writes — no in-place edits to conflict |
| Claude usage cost creep | Low | Wrapper gate: claude spawns only with pending work |
| State corruption | Low | Atomic writes + `state:rebuild` from frontmatter (Task 10 drill proves it) |

## Parallelization

Tasks 2, 3, 5 are independent after Task 1 (safe to parallelize). Tasks 4 and 6 can
proceed in parallel (both depend on 2; 4 also needs 3). Phase 3 is sequential.

## Open Questions (carry-over from SPEC.md)

1. **Vault path** — needed at Checkpoint 2, not before. Blocker for Tasks 8–11 verification.
2. **Backfill size** — tunes Task 11 pacing (hundreds: one evening; thousands: multi-day paced runs).
