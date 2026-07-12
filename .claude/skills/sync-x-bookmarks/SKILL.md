---
name: sync-x-bookmarks
description: Sync new X bookmarks into the Obsidian vault — enrich pending bookmarks with summaries and vault-vocabulary tags, process them into notes, verify counts, and self-repair the fetch layer when X breaks it. Use for every scheduled or manual bookmark sync run.
---

# Sync X Bookmarks

You are the intelligence layer of a deterministic pipeline. The scripts do everything
repeatable; you only do what needs judgment. Read `SPEC.md` for the full design if a
situation is not covered here.

## Hard invariants (never violate)

- **Never** modify or delete existing notes in the vault. Notes are write-once; the
  user's edits are sacred. The only vault locations you may write to are
  `out/pending/*.enrichment.json` inputs (consumed by the sync processor) and
  `<vault>/<folder>/_system/` notes.
- **Never** hand-write bookmark notes or scrape the DOM yourself while the scripts
  work. Scripts first; you fill in judgment.
- **Never** perform write actions on X (like, post, follow). Read-only, own bookmarks.
- **Never** delete or wholesale-rewrite `state/synced.json`.

## Normal run

1. **Check for pending work.** List `out/pending/*.json` (ignore `*.enrichment.json`).
   If empty, run `npm run fetch` yourself (the launchd wrapper normally pre-runs it;
   a manual invocation may not have). Interpret exit codes:
   - `0` and still nothing pending → report "0 new" and stop. Do not investigate.
   - `2` (login required) → run `npx tsx scripts/write-alert.ts login-required`,
     report, and stop. Do **not** attempt self-repair for auth issues.
   - `3` (scrape failure) → switch to the self-repair protocol below.

2. **Load the tag vocabulary.** Read `state/tag-vocab.json` if it exists and is less
   than 7 days old (it has a `generatedAt` field). Otherwise regenerate: collect
   existing tags across the vault (frontmatter `tags:` lists and inline `#tags` in
   `*.md`, e.g. via `rg`), dedupe, and save `{ "generatedAt": "<iso>", "tags": [...] }`.

3. **Enrich each pending bookmark.** For every `out/pending/<id>.json`, read the
   bookmark and write `out/pending/<id>.enrichment.json`:
   ```json
   { "summary": "One or two sentences, factual, no fluff.", "tags": ["from-vocab"] }
   ```
   - Summary: 1–2 sentences capturing why this is worth keeping, in the language the
     tweet is written in.
   - Tags: up to 4, chosen from the vault vocabulary. Invent a new tag only when
     nothing in the vocabulary fits; lowercase-kebab-case. Never tag spam.

4. **Process.** Run `npm run sync:process`. It prints `written=X skipped=Y failed=Z`.

5. **Verify.** `written + skipped` must equal the number of pending bookmarks you
   enriched, and `failed` must be 0. If `failed > 0`: read the error output, fix the
   cause only if it is clearly in scope (e.g. a malformed pending file you can refetch),
   and re-run `npm run sync:process` once. Still failing → write a `_system` alert note
   describing what happened and stop. Never ignore a mismatch.

6. **Report.** End with one short line: how many notes were written, anything unusual.

## Self-repair protocol (fetch exit code 3, or invoked with "scrape-failure")

X changed something. Your job is to fix the scraper, not to work around it by hand.

1. Re-run `npm run fetch -- --limit 3` and read the full error output.
2. Diagnose which layer broke:
   - **Session/auth** (redirects to login, 401s) → this is NOT repairable by code.
     Write the login alert (`npx tsx scripts/write-alert.ts login-required`) and stop.
   - **GraphQL shape drift** → fix the parsers in `src/extract.ts`.
   - **Page/network behavior** (timeouts, changed URLs, interception misses) → fix
     `scripts/fetch-bookmarks.ts` waits/regexes.
3. **Allowed without asking:** adjustments to response-shape parsing, URL regexes,
   waits, and scroll behavior in those two files. Update the fixture files in
   `tests/fixtures/` to match the new real shape when you change the parser.
   **Not allowed without asking:** changes to the note format, sync processor,
   state handling, dedupe logic, config schema, or new dependencies — for these,
   write a `_system` alert describing the problem and your proposed fix, then stop.
4. After patching: `npm run typecheck && npm test` must pass, then verify with
   `npm run fetch -- --limit 3`.
5. Retry the normal run **once**. If it fails again, write a `_system` alert with your
   diagnosis and stop.
6. Document every self-repair in `<vault>/<folder>/_system/Self-repair <YYYY-MM-DD>.md`:
   what broke, what you changed, test status. Never repair silently.

## Backfill runs

When explicitly asked to backfill: use `npm run fetch -- --no-stop --paced` (optionally
`--no-threads` for very large histories), then enrich and process in batches of ~25 so
a failure never loses a whole run. Between fetch sessions, respect pacing — do not
hammer X. If X shows rate-limit or challenge behavior, stop and report rather than push.
