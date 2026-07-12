# twitter-bookmarks

Automatically archives every X (Twitter) bookmark as a rich, enriched Markdown note in
your Obsidian vault. Runs unattended 24/7 on a dedicated Mac.

Bookmark something on X from any device → within ~30 minutes a note appears in
`<vault>/X Bookmarks/` with the full text, unrolled thread, locally saved images, an AI
summary, and tags drawn from your vault's existing tag vocabulary.

Design document: `SPEC.md` · Implementation plan: `tasks/plan.md`

---

## How it works

### The one-sentence architecture

A **launchd** job fires every 30 minutes and runs a shell wrapper; the wrapper runs a
**deterministic TypeScript scraper**, and only when new bookmarks actually landed does it
spawn a one-shot **Claude Code session** (`claude -p "/sync-x-bookmarks"`) to do the
judgment work — summaries, tagging, verification, and self-repair.

```
launchd (timer, every 30 min, survives reboots)
  └─ scripts/sync-wrapper.sh                (bash gate)
       └─ scripts/fetch-bookmarks.ts        (Playwright: scrape new bookmarks → out/pending/*.json)
            ├─ nothing new    → log "0 new" and exit — Claude never starts
            ├─ new bookmarks  → claude -p "/sync-x-bookmarks"
            │                     ├─ writes summaries + tags (enrichment JSON)
            │                     ├─ runs npm run sync:process → notes in the vault
            │                     └─ verifies counts, then exits
            ├─ login expired  → writes an alert note into the vault (no Claude)
            └─ scrape broken  → claude -p diagnoses and patches the scraper (self-repair)
```

### Division of labor — the core design rule

| Deterministic code (`src/`, `scripts/`) | Claude (the skill) |
|---|---|
| Scraping X, pagination, retries | Writing the 1–2 sentence summary |
| Dedupe against `state/synced.json` | Choosing tags from your vault's vocabulary |
| Markdown/frontmatter rendering | Diagnosing + patching the scraper when X changes |
| Media downloads | Writing alert notes when a human is needed |
| Atomic file writes | Verifying written == fetched |

Everything repeatable is boring, tested code. Claude never hand-formats notes or
hand-scrapes the DOM; it only fills in what needs judgment. This keeps the system
stable *and* cheap — an empty check costs a few seconds of Chromium and zero Claude usage.

### How bookmarks are captured

The fetch script drives a headless Chromium with a **persistent logged-in profile**
(`profile/`, gitignored). It doesn't scrape the page's HTML — it **intercepts X's own
GraphQL responses** (the `Bookmarks` API payload), which changes far less often than the
DOM. Parsing lives in `src/extract.ts`, isolated and tested against fixtures, and handles
long-form posts, quoted tweets, photos, and videos (best-bitrate mp4 URL).

For each new bookmark the script also visits the tweet page once and intercepts the
`TweetDetail` payload to **unroll the author's own thread** into the note
(disable with `--no-threads`).

### How "nothing new" is detected cheaply

X's bookmarks timeline is ordered by *when you bookmarked*, newest first — so unsynced
items always form a contiguous block at the top. The script reads IDs from the top,
compares against the state, and stops after **3 consecutive already-known IDs** (margin
against reordering glitches). An empty interval = one page load, `0 new`, done.

### How duplicates are impossible

- Every tweet's immutable numeric **status ID** is the primary key.
- `state/synced.json` holds the set of all synced IDs (fast lookup, atomic writes).
- Every note also carries `x_id` in its frontmatter — so the **vault itself is a backup
  of the state**: `npm run state:rebuild` regenerates `synced.json` from the notes.
- **Write ordering** makes crashes safe: note is written first (atomic temp+rename),
  state second. If the process dies between the two, the next run finds the existing
  note by `x_id`, backfills the state, and moves on. Re-running any interrupted sync can
  never duplicate or lose a bookmark.
- Notes are **write-once**: the system never edits or deletes a note it has written.
  Your manual edits in Obsidian are safe forever. Un-bookmarking and re-bookmarking on X
  does not create a second note.

### What a note looks like

`2026-07-10 @someuser A thought about software.md`:

```markdown
---
x_id: "1879000000000000001"
author: "@someuser"
author_name: Some User
date: 2026-07-10T12:34:56.000Z
url: https://x.com/someuser/status/1879000000000000001
tags:
  - x-bookmark
  - software
synced: 2026-07-12T17:02:48.810Z
---

> [!summary]
> Why this tweet was worth keeping, in one or two sentences.

The tweet text, with t.co links expanded to their real URLs.

Second tweet of the thread, if it was a thread.

![[assets/1879000000000000001_1.jpg]]

[Original on X](https://x.com/someuser/status/1879000000000000001)
```

