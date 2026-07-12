import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Config } from '../src/config.js';
import { SyncState } from '../src/state.js';
import { processPending, type SyncPaths } from '../src/sync.js';
import type { Bookmark } from '../src/types.js';

const tempDirs: string[] = [];

interface Env {
  paths: SyncPaths;
  config: Config;
  noteDir: string;
}

function makeEnv(): Env {
  const root = mkdtempSync(join(tmpdir(), 'xbm-sync-'));
  tempDirs.push(root);
  const config: Config = {
    vaultPath: join(root, 'vault'),
    folderName: 'X Bookmarks',
    syncIntervalMinutes: 30,
    mediaMode: 'thumbnail',
  };
  const paths: SyncPaths = {
    pendingDir: join(root, 'out', 'pending'),
    stateFile: join(root, 'state', 'synced.json'),
  };
  mkdirSync(paths.pendingDir, { recursive: true });
  return { paths, config, noteDir: join(config.vaultPath, 'X Bookmarks') };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function bookmark(id: string, overrides: Partial<Bookmark> = {}): Bookmark {
  return {
    id,
    author: { handle: 'someuser', name: 'Some User' },
    createdAt: '2026-07-10T12:34:56.000Z',
    text: `Tweet number ${id}`,
    media: [],
    url: `https://x.com/someuser/status/${id}`,
    ...overrides,
  };
}

function stagePending(env: Env, b: Bookmark, enrichment?: object): void {
  writeFileSync(join(env.paths.pendingDir, `${b.id}.json`), JSON.stringify(b));
  if (enrichment) {
    writeFileSync(
      join(env.paths.pendingDir, `${b.id}.enrichment.json`),
      JSON.stringify(enrichment),
    );
  }
}

function noteFiles(env: Env): string[] {
  return readdirSync(env.noteDir).filter((f) => f.endsWith('.md'));
}

const run = (env: Env) =>
  processPending(env.config, { ...env.paths, now: () => '2026-07-12T10:00:00.000Z' });

describe('processPending', () => {
  it('writes a note per pending bookmark, updates state, clears pending', async () => {
    const env = makeEnv();
    stagePending(env, bookmark('111'), { summary: 'Sum.', tags: ['dev'] });
    stagePending(env, bookmark('222'));

    const result = await run(env);

    expect(result).toEqual({ written: 2, skipped: 0, failed: 0 });
    expect(noteFiles(env)).toHaveLength(2);
    expect(readdirSync(env.paths.pendingDir)).toHaveLength(0);
    expect(SyncState.load(env.paths.stateFile).has('111')).toBe(true);

    const note = readFileSync(
      join(env.noteDir, '2026-07-10 @someuser Tweet number 111.md'),
      'utf8',
    );
    expect(note).toContain('Sum.');
    expect(note).toContain('- dev');
  });

  it('is idempotent — a second run over re-staged bookmarks writes nothing', async () => {
    const env = makeEnv();
    stagePending(env, bookmark('111'));
    await run(env);

    stagePending(env, bookmark('111'));
    const second = await run(env);

    expect(second).toEqual({ written: 0, skipped: 1, failed: 0 });
    expect(noteFiles(env)).toHaveLength(1);
    expect(readdirSync(env.paths.pendingDir)).toHaveLength(0);
  });

  it('recovers from a crash between note write and state update — no duplicate, state backfilled', async () => {
    const env = makeEnv();
    // Simulate the crash aftermath: note exists in the vault, state was never updated.
    mkdirSync(env.noteDir, { recursive: true });
    writeFileSync(
      join(env.noteDir, 'manually named note.md'),
      '---\nx_id: "111"\nauthor: "@someuser"\n---\n\nTweet number 111\n',
    );
    stagePending(env, bookmark('111'));

    const result = await run(env);

    expect(result).toEqual({ written: 0, skipped: 1, failed: 0 });
    expect(noteFiles(env)).toHaveLength(1);
    expect(SyncState.load(env.paths.stateFile).has('111')).toBe(true);
  });

  it('never overwrites an existing note — filename collisions get a numeric suffix', async () => {
    const env = makeEnv();
    stagePending(env, bookmark('111', { text: 'Same text' }));
    await run(env);
    stagePending(env, bookmark('222', { text: 'Same text' }));

    await run(env);

    const files = noteFiles(env).sort();
    expect(files).toEqual([
      '2026-07-10 @someuser Same text 2.md',
      '2026-07-10 @someuser Same text.md',
    ]);
  });

  it('a failing bookmark is kept in pending and counted, without blocking others', async () => {
    const env = makeEnv();
    writeFileSync(join(env.paths.pendingDir, '999.json'), '{ broken json');
    stagePending(env, bookmark('111'));

    const result = await run(env);

    expect(result).toEqual({ written: 1, skipped: 0, failed: 1 });
    expect(existsSync(join(env.paths.pendingDir, '999.json'))).toBe(true);
  });

  it('returns zeros when there is nothing pending', async () => {
    const env = makeEnv();
    expect(await run(env)).toEqual({ written: 0, skipped: 0, failed: 0 });
  });
});
