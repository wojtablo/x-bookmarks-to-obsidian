import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { renderNote } from '../src/note-writer.js';
import type { Bookmark, Enrichment } from '../src/types.js';

const SYNCED_AT = '2026-07-12T10:00:00.000Z';

function bookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return {
    id: '1879000000000000001',
    author: { handle: 'someuser', name: 'Some User' },
    createdAt: '2026-07-10T12:34:56.000Z',
    text: 'A thought about software.',
    media: [],
    url: 'https://x.com/someuser/status/1879000000000000001',
    ...overrides,
  };
}

function enrichment(overrides: Partial<Enrichment> = {}): Enrichment {
  return { summary: 'A short summary.', tags: ['software'], ...overrides };
}

function frontmatterOf(note: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(note);
  if (!match) throw new Error('no frontmatter block found');
  return parse(match[1]!) as Record<string, unknown>;
}

describe('renderNote', () => {
  it('renders a plain tweet (golden)', () => {
    expect(renderNote(bookmark(), enrichment(), SYNCED_AT)).toMatchSnapshot();
  });

  it('renders a thread with unrolled parts (golden)', () => {
    const note = renderNote(
      bookmark({ thread: ['Second tweet of the thread.', 'Third tweet.'] }),
      enrichment(),
      SYNCED_AT,
    );
    expect(note).toContain('Second tweet of the thread.');
    expect(note).toContain('Third tweet.');
    expect(note).toMatchSnapshot();
  });

  it('renders media embeds — local asset when downloaded, remote URL otherwise (golden)', () => {
    const note = renderNote(
      bookmark({
        media: [
          { type: 'photo', url: 'https://pbs.twimg.com/a.jpg', local: '1879000000000000001_1.jpg' },
          { type: 'photo', url: 'https://pbs.twimg.com/b.jpg' },
        ],
      }),
      enrichment(),
      SYNCED_AT,
    );
    expect(note).toContain('![[assets/1879000000000000001_1.jpg]]');
    expect(note).toContain('![](https://pbs.twimg.com/b.jpg)');
    expect(note).toMatchSnapshot();
  });

  it('renders a quoted tweet as a blockquote (golden)', () => {
    const note = renderNote(
      bookmark({
        quoted: {
          authorHandle: 'original',
          text: 'The original take.',
          url: 'https://x.com/original/status/42',
        },
      }),
      enrichment(),
      SYNCED_AT,
    );
    expect(note).toContain('@original');
    expect(note).toMatchSnapshot();
  });

  it('keeps x_id a string in frontmatter so Obsidian never coerces it to a number', () => {
    const fm = frontmatterOf(renderNote(bookmark(), enrichment(), SYNCED_AT));
    expect(fm['x_id']).toBe('1879000000000000001');
    expect(typeof fm['x_id']).toBe('string');
  });

  it('survives hostile text in frontmatter-adjacent fields', () => {
    const hostile = bookmark({
      author: { handle: 'evil', name: 'Name: with "quotes"\nand --- newlines 🎉' },
      text: '---\ntext that looks like frontmatter: yes\n...',
    });
    const note = renderNote(hostile, enrichment({ summary: 'Line one\nline two' }), SYNCED_AT);
    const fm = frontmatterOf(note);
    expect(fm['author_name']).toBe('Name: with "quotes"\nand --- newlines 🎉');
    expect(fm['url']).toBe(hostile.url);
  });

  it('omits the summary callout when there is no summary', () => {
    const note = renderNote(bookmark(), { tags: [] }, SYNCED_AT);
    expect(note).not.toContain('[!summary]');
  });

  it('always includes the x-bookmark base tag', () => {
    const fm = frontmatterOf(renderNote(bookmark(), { tags: ['extra'] }, SYNCED_AT));
    expect(fm['tags']).toEqual(['x-bookmark', 'extra']);
  });
});
