import type { Bookmark } from './types.js';

const UNSAFE_CHARS = /[\\/:*?"<>|#^[\]{}]/g;

export function slugify(text: string, maxLen = 60): string {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(UNSAFE_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const trimTrailingDots = (s: string) => s.replace(/[.\s]+$/, '');
  if (cleaned.length <= maxLen) return trimTrailingDots(cleaned);
  const cut = cleaned.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return trimTrailingDots(lastSpace > maxLen / 2 ? cut.slice(0, lastSpace) : cut);
}

export function noteFilename(bookmark: Bookmark): string {
  const date = bookmark.createdAt.slice(0, 10);
  const slug = slugify(bookmark.text) || bookmark.id;
  return `${date} @${bookmark.author.handle} ${slug}.md`;
}
