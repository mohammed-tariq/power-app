import type { SQLiteDatabase } from 'expo-sqlite';

import { readingChanged, summarisePosts, today, type MailRow } from './mail';
import { classifyTopics, pubHandle, TOPICS, topicForPub, type TopicId } from './readTopics';
import { syncSubstack, urlKey } from './substack';

/**
 * The Read tab's lists, over every post in the reading list (Gmail's Reading Feed and the publications'
 * archives):
 *   - For you: 20 picks a day. Fresh posts first, more from the writers and topics you save and finish,
 *     at most two per writer so it stays varied. With a topic chip on: the best 20 in that topic.
 *   - All: everything, newest first, a page at a time.
 *   - Saved.
 * Posts are summarised only when they're about to be on screen (summarisePosts), so the backlog costs
 * nothing until it's read.
 */

export const PICKS = 20;
const DAY = 86_400_000;
/** A post can be shown: waiting for its summary, or summarised (not a sales email or notice). */
const SHOWN = "kind = 'read' AND status IN ('pending', 'ready')";

type Affinity = { pub: Map<string, number>; topic: Map<string, number> };

/** How much you like each writer and topic, 0..1, from what you've saved (3) and opened in full (2). */
async function affinity(db: SQLiteDatabase): Promise<Affinity> {
  const rows = await db.getAllAsync<{ pub: string | null; category: string | null; w: number }>(
    `SELECT pub, category, SUM(CASE state WHEN 'saved' THEN 3 WHEN 'read' THEN 2 ELSE 0 END) AS w
     FROM mail_items WHERE kind = 'read' AND state IN ('saved', 'read') GROUP BY pub, category`,
  );
  const pub = new Map<string, number>();
  const topic = new Map<string, number>();
  for (const r of rows) {
    if (r.pub) pub.set(r.pub, (pub.get(r.pub) ?? 0) + r.w);
    if (r.category) topic.set(r.category, (topic.get(r.category) ?? 0) + r.w);
  }
  const norm = (m: Map<string, number>) => {
    const max = Math.max(1, ...m.values());
    for (const [k, v] of m) m.set(k, Math.log1p(v) / Math.log1p(max));
  };
  norm(pub);
  norm(topic);
  return { pub, topic };
}

/** The best `n` unseen posts (in one topic, or across all), varied by writer and topic. */
async function rank(db: SQLiteDatabase, topic: string | null, n: number): Promise<MailRow[]> {
  const cands = await db.getAllAsync<MailRow>(
    `SELECT * FROM mail_items WHERE ${SHOWN} AND state = 'new' AND (pick_day IS NULL OR pick_day != ?) ${topic ? 'AND category = ?' : ''}
     ORDER BY sent_at DESC LIMIT 800`,
    topic ? [today(), topic] : [today()],
  );
  const aff = await affinity(db);
  const now = Date.now();
  const score = (r: MailRow) =>
    1 / (1 + (now - r.sent_at) / (21 * DAY)) + 0.8 * (aff.pub.get(r.pub ?? '') ?? 0) + 0.5 * (aff.topic.get(r.category ?? '') ?? 0) + (r.status === 'ready' ? 0.05 : 0);
  const sorted = cands.map((r) => ({ r, s: score(r) })).sort((a, b) => b.s - a.s);
  const perPub = new Map<string, number>();
  const perTopic = new Map<string, number>();
  const out: MailRow[] = [];
  const pubCap = topic ? 3 : 2;
  const topicCap = topic ? n : 6;
  for (const { r } of sorted) {
    if (out.length >= n) break;
    const p = r.pub ?? r.from_name ?? '';
    const t = r.category ?? '';
    if ((perPub.get(p) ?? 0) >= pubCap || (perTopic.get(t) ?? 0) >= topicCap) continue;
    perPub.set(p, (perPub.get(p) ?? 0) + 1);
    perTopic.set(t, (perTopic.get(t) ?? 0) + 1);
    out.push(r);
  }
  // Not enough variety to fill it: take the next best anyway.
  for (const { r } of sorted) {
    if (out.length >= n) break;
    if (!out.includes(r)) out.push(r);
  }
  return out;
}

let picking: Promise<void> | null = null;

