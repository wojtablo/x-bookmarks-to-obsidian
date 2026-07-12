# Spec: X Bookmarks → Obsidian Sync (launchd + Claude Code skill)

## Objective

Automatically archive every X (Twitter) bookmark as a rich, enriched Markdown note in a
dedicated folder of the user's Obsidian Vault, running unattended 24/7 on a dedicated
macOS machine.

**Architecture in one sentence:** Claude Code *is* the service — a custom skill
(`/sync-x-bookmarks`) orchestrates a deterministic Playwright fetch script, writes and
enriches vault notes, and is invoked headlessly by launchd on a schedule.

**User:** Wojciech — single-user, personal knowledge management.

**Success looks like:** bookmark something on X from any device → within one sync
interval a well-formatted, summarized, tagged note appears in the Obsidian vault,
with thread text and images preserved locally, and the system keeps working for months
without babysitting (including repairing its own scraper when X changes markup).

### User stories

1. As a user, when I bookmark a tweet or thread, I get one Markdown note per bookmark
   in my vault folder, with full text, author, date, original URL, and locally saved images.
2. As a user, each note carries a 1–2 sentence AI summary and tags drawn from my vault's
   existing tag vocabulary, so bookmarks integrate with my existing organization.
3. As a user, I never get duplicate notes, and already-synced bookmarks are never re-written
   (my manual edits to notes are sacred).
4. As a user, when the scraper breaks (X markup change, expired session), the system
   attempts self-repair; if it cannot recover (e.g. login required), it leaves a clear
   alert note in the vault telling me what to do.

## Tech Stack

- **Runtime/orchestration:** Claude Code (headless `claude -p`) + custom skill
- **Fetch script:** TypeScript (strict), Node **LTS**, Playwright (Chromium, persistent profile)
- **Scheduling:** macOS launchd (`LaunchAgent`, interval-based)
- **Storage:** plain files — Markdown notes in vault, JSON state in repo (`state/`)
- **No database, no server, no cloud components.** The vault folder syncs via the user's
  existing Obsidian sync mechanism.

**Stability hardening (decided — stability is the top priority):**

- Node LTS only; exact-pinned dependencies (lockfile committed, no `^` ranges);
  Playwright pinned to a known-good release and upgraded deliberately, never automatically.
- Zero-dependency core logic where possible; only the browser layer gets heavy deps.
- Rust/Go were considered and rejected: no first-party Playwright support, and a compiled
  toolchain slows the self-repair loop (Claude patching the scraper + instant `tsc --noEmit`
  verification is the recovery path).

## Commands

```
Install deps:        npm install && npx playwright install chromium
One-time login:      npm run login            # opens headed browser to log into X, persists profile
Fetch (dry):         npm run fetch            # scrape new bookmarks → out/pending/*.json, no vault writes
Full sync (manual):  claude -p "/sync-x-bookmarks"
Rebuild state:       npm run state:rebuild    # regenerate synced.json from vault frontmatter
Type check:          npm run typecheck        # tsc --noEmit
Test:                npm test                 # vitest run
Lint:                npm run lint             # eslint . --fix
Install service:     npm run service:install  # writes + loads the launchd plist
Service logs:        tail -f logs/sync.log
```

## Project Structure

```
SPEC.md                          → this document
.claude/skills/sync-x-bookmarks/
  SKILL.md                       → the skill: orchestration, enrichment, self-repair rules
scripts/
  fetch-bookmarks.ts             → deterministic Playwright scraper → JSON (the boring, reliable part)
  login.ts                       → headed one-time login to persist the browser profile
  install-service.ts             → generates + loads the launchd plist
src/
  note-writer.ts                 → JSON bookmark → Markdown note (frontmatter, body, media refs)
  media.ts                       → download images/thumbnails into the vault's assets subfolder
  state.ts                       → read/update synced-ids state, atomic writes
tests/                           → vitest unit tests (note formatting, dedupe, state)
state/
  synced.json                    → IDs of already-synced bookmarks (dedupe source of truth)
out/pending/                     → fetched-but-not-yet-written bookmark JSON (crash safety)
logs/                            → sync + launchd logs
profile/                         → persistent Chromium profile (gitignored, contains session!)
```

