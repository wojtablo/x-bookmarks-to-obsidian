import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const X_ID_LINE = /^x_id: "?(\d+)"?$/m;

/**
 * Scan existing notes' frontmatter for x_id. This makes the vault itself a
 * rebuildable copy of the dedupe state — used for crash recovery during sync
 * and by state:rebuild.
 */
export function scanVaultIds(noteDir: string): Set<string> {
  const ids = new Set<string>();
  if (!existsSync(noteDir)) return ids;
  for (const file of readdirSync(noteDir)) {
    if (!file.endsWith('.md')) continue;
    const head = readFileSync(join(noteDir, file), 'utf8').slice(0, 2000);
    const match = X_ID_LINE.exec(head);
    if (match) ids.add(match[1]!);
  }
  return ids;
}
