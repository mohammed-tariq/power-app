import type { SQLiteDatabase } from 'expo-sqlite';

import { callAiJson } from '../ai/client';
import { AiError } from '../ai/types';

/**
 * Topics for the Read tab's chips, taken from what the user actually reads (their Reading Feed publications).
 * Most publications stick to one topic, so a post gets its topic from its publication; the few that range
 * widely (or are new) are sorted by the AI from the title alone, a batch at a time.
 */
export const TOPICS = [
  { id: 'design', label: 'System design' },
  { id: 'code', label: 'Code' },
  { id: 'ai', label: 'AI' },
  { id: 'career', label: 'Career' },
  { id: 'startups', label: 'Startups' },
  { id: 'mind', label: 'Mind & life' },
  { id: 'faith', label: 'Faith' },
  { id: 'books', label: 'Books' },
] as const;
export type TopicId = (typeof TOPICS)[number]['id'];
const IDS = new Set<string>(TOPICS.map((t) => t.id));

/** By the publication's handle (the part before @substack.com, or a word of its web host). null = it varies. */
const BY_PUB: Record<string, TopicId | null> = {
  bytebytego: 'design',
  systemdr: 'design',
  systemdesignone: 'design',
  devopsdaily: 'design',
  betterengineers: 'code',
  maxicontieri: 'code',
  petarivanovv9: 'code',
  hungrymindsdev: 'code',
  javarevisited: null,
  refactoring: 'career',
  gregorojstersek: 'career',
  strategizeyourcareer: 'career',
  behavioralosfortechies: 'career',
  thefoundercorner: 'startups',
  productforengineers: 'startups',
  thealgorithmicbridge: 'ai',
  aisupremacy: 'ai',
  islamicdiscourse: 'faith',
  theebookclubx: 'books',
  shortform: 'books',
  markmanson: 'mind',
  adhiraj23: null,
};

/** The handle a publication goes by: "bytebytego" for bytebytego@substack.com, blog.bytebytego.com or bytebytego.substack.com. */
export function pubHandle(fromAddr: string | null, host: string | null): string | null {
  const addr = (fromAddr ?? '').toLowerCase();
  const m = /^([^@+]+)(\+[^@]*)?@substack\.com$/.exec(addr);
  if (m) return m[1]!;
  const h = (host ?? '').toLowerCase().replace(/^www\./, '');
  if (h.endsWith('.substack.com')) return h.split('.')[0]!;
  if (h) {
    const parts = h.split('.');
    return parts.length > 2 ? parts[parts.length - 2]! : parts[0]!;
  }
  const dom = addr.split('@')[1];
  return dom ? dom.split('.').slice(-2, -1)[0] ?? null : null;
}

/** The topic a publication always writes about, if it does; undefined = unknown, null = it varies. */
export function topicForPub(handle: string | null): TopicId | null | undefined {
  if (!handle) return undefined;
  if (handle in BY_PUB) return BY_PUB[handle];
  // Hosts like "blog.bytebytego.com" give "bytebytego"; some handles carry a suffix ("markmanson.net").
  const hit = Object.keys(BY_PUB).find((k) => handle.includes(k));
  return hit ? BY_PUB[hit] : undefined;
}

const TOPIC_SYSTEM = `You file posts from someone's reading list under one topic each.
Topics: design (system design, architecture, distributed systems, databases, DevOps, infrastructure), code (programming, languages, clean code, tools, testing), ai (AI, machine learning, LLMs), career (jobs, interviews, promotions, engineering management, leadership), startups (founding, product, business, growth), mind (psychology, habits, philosophy, self-improvement, life), faith (religion, Islam, spirituality), books (book summaries, book clubs, reading lists).
Reply with only JSON: {"items":[{"id": string, "topic": string}]}. Include every id. Pick the closest topic.`;

/** Gives a topic to read posts that have none yet. A few AI batches per call; false when nothing was left. */
export async function classifyTopics(db: SQLiteDatabase, batches = 2): Promise<boolean> {
  // First the free part: the publication says it.
  const rows = await db.getAllAsync<{ id: string; from_addr: string | null; pub: string | null; subject: string | null; title: string | null; subtitle: string | null }>(
    "SELECT id, from_addr, pub, subject, title, subtitle FROM mail_items WHERE kind = 'read' AND category IS NULL AND status != 'hidden' ORDER BY sent_at DESC LIMIT 2000",
  );
  if (!rows.length) return false;
  const left: typeof rows = [];
  for (const r of rows) {
    const t = topicForPub(pubHandle(r.from_addr, r.pub));
    if (t) await db.runAsync('UPDATE mail_items SET category = ? WHERE id = ?', [t, r.id]);
    else left.push(r);
  }
  for (let b = 0; b < batches && left.length; b++) {
    const batch = left.splice(0, 40);
    try {
      const { value } = await callAiJson<{ items?: { id: string; topic?: string }[] }>({
        feature: 'read_topics',
        tier: 'fast',
        system: TOPIC_SYSTEM,
        maxTokens: 30 * batch.length + 80,
        messages: [
          {
            role: 'user',
            content: [{ type: 'text', text: JSON.stringify(batch.map((r) => ({ id: r.id, title: r.title ?? r.subject ?? '', about: (r.subtitle ?? '').slice(0, 160) }))) }],
          },
        ],
      });
      const byId = new Map((value.items ?? []).map((x) => [x.id, x.topic]));
      for (const r of batch) {
        const t = byId.get(r.id);
        await db.runAsync('UPDATE mail_items SET category = ? WHERE id = ?', [t && IDS.has(t) ? t : 'mind', r.id]);
      }
    } catch (e) {
      if (e instanceof AiError) return true;
      console.warn('[read] topics', e);
      return true;
    }
  }
  return true;
}
