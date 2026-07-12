import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SyncState } from '../src/state.js';

const tempDirs: string[] = [];

function tempStatePath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'xbm-state-'));
  tempDirs.push(dir);
  return join(dir, 'state', 'synced.json');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('SyncState', () => {
  it('starts empty when no state file exists', () => {
    const state = SyncState.load(tempStatePath());
    expect(state.size).toBe(0);
    expect(state.has('123')).toBe(false);
  });

  it('persists added IDs and reloads them', () => {
    const path = tempStatePath();
    const state = SyncState.load(path);
    state.add('111', '222');

    const reloaded = SyncState.load(path);
    expect(reloaded.has('111')).toBe(true);
    expect(reloaded.has('222')).toBe(true);
    expect(reloaded.size).toBe(2);
  });

  it('adding already-known IDs is a no-op', () => {
    const path = tempStatePath();
    const state = SyncState.load(path);
    state.add('111');
    state.add('111');
    expect(state.size).toBe(1);
    expect(SyncState.load(path).size).toBe(1);
  });

  it('writes atomically — no partial state file is left behind', () => {
    const path = tempStatePath();
    const state = SyncState.load(path);
    state.add('111');
    // The temp file used for atomic replacement must not linger.
    expect(() => readFileSync(`${path}.tmp`)).toThrow();
    expect(JSON.parse(readFileSync(path, 'utf8')).ids).toEqual(['111']);
  });

  it('rejects a corrupt state file with a message pointing to state:rebuild', () => {
    const path = tempStatePath();
    const state = SyncState.load(path);
    state.add('111');
    writeFileSync(path, '{ broken');

    expect(() => SyncState.load(path)).toThrow(/state:rebuild/);
  });

  it('rejects a state file with an unexpected shape', () => {
    const path = tempStatePath();
    SyncState.load(path).add('111');
    writeFileSync(path, JSON.stringify({ version: 1, ids: 'nope' }));

    expect(() => SyncState.load(path)).toThrow(/state:rebuild/);
  });
});
