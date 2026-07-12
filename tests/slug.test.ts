import { describe, expect, it } from 'vitest';
import { noteFilename, slugify } from '../src/slug.js';
import type { Bookmark } from '../src/types.js';

function bookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return {
    id: '1879000000000000001',
    author: { handle: 'someuser', name: 'Some User' },
    createdAt: '2026-07-10T12:34:56.000Z',
    text: 'A thought about software',
    media: [],
    url: 'https://x.com/someuser/status/1879000000000000001',
    ...overrides,
  };
}

describe('slugify', () => {
  it('strips filesystem- and Obsidian-unsafe characters', () => {
    expect(slugify('a/b\\c:d*e?f"g<h>i|j#k^l[m]n')).not.toMatch(/[\\/:*?"<>|#^[\]]/);
  });

  it('removes URLs from the slug', () => {
    expect(slugify('check this https://t.co/abc123 out')).toBe('check this out');
  });

  it('truncates long text at a word boundary within the limit', () => {
    const slug = slugify('word '.repeat(50), 60);
    expect(slug.length).toBeLessThanOrEqual(60);
    expect(slug.endsWith('word')).toBe(true);
  });

  it('is deterministic', () => {
    expect(slugify('Same input!')).toBe(slugify('Same input!'));
  });

  it('strips trailing periods so filenames never end in a dot', () => {
    expect(slugify('A complete sentence.')).toBe('A complete sentence');
  });
});

describe('noteFilename', () => {
  it('formats as "YYYY-MM-DD @handle slug.md"', () => {
    expect(noteFilename(bookmark())).toBe(
      '2026-07-10 @someuser A thought about software.md',
    );
  });

  it('falls back to the tweet ID when text yields an empty slug', () => {
    expect(noteFilename(bookmark({ text: 'https://t.co/onlyalink' }))).toBe(
      '2026-07-10 @someuser 1879000000000000001.md',
    );
  });
});