**Vault target (user-configurable in `config.json`):**

```
<vault>/X Bookmarks/             → one note per bookmark: YYYY-MM-DD <author> <slug>.md
<vault>/X Bookmarks/assets/      → downloaded media, named by tweet ID
```

## Dedupe & change detection (binding design)

**Primary key:** the tweet's immutable numeric status ID.

- `state/synced.json` = set of all synced IDs; a known ID is never written again.
- Each note's frontmatter also carries the ID (`x_id`), making the vault itself a
  recoverable backup of the state: `npm run state:rebuild` rescans vault frontmatter
  and regenerates `synced.json`.
- **Write ordering (crash safety):** write note atomically (temp + rename) → then add ID
  to state (also atomic). If interrupted between the two, the next run's pre-write check
  finds the existing note by ID, backfills state, and continues — no duplicates, no loss.
- Un-bookmark + re-bookmark on X does not create a second note; notes are never deleted.

**"Nothing new" detection:** X's bookmarks timeline is ordered by bookmark-time,
newest first, so unsynced items form a contiguous block at the top. The fetch script:

1. Reads IDs from the top of the bookmarks page, comparing against `synced.json`.
2. Keeps paginating while unknown IDs appear (handles any backlog size).
3. Stops after **3 consecutive known IDs** (margin against minor reordering).
4. Exits `0 new` if the top of the list is already known.

**Claude usage gate:** launchd invokes a shell wrapper that runs the fetch script
directly; `claude -p "/sync-x-bookmarks"` is spawned **only when** `out/pending/`
contains fetched bookmarks. An empty interval costs one page load and zero Claude usage.

**Backfill (first run):** empty state means the full history is "new"; backfill paginates
the entire bookmarks timeline with human-like pacing and can resume from `out/pending/`
if interrupted.

## Division of labor (the core design rule)

| Deterministic code (scripts/src) | Claude in the loop (skill) |
|---|---|
| Scraping X, pagination, retries | Deciding what's a thread worth unrolling |
| Dedupe against `state/synced.json` | Writing the summary |
| Markdown/frontmatter formatting | Choosing tags from the vault's existing vocabulary |
| Media download | Diagnosing + patching the scraper when it breaks |
| Atomic file writes | Writing the alert note when human action is needed |

Claude must never hand-scrape the DOM or hand-format notes when the scripts work —
scripts first, intelligence only where judgment is needed.

## Code Style

TypeScript, strict mode, ESM. Small pure functions, explicit types at module boundaries.

```typescript
// note-writer.ts
export interface Bookmark {
  id: string;
  author: { handle: string; name: string };
  createdAt: string;            // ISO 8601
  text: string;
  thread?: string[];            // subsequent tweets if part of author's thread
  media: MediaRef[];
  url: string;
}

export function renderNote(bookmark: Bookmark, enrichment: Enrichment): string {
  const frontmatter = yaml.stringify({
    author: bookmark.author.handle,
    date: bookmark.createdAt,
    url: bookmark.url,
    tags: enrichment.tags,
    synced: new Date().toISOString(),
  });
  return `---\n${frontmatter}---\n\n> [!summary]\n> ${enrichment.summary}\n\n${renderBody(bookmark)}\n`;
}
```

Conventions: kebab-case filenames, no default exports, errors thrown with context
(`throw new Error(\`fetch failed on page ${page}: ${cause}\`)`), all vault writes atomic
(write temp file, rename).

## Testing Strategy

- **Framework:** vitest; tests in `tests/`, named `<module>.test.ts`.
- **Unit-test everything deterministic:** note rendering (golden-file snapshots),
  frontmatter escaping (quotes/newlines/emoji in tweets), dedupe logic, state
  read/write, filename slugging, media path resolution.
- **Scraper:** tested against saved HTML fixtures, not live X, so tests run offline.
  One optional live smoke test (`npm run fetch -- --limit 1`) run manually.
