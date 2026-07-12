import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Config } from './config.js';
import type { Bookmark, MediaRef } from './types.js';

export type Fetcher = (url: string) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

function extensionOf(url: string, fallback: string): string {
  try {
    const ext = extname(new URL(url).pathname).replace('.', '');
    return ext || fallback;
  } catch {
    return fallback;
  }
}

/**
 * Download a bookmark's media into the vault assets folder as `<id>_<n>.<ext>`.
 * Existing files are never re-downloaded or overwritten. A failed download is
 * not a sync failure — the returned ref simply keeps only the remote URL.
 */
export async function downloadMedia(
  bookmark: Bookmark,
  assetsDir: string,
  mediaMode: Config['mediaMode'],
  fetcher: Fetcher = fetch,
): Promise<MediaRef[]> {
  if (bookmark.media.length === 0) return [];
  mkdirSync(assetsDir, { recursive: true });

  const results: MediaRef[] = [];
  for (const [index, ref] of bookmark.media.entries()) {
    const wantVideo = mediaMode === 'full' && ref.videoUrl !== undefined;
    const sourceUrl = wantVideo ? ref.videoUrl! : ref.url;
    const ext = extensionOf(sourceUrl, wantVideo ? 'mp4' : 'jpg');
    const filename = `${bookmark.id}_${index + 1}.${ext}`;
    const target = join(assetsDir, filename);
    const updated: MediaRef = { ...ref };

    if (existsSync(target)) {
      updated.local = filename;
    } else {
      try {
        const response = await fetcher(sourceUrl);
        if (response.ok) {
          const bytes = Buffer.from(await response.arrayBuffer());
          const tmp = `${target}.tmp`;
          writeFileSync(tmp, bytes);
          renameSync(tmp, target);
          updated.local = filename;
        }
      } catch {
        // network failure — note keeps the remote URL as fallback
      }
    }
    results.push(updated);
  }
  return results;
}
