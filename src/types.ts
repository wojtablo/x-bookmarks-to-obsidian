export interface MediaRef {
  type: 'photo' | 'video' | 'gif';
  /** Remote URL of the image (or video thumbnail). */
  url: string;
  /** Best-quality video URL — only for video/gif. */
  videoUrl?: string;
  /** Filename inside the vault assets folder once downloaded. */
  local?: string;
}

export interface QuotedTweet {
  authorHandle: string;
  text: string;
  url: string;
}

export interface Bookmark {
  /** Immutable tweet status ID — the dedupe primary key. */
  id: string;
  author: { handle: string; name: string };
  /** ISO 8601. */
  createdAt: string;
  text: string;
  /** Subsequent tweets when the bookmark is part of the author's own thread. */
  thread?: string[];
  media: MediaRef[];
  quoted?: QuotedTweet;
  url: string;
  /** Conversation root ID — used by fetch to unroll threads; not rendered. */
  conversationId?: string;
}

export interface Enrichment {
  summary?: string;
  tags: string[];
}
