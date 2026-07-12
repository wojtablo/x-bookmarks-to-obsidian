import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Config {
  /** Absolute path to the Obsidian vault root. */
  vaultPath: string;
  /** Folder inside the vault where bookmark notes are written. */
  folderName: string;
  syncIntervalMinutes: number;
  /** thumbnail: images + video thumbnails; full: also download video files. */
  mediaMode: 'thumbnail' | 'full';
}

const DEFAULTS = {
  folderName: 'X Bookmarks',
  syncIntervalMinutes: 30,
  mediaMode: 'thumbnail',
} as const;

const MEDIA_MODES: ReadonlySet<string> = new Set(['thumbnail', 'full']);

export function loadConfig(path = resolve('config.json')): Config {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (cause) {
    throw new Error(`cannot read config file ${path}: ${(cause as Error).message}`, {
      cause,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`config file ${path} is not valid JSON`);
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`config file ${path} must contain a JSON object`);
  }
  const data = parsed as Record<string, unknown>;

  const vaultPath = data['vaultPath'];
  if (typeof vaultPath !== 'string' || vaultPath.trim() === '') {
    throw new Error(
      `vaultPath is not set — edit config.json and set it to your Obsidian vault's absolute path`,
    );
  }

  const folderName = data['folderName'] ?? DEFAULTS.folderName;
  if (typeof folderName !== 'string' || folderName.trim() === '') {
    throw new Error(`folderName must be a non-empty string`);
  }

  const syncIntervalMinutes = data['syncIntervalMinutes'] ?? DEFAULTS.syncIntervalMinutes;
  if (typeof syncIntervalMinutes !== 'number' || syncIntervalMinutes <= 0) {
    throw new Error(`syncIntervalMinutes must be a positive number`);
  }

  const mediaMode = data['mediaMode'] ?? DEFAULTS.mediaMode;
  if (typeof mediaMode !== 'string' || !MEDIA_MODES.has(mediaMode)) {
    throw new Error(`mediaMode must be "thumbnail" or "full"`);
  }

  return {
    vaultPath,
    folderName,
    syncIntervalMinutes,
    mediaMode: mediaMode as Config['mediaMode'],
  };
}
