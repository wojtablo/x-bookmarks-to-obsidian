import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';

const MESSAGES: Record<string, string> = {
  'login-required': [
    'The X session has expired, so bookmark syncing is paused.',
    '',
    'On the dedicated machine, run:',
    '',
    '```',
    'npm run session:import',
    '```',
    '',
    'and paste the auth_token / ct0 cookies from a browser where you are logged in',
    '(or use `npm run login` for an interactive login), then delete this note.',
  ].join('\n'),
};

const type = process.argv[2] ?? 'unknown';
const config = loadConfig();
const systemDir = join(config.vaultPath, config.folderName, '_system');
mkdirSync(systemDir, { recursive: true });

const today = new Date().toISOString().slice(0, 10);
const path = join(systemDir, `ALERT ${type} ${today}.md`);
if (existsSync(path)) {
  console.log(`alert already present: ${path}`);
  process.exit(0);
}

const body =
  MESSAGES[type] ?? 'Bookmark sync hit a problem — see logs/sync.log on the dedicated machine.';
writeFileSync(
  path,
  `---\ntags:\n  - x-bookmark\n  - alert\n---\n\n# Sync alert: ${type}\n\n${body}\n`,
);
console.log(`alert written: ${path}`);
