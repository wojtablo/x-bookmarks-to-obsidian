import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page, Response } from 'playwright';
import { isLoggedIn, isLoginUrl, launchProfile } from '../src/browser.js';
import { filterNew } from '../src/early-stop.js';
import { parseBookmarksResponse, parseTweetDetail } from '../src/extract.js';
import { SyncState } from '../src/state.js';
import type { Bookmark } from '../src/types.js';

/** Exit codes are a contract with sync-wrapper.sh and the skill. */
export const EXIT_OK = 0;
export const EXIT_LOGIN_REQUIRED = 2;
export const EXIT_SCRAPE_FAILURE = 3;

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const numericFlag = (name: string): number | undefined => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : Number(args[index + 1]);
};
const limit = numericFlag('--limit');
const noStop = flag('--no-stop');
const paced = flag('--paced');
const withThreads = !flag('--no-threads');

const BOOKMARKS_URL = 'https://x.com/i/bookmarks';
const GRAPHQL_BOOKMARKS = /\/graphql\/[^/]+\/Bookmarks/;
const GRAPHQL_TWEET_DETAIL = /\/graphql\/[^/]+\/TweetDetail/;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pacedDelay(baseMs: number): Promise<void> {
  return delay(paced ? baseMs + Math.random() * 2.5 * baseMs : baseMs);
}

async function waitUntil(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await delay(250);
  }
  return predicate();
}

async function unrollThread(page: Page, bookmark: Bookmark): Promise<void> {
  if (!bookmark.conversationId) return;
  let detailPayload: unknown;
  const handler = (response: Response) => {
    if (GRAPHQL_TWEET_DETAIL.test(response.url())) {
      void response
        .json()
        .then((payload) => {
          detailPayload = payload;
        })
        .catch(() => {});
    }
  };
  page.on('response', handler);
  try {
    await page.goto(bookmark.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await waitUntil(() => detailPayload !== undefined, 15_000);
    if (detailPayload !== undefined) {
      const thread = parseTweetDetail(
        detailPayload,
        bookmark.conversationId,
        bookmark.author.handle,
      ).filter((text) => text !== bookmark.text);
      if (thread.length > 0) bookmark.thread = thread;
    }
  } catch {
    // Threads are an enhancement — never fail the fetch over one.
  } finally {
    page.off('response', handler);
  }
}

async function main(): Promise<number> {
  const state = SyncState.load(resolve('state/synced.json'));
  const pendingDir = resolve('out/pending');
  mkdirSync(pendingDir, { recursive: true });

  const context = await launchProfile({ headless: true });
  try {
    if (!(await isLoggedIn(context))) {
      console.error('login required: no X session in profile/ — run `npm run login`');
      return EXIT_LOGIN_REQUIRED;
    }

    const page = context.pages()[0] ?? (await context.newPage());
    const order: string[] = [];
    const byId = new Map<string, Bookmark>();
    let pagesParsed = 0;

    page.on('response', (response: Response) => {
      if (!GRAPHQL_BOOKMARKS.test(response.url())) return;
      void response
        .json()
        .then((payload) => {
          const { bookmarks } = parseBookmarksResponse(payload);
          for (const bookmark of bookmarks) {
            if (!byId.has(bookmark.id)) {
              byId.set(bookmark.id, bookmark);
              order.push(bookmark.id);
            }
          }
          pagesParsed += 1;
        })
        .catch(() => {});
    });

    await page.goto(BOOKMARKS_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (isLoginUrl(page.url())) {
      console.error('login required: X redirected to the login flow — run `npm run login`');
      return EXIT_LOGIN_REQUIRED;
    }
    if (!(await waitUntil(() => pagesParsed > 0, 30_000))) {
      console.error('scrape failure: no Bookmarks GraphQL response within 30s');
      return EXIT_SCRAPE_FAILURE;
    }

    // Scroll until early-stop, the limit, or the end of the timeline.
    let idleScrolls = 0;
    while (idleScrolls < 3) {
      const { newIds, stop } = filterNew(order, (id) => state.has(id));
      if (!noStop && stop) break;
      if (limit !== undefined && newIds.length >= limit) break;

      const seenBefore = order.length;
      await page.mouse.wheel(0, 6000);
      await pacedDelay(1500);
      idleScrolls = order.length === seenBefore ? idleScrolls + 1 : 0;
    }

    const { newIds } = filterNew(order, (id) => state.has(id));
    const selected = limit !== undefined ? newIds.slice(0, limit) : newIds;

    if (withThreads) {
      for (const id of selected) {
        await unrollThread(page, byId.get(id)!);
        if (selected.length > 1) await pacedDelay(1200);
      }
    }

    for (const id of selected) {
      writeFileSync(
        join(pendingDir, `${id}.json`),
        JSON.stringify(byId.get(id), null, 2),
      );
    }
    console.log(`${selected.length} new`);
    return EXIT_OK;
  } finally {
    await context.close();
  }
}

try {
  process.exitCode = await main();
} catch (cause) {
  console.error(`scrape failure: ${(cause as Error).stack ?? String(cause)}`);
  process.exitCode = EXIT_SCRAPE_FAILURE;
}
