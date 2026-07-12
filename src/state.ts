import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const CORRUPT_HINT =
  'restore it from a backup or regenerate it from the vault with `npm run state:rebuild`';

export class SyncState {
  private constructor(
    private readonly filePath: string,
    private readonly ids: Set<string>,
  ) {}

  static load(filePath: string): SyncState {
    let raw: string;
    try {
      raw = readFileSync(filePath, 'utf8');
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
        return new SyncState(filePath, new Set());
      }
      throw new Error(`cannot read state file ${filePath}`, { cause });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      throw new Error(`state file ${filePath} is corrupt (invalid JSON) — ${CORRUPT_HINT}`, {
        cause,
      });
    }
    const ids = (parsed as { ids?: unknown }).ids;
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
      throw new Error(`state file ${filePath} has an unexpected shape — ${CORRUPT_HINT}`);
    }
    return new SyncState(filePath, new Set(ids as string[]));
  }

  /** Overwrite the state file with the given IDs (used by state:rebuild). */
  static write(filePath: string, ids: Iterable<string>): void {
    const state = new SyncState(filePath, new Set(ids));
    state.persist();
  }

  get size(): number {
    return this.ids.size;
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  add(...newIds: string[]): void {
    let changed = false;
    for (const id of newIds) {
      if (!this.ids.has(id)) {
        this.ids.add(id);
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, ids: [...this.ids] }, null, 2));
    renameSync(tmp, this.filePath);
  }
}
