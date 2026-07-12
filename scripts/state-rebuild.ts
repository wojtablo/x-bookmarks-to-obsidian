import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig } from '../src/config.js';
import { SyncState } from '../src/state.js';
import { scanVaultIds } from '../src/vault.js';

const config = loadConfig();
const noteDir = join(config.vaultPath, config.folderName);
const stateFile = resolve('state/synced.json');

if (!existsSync(noteDir)) {
  console.error(`note folder not found: ${noteDir}`);
  process.exit(1);
}
const ids = scanVaultIds(noteDir);

if (!process.argv.includes('--yes')) {
  console.log(
    `found ${ids.size} synced notes in ${noteDir}\nre-run with --yes to overwrite ${stateFile}`,
  );
  process.exit(0);
}

SyncState.write(stateFile, ids);
console.log(`state rebuilt: ${ids.size} IDs written to ${stateFile}`);
