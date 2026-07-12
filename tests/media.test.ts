import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadMedia, type Fetcher } from '../src/media.js';
import type { Bookmark } from '../src/types.js';

const tempDirs: string[] = [];

function tempAssetsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'xbm-media-'));
  tempDirs.push(dir);
  return join(dir, 'assets');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function okFetcher(body = 'IMAGEBYTES'): Fetcher {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer,
  }));
}

function bookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return {
    id: '111',
    author: { handle: 'u', name: 'U' },
    createdAt: '2026-07-10T12:00:00.000Z',
    text: 'text',
    media: [
      { type: 'photo', url: 'https://pbs.twimg.com/media/photo1.jpg' },
      {
        type: 'video',
        url: 'https://pbs.twimg.com/media/thumb2.jpg',
        videoUrl: 'https://video.twimg.com/high.mp4',
      },
    ],
    url: 'https://x.com/u/status/111',
    ...overrides,
  };
}

describe('downloadMedia', () => {
  it('downloads media as <id>_<n>.<ext> and marks refs local', async () => {
    const dir = tempAssetsDir();
    const refs = await downloadMedia(bookmark(), dir, 'thumbnail', okFetcher());

    expect(refs[0]!.local).toBe('111_1.jpg');
    expect(refs[1]!.local).toBe('111_2.jpg'); // thumbnail mode: video → thumbnail image
    expect(readFileSync(join(dir, '111_1.jpg'), 'utf8')).toBe('IMAGEBYTES');
  });

  it('downloads the mp4 in full mediaMode', async () => {
    const dir = tempAssetsDir();
    const refs = await downloadMedia(bookmark(), dir, 'full', okFetcher());
    expect(refs[1]!.local).toBe('111_2.mp4');
  });

  it('never re-downloads or overwrites an existing asset', async () => {
    const dir = tempAssetsDir();
    await downloadMedia(bookmark(), dir, 'thumbnail', okFetcher());
    writeFileSync(join(dir, '111_1.jpg'), 'USER EDITED');

    const fetcher = okFetcher('NEW BYTES');
    const refs = await downloadMedia(bookmark(), dir, 'thumbnail', fetcher);

    expect(readFileSync(join(dir, '111_1.jpg'), 'utf8')).toBe('USER EDITED');
    expect(refs[0]!.local).toBe('111_1.jpg');
    expect(fetcher).toHaveBeenCalledTimes(0);
  });

  it('degrades gracefully on download failure — ref keeps remote URL, no local set', async () => {
    const dir = tempAssetsDir();
    const failing: Fetcher = async () => ({
      ok: false,
      status: 403,
      arrayBuffer: async () => new ArrayBuffer(0),
    });

    const refs = await downloadMedia(bookmark(), dir, 'thumbnail', failing);

    expect(refs[0]!.local).toBeUndefined();
    expect(refs[0]!.url).toBe('https://pbs.twimg.com/media/photo1.jpg');
    expect(existsSync(join(dir, '111_1.jpg'))).toBe(false);
  });

  it('does not mutate the input refs', async () => {
    const b = bookmark();
    await downloadMedia(b, tempAssetsDir(), 'thumbnail', okFetcher());
    expect(b.media[0]!.local).toBeUndefined();
  });
});
