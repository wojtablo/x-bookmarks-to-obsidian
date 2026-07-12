import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { Config } from './config.js';
import { downloadMedia, type Fetcher } from './media.js';
import { renderNote } from './note-writer.js';
import { noteFilename } from './slug.js';
import { SyncState } from './state.js';
import type { Bookmark, Enrichment } from './types.js';
import { scanVaultIds } from './vault.js';

export interface SyncPaths {
  pendingDir: string;
  stateFile: string;
  fetcher?: Fetcher;
  now?: () => string;
}

export interface SyncResult {
  written: number;
  skipped: number;
  failed: number;
}

const PENDING_BOOKMARK = /^\d+\.json$/;

function uniqueNotePath(noteDir: string, filename: string): string {
  const base = filename.replace(/\.md$/, '');
  let candidate = join(noteDir, filename);
  let n = 2;
  while (existsSync(candidate)) {
    candidate = join(noteDir, `${base} ${n}.md`);
    n += 1;
  }
  return candidate;
}

function readEnrichment(pendingDir: string, id: string): Enrichment {
  const path = join(pendingDir, `${id}.enrichment.json`);
  if (!existsSync(path)) return { tags: [] };
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<Enrichment>;
  const enrichment: Enrichment = {
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === 'string') : [],
  };
  if (typeof raw.summary === 'string' && raw.summary.trim() !== '') {
    enrichment.summary = raw.summary;
  }
  return enrichment;
}

function clearPending(pendingDir: string, id: string): void {
  rmSync(join(pendingDir, `${id}.json`), { force: true });
  rmSync(join(pendingDir, `${id}.enrichment.json`), { force: true });
}

/**
 * Consume out/pending/*.json → one note per bookmark in the vault folder.
 * Idempotent and crash-safe: write ordering is note (atomic) → state (atomic),
 * and notes already present (by x_id) are never written twice or overwritten.
 */
export async function processPending(
  config: Config,
  paths: SyncPaths,
): Promise<SyncResult> {
  const noteDir = join(config.vaultPath, config.folderName);
  const assetsDir = join(noteDir, 'assets');
  const state = SyncState.load(paths.stateFile);
  const now = paths.now ?? (() => new Date().toISOString());

  const pendingFiles = existsSync(paths.pendingDir)
    ? readdirSync(paths.pendingDir).filter((f) => PENDING_BOOKMARK.test(f)).sort()
    : [];
  if (pendingFiles.length === 0) return { written: 0, skipped: 0, failed: 0 };

  mkdirSync(noteDir, { recursive: true });
  const existingIds = scanVaultIds(noteDir);

  const result: SyncResult = { written: 0, skipped: 0, failed: 0 };
  for (const file of pendingFiles) {
    const id = file.replace('.json', '');
    try {
      if (state.has(id)) {
        clearPending(paths.pendingDir, id);
        result.skipped += 1;
        continue;
      }
      if (existingIds.has(id)) {
        // Crash recovery: the note was written but the state update never happened.
        state.add(id);
        clearPending(paths.pendingDir, id);
        result.skipped += 1;
        continue;
      }

      const bookmark = JSON.parse(
        readFileSync(join(paths.pendingDir, file), 'utf8'),
      ) as Bookmark;
      const enrichment = readEnrichment(paths.pendingDir, id);
      const media = await downloadMedia(
        bookmark,
        assetsDir,
        config.mediaMode,
        paths.fetcher ?? fetch,
      );

      const note = renderNote({ ...bookmark, media }, enrichment, now());
      const target = uniqueNotePath(noteDir, noteFilename(bookmark));
      const tmp = `${target}.tmp`;
      writeFileSync(tmp, note);
      renameSync(tmp, target);

      state.add(id);
      clearPending(paths.pendingDir, id);
      result.written += 1;
    } catch (cause) {
      // Keep the pending file for the next run; report, don't abort the batch.
      console.error(`sync failed for ${id}: ${(cause as Error).message}`);
      result.failed += 1;
    }
  }
  return result;
}
