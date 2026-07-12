import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const tempDirs: string[] = [];

function writeTempConfig(contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'xbm-config-'));
  tempDirs.push(dir);
  const path = join(dir, 'config.json');
  writeFileSync(path, contents);
  return path;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('loadConfig', () => {
  it('loads a valid config and applies defaults for optional fields', () => {
    const path = writeTempConfig(JSON.stringify({ vaultPath: '/some/vault' }));

    const config = loadConfig(path);

    expect(config.vaultPath).toBe('/some/vault');
    expect(config.folderName).toBe('X Bookmarks');
    expect(config.syncIntervalMinutes).toBe(30);
    expect(config.mediaMode).toBe('thumbnail');
  });

  it('respects explicitly configured values', () => {
    const path = writeTempConfig(
      JSON.stringify({
        vaultPath: '/some/vault',
        folderName: 'Tweets',
        syncIntervalMinutes: 15,
        mediaMode: 'full',
      }),
    );

    const config = loadConfig(path);

    expect(config.folderName).toBe('Tweets');
    expect(config.syncIntervalMinutes).toBe(15);
    expect(config.mediaMode).toBe('full');
  });

  it('rejects a missing or empty vaultPath with an actionable message', () => {
    const path = writeTempConfig(JSON.stringify({ vaultPath: '' }));

    expect(() => loadConfig(path)).toThrow(/vaultPath/);
    expect(() => loadConfig(path)).toThrow(/config\.json/);
  });

  it('rejects an invalid mediaMode', () => {
    const path = writeTempConfig(
      JSON.stringify({ vaultPath: '/some/vault', mediaMode: 'hologram' }),
    );

    expect(() => loadConfig(path)).toThrow(/mediaMode/);
  });

  it('reports a clear error when the config file does not exist', () => {
    expect(() => loadConfig('/nonexistent/config.json')).toThrow(
      /\/nonexistent\/config\.json/,
    );
  });

  it('reports a clear error when the config file is not valid JSON', () => {
    const path = writeTempConfig('{ not json');

    expect(() => loadConfig(path)).toThrow(/not valid JSON/);
  });
});
