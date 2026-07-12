#!/bin/bash
# launchd entry point: fetch deterministically, spawn Claude only when there is work.
# Exit-code contract with fetch-bookmarks.ts: 0 = ok, 2 = login required, 3 = scrape failure.
set -u
cd "$(dirname "$0")/.."
mkdir -p logs out/pending

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> logs/sync.log; }

npx tsx scripts/fetch-bookmarks.ts >> logs/sync.log 2>&1
code=$?

if [ "$code" -eq 2 ]; then
  log "login required — writing alert note"
  npx tsx scripts/write-alert.ts login-required >> logs/sync.log 2>&1
  exit 0
fi

if [ "$code" -eq 3 ]; then
  log "scrape failure — invoking claude for diagnosis/self-repair"
  claude -p "/sync-x-bookmarks scrape-failure" >> logs/sync.log 2>&1
  exit 0
fi

if ls out/pending/*.json >/dev/null 2>&1; then
  log "pending bookmarks found — invoking claude for enrichment + sync"
  claude -p "/sync-x-bookmarks" >> logs/sync.log 2>&1
else
  log "0 new"
fi
