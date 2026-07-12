import { createInterface } from 'node:readline/promises';
import { isLoginUrl, launchProfile } from '../src/browser.js';

/**
 * Import an existing X session from your daily browser instead of logging in
 * through the automated one — sidesteps X's "temporarily limited your login"
 * wall entirely, because no login attempt is ever made.
 *
 * Where to find the values (in the browser where you are logged into x.com):
 *   Chrome/Edge/Brave: DevTools (F12) → Application → Cookies → https://x.com
 *   Firefox:           DevTools → Storage → Cookies → https://x.com
 *   Safari:            Web Inspector → Storage → Cookies
 * Copy the VALUE of `auth_token` (long hex string) and of `ct0`.
 */

const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log('Import an X session from your daily browser (see script header for where to find cookies).\n');
const authToken = (await rl.question('auth_token value: ')).trim();
const ct0 = (await rl.question('ct0 value (recommended, Enter to skip): ')).trim();
rl.close();

if (!authToken) {
  console.error('auth_token is required.');
  process.exit(1);
}

const inSixMonths = Math.floor(Date.now() / 1000) + 180 * 24 * 3600;
const cookieBase = { domain: '.x.com', path: '/', expires: inSixMonths, secure: true };
const cookies = [
  { ...cookieBase, name: 'auth_token', value: authToken, httpOnly: true, sameSite: 'None' as const },
  ...(ct0
    ? [{ ...cookieBase, name: 'ct0', value: ct0, httpOnly: false, sameSite: 'Lax' as const }]
    : []),
];

const context = await launchProfile({ headless: true });
try {
  await context.addCookies(cookies);
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForTimeout(4000);

  if (isLoginUrl(page.url())) {
    console.error(
      '\nX rejected the imported session — the cookie value is wrong, truncated, or expired.\nCopy auth_token again (double-click the value field to select all of it) and retry.',
    );
    process.exitCode = 1;
  } else {
    console.log('\nSession imported and verified — profile/ is ready. Next: npm run fetch -- --limit 3');
  }
} finally {
  await context.close();
}
