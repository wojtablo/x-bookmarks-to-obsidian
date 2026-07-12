import { execSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';

export const LABEL = 'com.wojciechmikolajewski.x-bookmarks-sync';

export function generatePlist(options: {
  projectDir: string;
  intervalSeconds: number;
  pathEnv: string;
}): string {
  const { projectDir, intervalSeconds, pathEnv } = options;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${projectDir}/scripts/sync-wrapper.sh</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${projectDir}</string>
  <key>StartInterval</key>
  <integer>${intervalSeconds}</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${projectDir}/logs/launchd.log</string>
  <key>StandardErrorPath</key>
  <string>${projectDir}/logs/launchd.log</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${pathEnv}</string>
  </dict>
</dict>
</plist>
`;
}

function main(): void {
  const uid = process.getuid?.();
  if (uid === undefined) throw new Error('cannot determine uid');
  const plistPath = join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);

  if (process.argv.includes('--uninstall')) {
    try {
      execSync(`launchctl bootout gui/${uid}/${LABEL}`, { stdio: 'ignore' });
    } catch {
      // not loaded — fine
    }
    rmSync(plistPath, { force: true });
    console.log(`service uninstalled (${LABEL})`);
    return;
  }

  const config = loadConfig(); // fails fast if vaultPath is not configured
  const projectDir = resolve('.');
  mkdirSync(join(projectDir, 'logs'), { recursive: true });
  mkdirSync(dirname(plistPath), { recursive: true });

  let claudeDir = '';
  try {
    claudeDir = dirname(execSync('which claude', { encoding: 'utf8' }).trim());
  } catch {
    console.warn('warning: `claude` not found on PATH — the skill step will fail until it is installed');
  }
  const pathEnv = [
    dirname(process.execPath),
    claudeDir,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ]
    .filter(Boolean)
    .join(':');

  writeFileSync(
    plistPath,
    generatePlist({
      projectDir,
      intervalSeconds: config.syncIntervalMinutes * 60,
      pathEnv,
    }),
  );
  try {
    execSync(`launchctl bootout gui/${uid}/${LABEL}`, { stdio: 'ignore' });
  } catch {
    // was not loaded — fine
  }
  execSync(`launchctl bootstrap gui/${uid} ${plistPath}`);
  console.log(
    `service installed and loaded (${LABEL}), every ${config.syncIntervalMinutes} min\nlogs: ${projectDir}/logs/sync.log`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