Images are downloaded into `<vault>/X Bookmarks/assets/` so notes survive tweet
deletion. Every note gets the base tag `x-bookmark` plus up to 4 tags chosen from tags
that already exist in your vault (new tags are invented only when nothing fits).

### Self-repair — what happens when X breaks the scraper

The fetch script exits with a **code contract**: `0` ok · `2` login required ·
`3` scrape failure.

- **Exit 3** (X changed their GraphQL shape, timeouts, etc.): the wrapper invokes Claude
  in self-repair mode. It is allowed — without asking — to fix parsing in
  `src/extract.ts` and waits/regexes in `scripts/fetch-bookmarks.ts`, must keep
  `npm test && npm run typecheck` green, retries once, and documents every repair in
  `<vault>/X Bookmarks/_system/Self-repair <date>.md`. Anything bigger than that
  requires your sign-off via an alert note. It never repairs silently.
- **Exit 2** (session expired): no repair attempts — a deterministic script writes an
  alert note into `<vault>/X Bookmarks/_system/` telling you exactly what to run.
  Silent failure is designed out: every outcome is either a synced note, a log line,
  or an alert note in your vault.

---

## Installation

### Requirements

- **macOS** on a machine that stays on 24/7 (launchd is the scheduler; a Linux/systemd
  port would be straightforward but is not included)
- **Node.js ≥ 22** (LTS) and npm
- **Claude Code CLI** — `claude` must be on your PATH (used for enrichment and self-repair)
- **Obsidian vault** on this machine (any sync mechanism on top is fine)
- An **X account** with bookmarks

### Step 1 — Install dependencies

```bash
git clone <your-repo-url> && cd twitter-bookmarks   # or copy the folder
npm install
npx playwright install chromium
```

**Verify:** `npm test` → all 52 tests pass.

### Step 2 — Configure your vault path

`config.json` is gitignored (it holds your machine-specific vault path), so create it
from the committed template:

```bash
cp config.example.json config.json
```

Edit `config.json` and set `vaultPath` to your vault's absolute path. Other options:
`folderName` (default `X Bookmarks`), `syncIntervalMinutes` (default 30), and
`mediaMode` — `"thumbnail"` saves images and video poster frames; `"full"` also
downloads video files (large).

**Verify:** `npm run sync:process` → prints `written=0 skipped=0 failed=0`
(a config error would fail loudly instead).

### Step 3 — Give it your X session

Preferred: import the session from your daily browser — no login attempt is made, so
X's login rate-limit wall can't trigger:

```bash
npm run session:import
```

In the browser where you're logged into x.com: DevTools (F12) → **Application** →
**Cookies** → `https://x.com`; copy the values of `auth_token` and `ct0` and paste them
when prompted. Cookies stay local in the gitignored `profile/`.

Fallback: `npm run login` (interactive login in a headed browser window). If X says
*"We've temporarily limited your login"*, don't retry — the limit is temporary and
retries extend it; use `session:import` instead.

**Verify:** the import script confirms itself — it opens x.com headlessly and prints
`Session imported and verified`.

### Step 4 — Smoke-test the pipeline

```bash
npm run fetch -- --limit 3     # scrape 3 bookmarks → out/pending/
npm run sync:process           # write them as vault notes
npm run fetch                  # → "0 new" (dedupe works)
```

**Verify:** 3 notes exist in `<vault>/X Bookmarks/` — open them in Obsidian and check
they look right.

### Step 5 — First enriched run

```bash
claude -p --verbose "/sync-x-bookmarks"
```

This is the slowest run it will ever be (a few minutes): agent-session startup plus a
one-time scan of your vault to build the tag-vocabulary cache
(`state/tag-vocab.json`, refreshed weekly). Later runs are much quicker.

**Verify:** new bookmark notes carry a `> [!summary]` callout and tags drawn from your
vault.

### Step 6 — Install the 24/7 service

```bash
npm run service:install
```

Writes and loads a LaunchAgent (`com.wojciechmikolajewski.x-bookmarks-sync`) that runs
the wrapper every `syncIntervalMinutes`, at load and after every reboot. From here on,
nothing is run manually.

**Verify:** `launchctl list | grep x-bookmarks` shows the job, and
`tail -f logs/sync.log` shows a timestamped line each interval (`0 new` on quiet ones).

### Step 7 — Backfill your bookmark history (once, attended)

```bash
claude -p "/sync-x-bookmarks backfill the full bookmark history"
```

Uses paced, resumable fetching (`--no-stop --paced`) and enriches in batches of ~25 so
an interruption never loses progress — interrupt anytime and rerun; dedupe makes
resuming free. For thousands of bookmarks expect multiple sessions; the skill backs off
rather than hammering X if rate-limiting appears.