- **Skill-level verification:** after any sync, the skill verifies note count written ==
  new bookmarks fetched, and state file updated — mismatches are reported, never ignored.
- Coverage goal: all of `src/` covered; scripts covered via fixtures where practical.

## Enrichment (v1 scope)

For each new bookmark, the skill adds:

1. **Summary** — 1–2 sentences in a `> [!summary]` callout.
2. **Tags** — chosen from the vault's *existing* tag vocabulary (skill scans vault tags,
   caches the list per run); invent a new tag only when nothing fits, max 4 tags/note.

Explicitly deferred to v2 (see Roadmap): `[[links]]` to related vault notes,
weekly thematic digest, linked-article archiving.

## Scheduling & operations

- launchd LaunchAgent runs a shell wrapper every **30 minutes** (configurable), with
  `logs/` capturing stdout/stderr.
- The wrapper runs the fetch script directly and spawns `claude -p "/sync-x-bookmarks"`
  only when `out/pending/` is non-empty — empty intervals cost zero Claude usage.
- **Self-repair protocol:** if the fetch script fails, the skill re-runs it with debug
  output, diagnoses (markup change vs. expired session vs. network), may patch
  `fetch-bookmarks.ts` and retry once. Any self-repair is logged and described in a note
  in `<vault>/X Bookmarks/_system/`. If the session is expired, no patching — write an
  alert note: "run `npm run login` on the dedicated machine".
- **Development mode:** iterate by invoking `/sync-x-bookmarks` manually in an
  interactive Claude Code session before installing launchd. No `/loop` — scheduling
  is launchd's job exclusively.

## Boundaries

- **Always:**
  - Run `npm run typecheck && npm test` before committing.
  - Dedupe by tweet ID; never write a note whose ID is in `state/synced.json`.
  - Never overwrite an existing note file — bookmark notes are append-only from the
    system's perspective once written (user edits are preserved).
  - Atomic writes for both notes and state.
  - Read-only interaction with X: only the user's own bookmarks, human-like pacing,
    no mass scraping of other content.
- **Ask first:**
  - Any change to the note format/frontmatter schema (existing notes depend on it).
  - Adding dependencies.
  - Changing sync frequency or launchd config.
  - Any self-repair patch that changes more than scraping selectors/waits.
  - Deleting anything in the vault. Ever.
- **Never:**
  - Commit `profile/` (contains the X session), tokens, or anything secret.
  - Write outside `<vault>/X Bookmarks/` within the vault.
  - Post, like, follow, or perform any write action on X.
  - Delete or rewrite `state/synced.json` wholesale.

## Success Criteria

1. A bookmark added on X appears as a vault note within one sync interval (≤ ~35 min).
2. Notes contain: valid frontmatter, full text, unrolled thread (if any), locally saved
   images, summary callout, ≥ 1 tag from the vault vocabulary.
3. Running sync twice in a row produces zero new/changed files the second time.
4. Killing the process mid-sync and re-running produces no duplicates and no lost bookmarks.
5. Initial backfill imports the full existing bookmark history without rate-limit lockout.
6. The system runs 7 consecutive days unattended with either successful syncs or an
   actionable alert note — no silent failures.

## Roadmap (v2+ ideas, out of scope for v1)

- `[[Links]]` to related vault notes (Obsidian graph integration).
- Weekly AI digest note clustering the week's bookmarks by theme.
- Readable archive of linked articles (survive link rot).
- "Inbox zero" flow: bookmark triage note with keep/archive suggestions.
- Semantic search command over archived bookmarks.

## Open Questions

1. **Vault path** — absolute path to the Obsidian vault (and confirm folder name
   `X Bookmarks/`)?
2. **Backfill** — roughly how many existing bookmarks? (Hundreds vs. thousands changes
   backfill pacing; X lazy-loads bookmarks and may throttle deep scrolling.)
3. **Video media** — download video files too (large), or thumbnail + link only
   (default assumption: thumbnail + link)?
4. **Dedicated machine** — confirmed macOS? (launchd assumed; systemd variant if Linux.)
