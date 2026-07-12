import type { Bookmark, MediaRef } from './types.js';

/**
 * Parsers for X's GraphQL payloads (Bookmarks timeline, TweetDetail).
 * Everything is defensive: X's schema drifts, and a partial parse with
 * skipped entries beats a crash. Selector-level breakage lands here, so
 * this file is the primary target of the skill's self-repair protocol.
 */

interface RawUrl {
  url?: string;
  expanded_url?: string;
}

interface RawUser {
  legacy?: { screen_name?: string; name?: string };
  core?: { screen_name?: string; name?: string };
}

interface RawVariant {
  content_type?: string;
  bitrate?: number;
  url?: string;
}

interface RawMedia {
  type?: string;
  url?: string;
  media_url_https?: string;
  video_info?: { variants?: RawVariant[] };
}

interface RawTweet {
  __typename?: string;
  tweet?: RawTweet;
  rest_id?: string;
  core?: { user_results?: { result?: RawUser } };
  note_tweet?: {
    note_tweet_results?: {
      result?: { text?: string; entity_set?: { urls?: RawUrl[] } };
    };
  };
  quoted_status_result?: { result?: RawTweet };
  legacy?: {
    full_text?: string;
    created_at?: string;
    conversation_id_str?: string;
    entities?: { urls?: RawUrl[] };
    extended_entities?: { media?: RawMedia[] };
  };
}

export interface ParsedPage {
  bookmarks: Bookmark[];
  /** Entries present in the payload that could not be parsed (tombstones, schema drift). */
  skipped: number;
}

/** Depth-first search for `tweet_results.result` objects, preserving document order. */
function collectTweetResults(node: unknown, out: RawTweet[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectTweetResults(item, out);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const record = node as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (key === 'tweet_results') {
      const result = (value as { result?: unknown })?.result;
      if (typeof result === 'object' && result !== null) {
        out.push(result as RawTweet);
      }
      continue; // quoted tweets nest tweet_results too — handled per-tweet, not globally
    }
    if (key === 'quoted_status_result') continue;
    collectTweetResults(value, out);
  }
}

function userOf(raw: RawTweet): { handle: string; name: string } | undefined {
  const user = raw.core?.user_results?.result;
  const handle = user?.legacy?.screen_name ?? user?.core?.screen_name;
  const name = user?.legacy?.name ?? user?.core?.name ?? handle;
  return handle ? { handle, name: name ?? handle } : undefined;
}

function expandUrls(text: string, urlSets: (RawUrl[] | undefined)[]): string {
  let result = text;
  for (const urls of urlSets) {
    for (const { url, expanded_url } of urls ?? []) {
      if (url && expanded_url) result = result.replaceAll(url, expanded_url);
    }
  }
  return result;
}

function stripMediaUrls(text: string, media: RawMedia[]): string {
  let result = text;
  for (const m of media) {
    if (m.url) result = result.replaceAll(m.url, '');
  }
  return result.trim();
}

function mapMedia(media: RawMedia[]): MediaRef[] {
  const refs: MediaRef[] = [];
  for (const m of media) {
    if (!m.media_url_https) continue;
    if (m.type === 'photo') {
      refs.push({ type: 'photo', url: m.media_url_https });
      continue;
    }
    if (m.type === 'video' || m.type === 'animated_gif') {
      const mp4s = (m.video_info?.variants ?? []).filter(
        (v): v is RawVariant & { url: string } =>
          v.content_type === 'video/mp4' && typeof v.url === 'string',
      );
      const best = mp4s.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
      const ref: MediaRef = {
        type: m.type === 'video' ? 'video' : 'gif',
        url: m.media_url_https,
      };
      if (best) ref.videoUrl = best.url;
      refs.push(ref);
    }
  }
  return refs;
}

function tweetUrl(handle: string, id: string): string {
  return `https://x.com/${handle}/status/${id}`;
}

export function parseTweet(rawInput: RawTweet): Bookmark | undefined {
  const raw = rawInput.tweet ?? rawInput; // unwrap TweetWithVisibilityResults
  const id = raw.rest_id;
  const legacy = raw.legacy;
  const author = userOf(raw);
  if (!id || !legacy || !author) return undefined;

  const media = legacy.extended_entities?.media ?? [];
  const noteResult = raw.note_tweet?.note_tweet_results?.result;
  const baseText = noteResult?.text ?? legacy.full_text ?? '';
  const text = stripMediaUrls(
    expandUrls(baseText, [legacy.entities?.urls, noteResult?.entity_set?.urls]),
    media,
  );

  const createdAtMs = legacy.created_at ? Date.parse(legacy.created_at) : NaN;

  const bookmark: Bookmark = {
    id,
    author,
    createdAt: Number.isNaN(createdAtMs)
      ? new Date(0).toISOString()
      : new Date(createdAtMs).toISOString(),
    text,
    media: mapMedia(media),
    url: tweetUrl(author.handle, id),
  };
  if (legacy.conversation_id_str) bookmark.conversationId = legacy.conversation_id_str;

  const quoted = raw.quoted_status_result?.result
    ? parseTweet(raw.quoted_status_result.result)
    : undefined;
  if (quoted) {
    bookmark.quoted = { authorHandle: quoted.author.handle, text: quoted.text, url: quoted.url };
  }
  return bookmark;
}

export function parseBookmarksResponse(payload: unknown): ParsedPage {
  const rawTweets: RawTweet[] = [];
  collectTweetResults(payload, rawTweets);
  const bookmarks: Bookmark[] = [];
  let skipped = 0;
  for (const raw of rawTweets) {
    const bookmark = parseTweet(raw);
    if (bookmark) bookmarks.push(bookmark);
    else skipped += 1;
  }
  return { bookmarks, skipped };
}

/**
 * Extract the author's own thread continuation from a TweetDetail payload:
 * same conversation, same author, after the root tweet, ordered by ID.
 */
export function parseTweetDetail(
  payload: unknown,
  rootId: string,
  authorHandle: string,
): string[] {
  const rawTweets: RawTweet[] = [];
  collectTweetResults(payload, rawTweets);
  return rawTweets
    .map((raw) => parseTweet(raw))
    .filter((b): b is Bookmark => b !== undefined)
    .filter(
      (b) =>
        b.id !== rootId &&
        b.conversationId === rootId &&
        b.author.handle === authorHandle,
    )
    .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
    .map((b) => b.text);
}
