import { describe, expect, it } from 'vitest';
import { generatePlist, LABEL } from '../scripts/install-service.js';

describe('generatePlist', () => {
  const plist = generatePlist({
    projectDir: '/Users/me/Projects/twitter-bookmarks',
    intervalSeconds: 1800,
    pathEnv: '/usr/local/bin:/usr/bin:/bin',
  });

  it('produces a valid LaunchAgent definition (golden)', () => {
    expect(plist).toMatchSnapshot();
  });

  it('wires the wrapper script, interval, and PATH', () => {
    expect(plist).toContain(`<string>${LABEL}</string>`);
    expect(plist).toContain('scripts/sync-wrapper.sh</string>');
    expect(plist).toContain('<integer>1800</integer>');
    expect(plist).toContain('<string>/usr/local/bin:/usr/bin:/bin</string>');
    expect(plist).toContain('<key>RunAtLoad</key>');
  });
});