**Verify:** the note count in `<vault>/X Bookmarks/` roughly matches your bookmark
count on X (minus deleted tweets).

---

## Commands

| Command | Purpose |
|---|---|
| `npm run session:import` | Import `auth_token`/`ct0` cookies from your daily browser into `profile/` |
| `npm run login` | Interactive headed X login (fallback) |
| `npm run fetch` | Scrape new bookmarks → `out/pending/*.json`; prints `N new` |
| `npm run fetch -- --limit N` | Cap the number fetched (smoke tests) |
| `npm run fetch -- --no-stop --paced` | Backfill mode: full history, human-like pacing |
| `npm run fetch -- --no-threads` | Skip thread unrolling (faster) |
| `npm run sync:process` | Pending JSON → vault notes; prints `written= skipped= failed=` |
| `claude -p "/sync-x-bookmarks"` | Full enriched sync (what the scheduler runs for you) |
| `npm run service:install` / `service:uninstall` | Manage the launchd agent |
| `npm run state:rebuild -- --yes` | Regenerate `state/synced.json` from note frontmatter |
| `npm test` / `npm run typecheck` / `npm run lint` | Verification (52 tests, offline) |

Fetch exit codes: `0` ok · `2` login required · `3` scrape failure.

## Repository layout

```
SPEC.md                          Design document (binding decisions)
tasks/plan.md, tasks/todo.md     Implementation plan and status
config.json                      Your settings (vault path, interval, media mode)
.claude/skills/sync-x-bookmarks/ The skill: enrichment rules, self-repair protocol
src/                             Tested core: config, state, extract (GraphQL parsers),
                                 note-writer, slug, sync processor, media, browser
scripts/                         CLI entries: login, import-session, fetch-bookmarks,
                                 sync-process, state-rebuild, write-alert,
                                 install-service, sync-wrapper.sh
tests/                           Vitest suites + GraphQL fixtures + golden snapshots
state/synced.json                Synced tweet IDs (gitignored, rebuildable from vault)
state/tag-vocab.json             Cached vault tag vocabulary (weekly refresh)
out/pending/                     Fetched-but-not-yet-written bookmarks (crash safety)
profile/                         Persistent Chromium profile — CONTAINS YOUR X SESSION,
                                 never commit, never share
logs/sync.log                    Every scheduled run, timestamped
```

In the vault: `X Bookmarks/` (notes) · `X Bookmarks/assets/` (media) ·
`X Bookmarks/_system/` (alerts + self-repair reports).

## Troubleshooting

| Symptom | Cause & fix |
|---|---|
| *"We've temporarily limited your login"* at login | X's risk engine dislikes logins from fresh automated browsers. Don't retry — use `npm run session:import`. |
| Alert note "login-required" in `_system/` | Session expired (password change, "log out all sessions", or X invalidated it). Run `npm run session:import`, delete the note. |
| `claude -p` run feels slow | Normal: it's a full agent session (startup + fetch + per-bookmark enrichment). First run also builds the tag cache. The scheduler only pays this when there are new bookmarks. |
| Scraper keeps failing after self-repair | Read the `_system/` alert with Claude's diagnosis; run `npm run fetch -- --limit 3` manually and see `logs/sync.log`. |
| `state/synced.json` corrupt or deleted | `npm run state:rebuild -- --yes` — regenerates it from note frontmatter. Prove recovery: next `npm run fetch` prints `0 new`. |
| Duplicate-looking filenames (`… 2.md`) | Two different tweets produced the same filename slug; both notes are distinct bookmarks (different `x_id`). Not duplicates. |
| Service seems dead | `launchctl list \| grep x-bookmarks`, then `tail logs/sync.log`. Reinstall with `npm run service:install`. |

## Safety properties (the guarantees)

1. **No duplicates, ever** — ID-keyed dedupe with the vault as backup state.
2. **No lost bookmarks** — crash-safe write ordering; pending files survive failures.
3. **Your edits are sacred** — notes are write-once; the system never modifies or
   deletes an existing note. The only vault writes are new notes, assets, and `_system/`.
4. **No silent failure** — every run ends in a log line, and every human-actionable
   problem becomes an alert note in the vault.
5. **Read-only on X** — it only reads your own bookmarks; it never posts, likes,
   follows, or deletes anything.

## A note on X's Terms of Service

This tool automates a logged-in browser session to read **your own** bookmarks at a
gentle, human-like pace. That still technically violates X's ToS on automated access.
Practical risk for personal, read-only use is low, but it exists (up to account
suspension) — that's the trade-off accepted in `SPEC.md` over the official API's
$200/month Basic tier. The paced backfill and 30-minute cadence exist to keep the
footprint indistinguishable from a person reading their bookmarks.
