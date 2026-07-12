import { resolve } from 'node:path';
import { loadConfig } from '../src/config.js';
import { processPending } from '../src/sync.js';

const config = loadConfig();
const result = await processPending(config, {
  pendingDir: resolve('out/pending'),
  stateFile: resolve('state/synced.json'),
});
console.log(`written=${result.written} skipped=${result.skipped} failed=${result.failed}`);
if (result.failed > 0) process.exitCode = 1;
