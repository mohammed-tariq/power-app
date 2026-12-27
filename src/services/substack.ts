import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { pubHandle, topicForPub } from './readTopics';

/**
 * Substack: most of the reading list comes from Substack publications, and each one has a public archive.
 * The publications are the ones already in the user's Reading Feed (their senders), so there's no login:
 * these are plain, anonymous requests for public pages. Posts go into mail_items (kind 'read', source
 * 'substack') with their title and subtitle; the full text is only fetched when a post is about to be
 * summarised. The archive is read newest first, a few pages per run, back one year.
 */

const STATE_KEY = '@power_app_substack_pubs';
/** How far back each archive is read. */
const BACK_DAYS = 365;
/** Look for new posts at the top of each archive at most this often. */
const TOP_EVERY = 6 * 3600_000;
const PAGE = 12;
const DAY = 86_400_000;

type PubState = {
  base: string; // https://host
  name: string;
  cursor?: string | null; // next archive page going back
  done?: boolean; // reached BACK_DAYS or the first post
  topAt?: number; // last check for new posts
  failed?: number;
};
type State = Record<string, PubState>; // by handle

/** Substack's own mail, not a publication. */
const NOT_PUBS = new Set(['no-reply', 'noreply', 'post', 'support', 'info', 'hello']);

async function loadState(): Promise<State> {
  try {
    return JSON.parse((await AsyncStorage.getItem(STATE_KEY)) ?? '{}') as State;
  } catch {
    return {};
  }
}
const saveState = (s: State) => AsyncStorage.setItem(STATE_KEY, JSON.stringify(s));

