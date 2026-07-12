import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBookmarksResponse, parseTweetDetail } from '../src/extract.js';

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8'),
  );
}

describe('parseBookmarksResponse', () => {
  const page = parseBookmarksResponse(fixture('bookmarks-page.json'));

  it('extracts bookmarks in timeline order and counts tombstones', () => {
    expect(page.bookmarks.map((b) => b.id)).toEqual([
      '1879000000000000001',
      '1879000000000000002',
    ]);
    expect(page.skipped).toBe(1);
  });

  it('parses a plain tweet: author, ISO date, expanded URLs, canonical link', () => {
    const b = page.bookmarks[0]!;
    expect(b.author).toEqual({ handle: 'someuser', name: 'Some User' });
    expect(b.createdAt).toBe('2026-07-10T12:34:56.000Z');
    expect(b.text).toBe('A thought about software. https://example.com/article');
    expect(b.url).toBe('https://x.com/someuser/status/1879000000000000001');
    expect(b.conversationId).toBe('1879000000000000001');
  });

  it('unwraps TweetWithVisibilityResults and reads the new-style user core', () => {
    const b = page.bookmarks[1]!;
    expect(b.author.handle).toBe('mediauser');
  });

  it('prefers note_tweet long text and expands its URLs', () => {
    const b = page.bookmarks[1]!;
    expect(b.text).toContain('exceeding the classic limit');
    expect(b.text).toContain('https://example.com/long-read');
    expect(b.text).not.toContain('t.co');
  });

  it('maps media: photo URL, video thumbnail plus highest-bitrate mp4', () => {
    const media = page.bookmarks[1]!.media;
    expect(media).toHaveLength(2);
    expect(media[0]).toMatchObject({
      type: 'photo',
      url: 'https://pbs.twimg.com/media/photo1.jpg',
    });
    expect(media[1]).toMatchObject({
      type: 'video',
      url: 'https://pbs.twimg.com/media/thumb2.jpg',
      videoUrl: 'https://video.twimg.com/high.mp4',
    });
  });

  it('extracts the quoted tweet', () => {
    expect(page.bookmarks[1]!.quoted).toEqual({
      authorHandle: 'original',
      text: 'The original take.',
      url: 'https://x.com/original/status/42',
    });
  });
});

describe('parseTweetDetail', () => {
  it("collects the author's own thread continuation, in order, excluding other repliers", () => {
    const thread = parseTweetDetail(
      fixture('tweet-detail.json'),
      '1879000000000000001',
      'someuser',
    );
    expect(thread).toEqual(['It continues here. (2/3)', 'And ends here. (3/3)']);
  });

  it('returns an empty thread for a tweet with no self-replies', () => {
    const thread = parseTweetDetail(
      fixture('tweet-detail.json'),
      '1879000000000000001',
      'nobody',
    );
    expect(thread).toEqual([]);
  });
});