/** Makes sure today has its 20 picks (tops up if some turned out not to be posts, or new mail arrived first). */
export function ensurePicks(db: SQLiteDatabase): Promise<void> {
  picking ??= (async () => {
    const have = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM mail_items WHERE ${SHOWN} AND pick_day = ?`, [today()]);
    const need = PICKS - (have?.n ?? 0);
    if (need <= 0) return;
    const picks = await rank(db, null, need);
    const t = Date.now();
    for (const r of picks) await db.runAsync('UPDATE mail_items SET pick_day = ?, updated_at = ? WHERE id = ?', [today(), t, r.id]);
  })().finally(() => {
    picking = null;
  });
  return picking;
}

/** For you. No topic: today's picks, the ones already seen first (so you pick up where you left off). */
export async function getForYou(db: SQLiteDatabase, topic: string | null): Promise<MailRow[]> {
  if (topic) return rank(db, topic, PICKS);
  await ensurePicks(db);
  return db.getAllAsync<MailRow>(
    `SELECT * FROM mail_items WHERE ${SHOWN} AND pick_day = ? ORDER BY CASE WHEN state = 'new' THEN 1 ELSE 0 END, sent_at DESC`,
    [today()],
  );
}

/** Today's picks: also what the Mail screen's Reading card counts. */
export const getReadingFeed = (db: SQLiteDatabase) => getForYou(db, null);

/** The Read tab's badge: today's picks not on screen yet. */
export async function countUnreadReading(db: SQLiteDatabase): Promise<number> {
  await ensurePicks(db);
  const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM mail_items WHERE ${SHOWN} AND pick_day = ? AND state = 'new'`, [today()]);
  return r?.n ?? 0;
}

/** All: every post, newest first. */
export async function getAllPage(db: SQLiteDatabase, topic: string | null, offset: number, limit = 20): Promise<MailRow[]> {
  return db.getAllAsync<MailRow>(
    `SELECT * FROM mail_items WHERE ${SHOWN} ${topic ? 'AND category = ?' : ''} ORDER BY sent_at DESC LIMIT ? OFFSET ?`,
    topic ? [topic, limit, offset] : [limit, offset],
  );
}

export async function countAll(db: SQLiteDatabase, topic: string | null): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM mail_items WHERE ${SHOWN} ${topic ? 'AND category = ?' : ''}`, topic ? [topic] : []);
  return r?.n ?? 0;
}

export async function getSavedPosts(db: SQLiteDatabase, topic: string | null): Promise<MailRow[]> {
  return db.getAllAsync<MailRow>(
    `SELECT * FROM mail_items WHERE kind = 'read' AND state = 'saved' ${topic ? 'AND category = ?' : ''} ORDER BY updated_at DESC`,
    topic ? [topic] : [],
  );
}

/** The topic chips: topics that have posts, in the fixed order, with counts. */
export async function topicCounts(db: SQLiteDatabase): Promise<{ id: TopicId; label: string; n: number }[]> {
  const rows = await db.getAllAsync<{ category: string | null; n: number }>(`SELECT category, COUNT(*) AS n FROM mail_items WHERE ${SHOWN} GROUP BY category`);
  const by = new Map(rows.map((r) => [r.category, r.n]));
  return TOPICS.map((t) => ({ ...t, n: by.get(t.id) ?? 0 })).filter((t) => t.n > 0);
}

/** Older Gmail posts stored before publications and topics existed get them now (cheap, local). */
async function fillGmailPosts(db: SQLiteDatabase): Promise<void> {
  const rows = await db.getAllAsync<{ id: string; from_addr: string | null; post_url: string | null }>(
    "SELECT id, from_addr, post_url FROM mail_items WHERE kind = 'read' AND source IS NULL AND pub IS NULL LIMIT 2000",
  );
  for (const r of rows) {
    const host = r.post_url?.match(/^https?:\/\/([^/?#]+)/i)?.[1]?.toLowerCase() ?? null;
    await db.runAsync('UPDATE mail_items SET pub = ?, url_key = ?, category = COALESCE(category, ?) WHERE id = ?', [
      host ?? r.from_addr?.toLowerCase() ?? '?',
      urlKey(r.post_url),
      topicForPub(pubHandle(r.from_addr, host)) ?? null,
      r.id,
    ]);
  }
}

let refreshing: Promise<boolean> | null = null;
let lastRefresh = 0;

/**
 * Grows the reading list a little: more of each publication's archive, topics for new posts, today's
 * picks, and summaries for the first picks so For you opens ready. At most every 10 minutes unless forced.
 * Resolves true when there's something new to show.
 */
export function refreshReading(db: SQLiteDatabase, opts: { force?: boolean } = {}): Promise<boolean> {
  if (refreshing) return refreshing;
  if (!opts.force && Date.now() - lastRefresh < 10 * 60_000) return Promise.resolve(false);
  lastRefresh = Date.now();
  refreshing = (async () => {
    let added = 0;
    try {
      await fillGmailPosts(db);
      added = await syncSubstack(db);
    } catch (e) {
      console.warn('[read] substack', e);
    }
    try {
      await classifyTopics(db);
    } catch (e) {
      console.warn('[read] topics', e);
    }
    await ensurePicks(db);
    const first = await db.getAllAsync<MailRow>(
      `SELECT * FROM mail_items WHERE kind = 'read' AND status = 'pending' AND pick_day = ? AND state = 'new' ORDER BY sent_at DESC LIMIT 3`,
      [today()],
    );
    const summarised = await summarisePosts(db, first);
    return added + summarised.length > 0;
  })().finally(() => {
    refreshing = null;
    readingChanged();
  });
  return refreshing;
}
