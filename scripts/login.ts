import { isLoggedIn, launchProfile } from '../src/browser.js';

const LOGIN_TIMEOUT_MS = 5 * 60_000;

const context = await launchProfile({ headless: false });
try {
  if (await isLoggedIn(context)) {
    console.log('Already logged in — profile/ is ready.');
    process.exit(0);
  }

  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto('https://x.com/i/flow/login', { waitUntil: 'domcontentloaded' });
  console.log('Log in to X in the browser window (waiting up to 5 minutes)…');

  const deadline = Date.now() + LOGIN_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isLoggedIn(context)) {
      console.log('Login captured — session persisted to profile/.');
      process.exit(0);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  console.error('Timed out waiting for login.');
  process.exitCode = 1;
} finally {
  await context.close();
}
