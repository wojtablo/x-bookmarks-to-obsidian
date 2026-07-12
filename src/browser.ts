import { resolve } from 'node:path';
import { chromium, type BrowserContext } from 'playwright';

export const PROFILE_DIR = resolve('profile');

export async function launchProfile(options: {
  headless: boolean;
}): Promise<BrowserContext> {
  return chromium.launchPersistentContext(PROFILE_DIR, {
    headless: options.headless,
    viewport: { width: 1280, height: 900 },
    // Hide the default automation fingerprint (navigator.webdriver) — X's risk
    // engine limits logins/sessions from obviously automated browsers.
    args: ['--disable-blink-features=AutomationControlled'],
  });
}

export async function isLoggedIn(context: BrowserContext): Promise<boolean> {
  const cookies = await context.cookies('https://x.com');
  return cookies.some((cookie) => cookie.name === 'auth_token');
}

export function isLoginUrl(url: string): boolean {
  return /\/login|\/i\/flow\/login/.test(url);
}