/** host + path, lower case, no query or trailing slash: the same post from an email and from the archive match. */
export function urlKey(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /^https?:\/\/([^/?#]+)([^?#]*)/i.exec(url.trim());
  if (!m) return null;
  return `${m[1]!.toLowerCase().replace(/^www\./, '')}${m[2]!.replace(/\/+$/, '')}`;
}

const hostOf = (url: string | null | undefined) => (url ? (/^https?:\/\/([^/?#]+)/i.exec(url)?.[1]?.toLowerCase() ?? null) : null);

/** The publications in the reading list, from the Substack senders seen in Gmail. Adds new ones to the state. */
async function discover(db: SQLiteDatabase, state: State): Promise<void> {
  const rows = await db.getAllAsync<{ from_addr: string; from_name: string | null; post_url: string | null }>(
    "SELECT from_addr, MAX(from_name) AS from_name, MAX(post_url) AS post_url FROM mail_items WHERE kind = 'read' AND source IS NULL AND from_addr LIKE '%@substack.com' GROUP BY from_addr",
  );
  for (const r of rows) {
    const handle = pubHandle(r.from_addr, null);
    if (!handle || NOT_PUBS.has(handle) || state[handle]) continue;
    const host = hostOf(r.post_url);
    // "Alberto Romero from The Algorithmic Bridge" -> "The Algorithmic Bridge"
    const name = (r.from_name ?? handle).replace(/^.+\s+from\s+/i, '').trim();
    state[handle] = { base: `https://${host && !host.endsWith('substack.com') ? host : `${handle}.substack.com`}`, name };
  }
}

type ArchivePost = {
  id: number;
  title?: string;
  subtitle?: string | null;
  description?: string | null;
  truncated_body_text?: string | null;
  canonical_url?: string;
  post_date?: string;
  audience?: string;
  type?: string;
  wordcount?: number;
};

async function getJson<T>(url: string): Promise<{ ok: true; data: T; url: string } | { ok: false; status: number }> {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: (await res.json()) as T, url: res.url || url };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** Stores archive posts that aren't in the reading list yet. Returns how many were new. */
async function store(db: SQLiteDatabase, handle: string, pub: PubState, posts: ArchivePost[]): Promise<number> {
  const topic = topicForPub(handle) ?? null;
  const t = Date.now();
  let added = 0;
  for (const p of posts) {
    if (p.type && p.type !== 'newsletter') continue; // podcasts, threads, videos
    const key = urlKey(p.canonical_url);
    const sent = Date.parse(p.post_date ?? '');
    if (!key || !p.title || isNaN(sent)) continue;
    const have = await db.getFirstAsync<{ id: string }>('SELECT id FROM mail_items WHERE url_key = ? LIMIT 1', [key]);
    if (have) continue;
    const about = (p.subtitle || p.description || '').trim() || null;
    const res = await db.runAsync(
      `INSERT OR IGNORE INTO mail_items (id, thread_id, kind, from_name, from_addr, subject, snippet, sent_at, post_url, status, read_mins,
         source, pub, url_key, subtitle, category, paid, created_at, updated_at)
       VALUES (?, '', 'read', ?, NULL, ?, ?, ?, ?, 'pending', ?, 'substack', ?, ?, ?, ?, ?, ?, ?)`,
      [
        `ss:${p.id}`,
        pub.name,
        p.title,
        (p.truncated_body_text ?? '').slice(0, 300) || null,
        sent,
        p.canonical_url!,
        Math.max(1, Math.round((p.wordcount ?? 0) / 230)) || null,
        hostOf(pub.base),
        key,
        about,
        topic,
        p.audience && p.audience !== 'everyone' ? 1 : 0,
        t,
        t,
      ],
    );
    if (res.changes) added++;
  }
  return added;
}

let running: Promise<number> | null = null;

/**
 * Reads a little more of each publication's archive: new posts at the top (every few hours), then the next
 * page going back, until a year back. `budget` caps the requests per call. Returns how many posts were added.
 */
export function syncSubstack(db: SQLiteDatabase, budget = 24): Promise<number> {
  if (running) return running;
  running = (async () => {
    const state = await loadState();
    await discover(db, state);
    let left = budget;
    let added = 0;
    const handles = Object.keys(state).filter((h) => (state[h]!.failed ?? 0) < 3);
    // Two passes: everyone's newest first, then going back, so one big archive doesn't use the whole budget.
    for (const pass of ['top', 'back'] as const) {
      for (const h of handles) {
        if (left <= 0) break;
        const pub = state[h]!;
        if (pass === 'top' && pub.topAt && Date.now() - pub.topAt < TOP_EVERY) continue;
        if (pass === 'back' && (pub.done || !pub.cursor)) continue;
        const q = pass === 'top' ? `sort=new&limit=${PAGE}` : `sort=new&limit=${PAGE}&cursor=${encodeURIComponent(pub.cursor!)}`;
        left--;
        const r = await getJson<{ posts?: ArchivePost[]; nextCursor?: string | null } | ArchivePost[]>(`${pub.base}/api/v1/archive?${q}`);
        if (!r.ok) {
          if (r.status === 429) {
            left = 0; // slow down: try again next time
            break;
          }
          pub.failed = (pub.failed ?? 0) + 1;
          continue;
        }
        pub.failed = 0;
        // Custom domains redirect; keep the final host so the next requests go straight there.
        const finalHost = hostOf(r.url);
        if (finalHost && !pub.base.endsWith(finalHost)) pub.base = `https://${finalHost}`;
        const posts = Array.isArray(r.data) ? r.data : (r.data.posts ?? []);
        const next = Array.isArray(r.data) ? null : (r.data.nextCursor ?? null);
        added += await store(db, h, pub, posts);
        const oldest = posts.length ? Date.parse(posts[posts.length - 1]!.post_date ?? '') : NaN;
        const tooOld = !isNaN(oldest) && oldest < Date.now() - BACK_DAYS * DAY;
        if (pass === 'top') {
          pub.topAt = Date.now();
          if (pub.cursor === undefined) {
            pub.cursor = next;
            pub.done = !next || tooOld;
          }
        } else {
          pub.cursor = next;
          pub.done = !next || tooOld;
        }
      }
    }
    await saveState(state);
    return added;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** The post's own text, from its public page data (for free posts the whole post, for paid ones the preview). */
export async function fetchPostText(url: string): Promise<string | null> {
  const m = /^(https?:\/\/[^/?#]+)\/p\/([^/?#]+)/i.exec(url);
  if (!m) return null;
  const r = await getJson<{ body_html?: string | null; truncated_body_text?: string | null }>(`${m[1]}/api/v1/posts/${m[2]}`);
  if (!r.ok) return null;
  const html = r.data.body_html ?? '';
  const text = html
    .replace(/<(style|script|figure|svg)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|h[1-6]|li|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
  return text || r.data.truncated_body_text || null;
}

/** How many publications are known and how far their archives have been read (for a status line). */
export async function substackStatus(): Promise<{ pubs: number; done: number }> {
  const s = await loadState();
  const all = Object.values(s);
  return { pubs: all.length, done: all.filter((p) => p.done).length };
}
