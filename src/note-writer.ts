import { stringify } from 'yaml';
import type { Bookmark, Enrichment } from './types.js';

function quoteBlock(text: string): string {
  return text
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
}

export function renderNote(
  bookmark: Bookmark,
  enrichment: Enrichment,
  syncedAt: string,
): string {
  const frontmatter = stringify({
    x_id: bookmark.id,
    author: `@${bookmark.author.handle}`,
    author_name: bookmark.author.name,
    date: bookmark.createdAt,
    url: bookmark.url,
    tags: ['x-bookmark', ...enrichment.tags],
    synced: syncedAt,
  });

  const parts: string[] = [];

  if (enrichment.summary) {
    parts.push(`> [!summary]\n${quoteBlock(enrichment.summary)}`);
  }

  parts.push(bookmark.text.trim());
  for (const part of bookmark.thread ?? []) {
    parts.push(part.trim());
  }

  const mediaLines = bookmark.media.map((m) =>
    m.local ? `![[assets/${m.local}]]` : `![](${m.url})`,
  );
  if (mediaLines.length > 0) parts.push(mediaLines.join('\n'));

  if (bookmark.quoted) {
    parts.push(
      `> **@${bookmark.quoted.authorHandle}:**\n${quoteBlock(bookmark.quoted.text)}\n>\n> [quoted tweet](${bookmark.quoted.url})`,
    );
  }

  parts.push(`[Original on X](${bookmark.url})`);

  return `---\n${frontmatter}---\n\n${parts.join('\n\n')}\n`;
}
