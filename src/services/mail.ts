import AsyncStorage from '@react-native-async-storage/async-storage';
import { format } from 'date-fns';
import { Linking, Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { openUrlInPackage } from '../../modules/expo-open-in-app/src';

import { callAiJson } from '../ai/client';
import { getAiPrefs } from '../ai/settings';
import { AiError } from '../ai/types';
import { pubHandle, topicForPub } from './readTopics';
import { fetchPostText, urlKey } from './substack';
import { supabase } from './supabase';

/**
 * Mail: the user's Gmail script sends new emails to Supabase (`mail_items`); this pulls them into
 * SQLite, has the AI look at each one once, and serves two things:
 *   - Reading: posts from the "Reading Feed" label (and, in readFeed.ts / substack.ts, the publications'
 *     archives), summarised only when about to be shown.
 *   - Needs you: only the inbox emails to act on (a person writing, a job reply, something due or missed).
 */

export type MailRow = {
  id: string;
  thread_id: string;
  kind: 'read' | 'inbox';
  from_name: string | null;
  from_addr: string | null;
  subject: string | null;
  snippet: string | null;
  sent_at: number;
  post_url: string | null;
  status: 'pending' | 'ready' | 'show' | 'hidden';
  tries: number;
  title: string | null;
  summary: string | null;
  read_mins: number | null;
  need_kind: 'reply' | 'check' | null;
  need_sub: string | null;
  due_day: string | null;
  state: 'new' | 'seen' | 'read' | 'saved' | 'done';
  deck_day: string | null;
  /** null = from Gmail; 'substack' = from a publication's public archive. */
  source: 'substack' | null;
  /** The publication: its web host for Substack, else the sender's address. */
  pub: string | null;
  /** host + path of the post's web page, to spot the same post from Gmail and from Substack. */
  url_key: string | null;
  subtitle: string | null;
  category: string | null;
  /** The day this post was one of For you's picks. */
  pick_day: string | null;
  paid: number | null;
  created_at: number;
  updated_at: number;
};

const DAY = 86_400_000;
/** How far back the first pull looks. */
const FIRST_PULL_DAYS = 30;
/** Needs you items cover two weeks (dated items stay until their day); also how far back the one-time re-check looks. */
const NEED_DAYS = 14;
/**
 * Where the last pull stopped (the newest created_at seen). v2: v1 could skip emails that arrived in the same
 * batch as a page's last row, so v2 starts over once (30 days back; emails already here are left as they are).
 */
const PULL_KEY = '@power_app_mail_pulled_at_v2';
/** Set once hidden inbox mail from the last two weeks has been re-sorted with the current rules. */
const RECHECK_KEY = '@power_app_mail_recheck_v3';

export const today = () => format(new Date(), 'yyyy-MM-dd');

// ---------- Pull ----------

/**
 * Welcome, confirm, "you're on the list" and unsubscribe emails: nothing to read, so they never enter the
 * reading list (and never cost a summary). Tested against the whole backlog: it only catches these.
 */
const NOTICE_SUBJECT =
  /^[^a-z0-9]*welcome\W+to\b|confirm (your )?(email|subscription)|you.?re on the list|you.?re (now )?(subscribed|unsubscribed)|verify your email|thanks?( you)? for (subscribing|signing up|joining)|subscription (is )?(confirmed|cancell?ed)/i;
const NOTICE_START =
  /^\s*(thanks?( you)? for (subscribing|signing up|joining)|you.?re now a (free |paid )?subscriber|you unsubscribed from|you.?ve (successfully )?(subscribed|unsubscribed)|please confirm|confirm your (email|subscription))/i;
export const isNotice = (subject: string | null, snippet: string | null) => NOTICE_SUBJECT.test(subject ?? '') || NOTICE_START.test(snippet ?? '');
/** Set once the reading list already here has had its notices hidden. */
const NOTICES_KEY = '@power_app_read_notices_v1';

async function hideNotices(db: SQLiteDatabase): Promise<void> {
  if (await AsyncStorage.getItem(NOTICES_KEY)) return;
  const rows = await db.getAllAsync<{ id: string; subject: string | null; snippet: string | null }>(
    "SELECT id, subject, snippet FROM mail_items WHERE kind = 'read' AND source IS NULL AND status != 'hidden' AND state != 'saved'",
  );
  const t = Date.now();
  for (const r of rows) {
    if (isNotice(r.subject, r.snippet)) await db.runAsync("UPDATE mail_items SET status = 'hidden', updated_at = ? WHERE id = ?", [t, r.id]);
  }
  await AsyncStorage.setItem(NOTICES_KEY, '1');
}

/** Copies new rows from Supabase. Returns how many arrived. No cloud or not signed in: 0. */
export async function pullMail(db: SQLiteDatabase): Promise<number> {
  if (!supabase) return 0;
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session) return 0;
  let since = (await AsyncStorage.getItem(PULL_KEY)) ?? new Date(Date.now() - FIRST_PULL_DAYS * DAY).toISOString();
  let total = 0;
  // Up to 5,000 per run, so the older reading list (sent once by the Gmail script) arrives in one go.
  for (let page = 0; page < 25; page++) {
    const { data, error } = await supabase
      .from('mail_items')
      .select('msg_id, thread_id, kind, from_name, from_addr, subject, snippet, sent_at, post_url, created_at')
      // gte, not gt: one batch from the Gmail script shares a created_at, and a page can end in the middle of it.
      // The rows already here at the boundary are ignored below.
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const t = Date.now();
    for (const r of rows) {
      const key = r.kind === 'read' ? urlKey(r.post_url as string | null) : null;
      // The same post may already be here from the publication's archive.
      if (key && (await db.getFirstAsync('SELECT id FROM mail_items WHERE url_key = ? LIMIT 1', [key]))) continue;
      const host = (r.post_url as string | null)?.match(/^https?:\/\/([^/?#]+)/i)?.[1]?.toLowerCase() ?? null;
      const pub = r.kind === 'read' ? (host ?? (r.from_addr as string | null)?.toLowerCase() ?? null) : null;
      const topic = r.kind === 'read' ? (topicForPub(pubHandle(r.from_addr as string | null, host)) ?? null) : null;
      const status = r.kind === 'read' && isNotice(r.subject as string | null, r.snippet as string | null) ? 'hidden' : 'pending';
      const res = await db.runAsync(
        `INSERT OR IGNORE INTO mail_items (id, thread_id, kind, from_name, from_addr, subject, snippet, sent_at, post_url, pub, url_key, category, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.msg_id, r.thread_id, r.kind, r.from_name, r.from_addr, r.subject, r.snippet, Date.parse(r.sent_at), r.post_url, pub, key, topic, status, t, t],
      );
      total += res.changes;
    }
    const next = rows.length ? (rows[rows.length - 1]!.created_at as string) : since;
    if (next !== since) await AsyncStorage.setItem(PULL_KEY, next);
    // A short page is the end. A full page that didn't move on would only repeat itself (can't happen: batches are 25).
    if (rows.length < 200 || next === since) break;
    since = next;
  }
  return total;
}

// ---------- AI: summaries and triage ----------

/** Stops the run without counting a try: the AI isn't usable right now (signed out, no key, budget). */
const isBlocking = (e: unknown) => e instanceof AiError && ['not_signed_in', 'not_configured', 'cap_reached', 'offline'].includes(e.code);

async function failed(db: SQLiteDatabase, ids: string[]): Promise<void> {
  const t = Date.now();
  for (const id of ids) {
    await db.runAsync(
      "UPDATE mail_items SET tries = tries + 1, status = CASE WHEN tries + 1 >= 3 THEN 'hidden' ELSE status END, updated_at = ? WHERE id = ?",
      [t, id],
    );
  }
}

const SUMMARY_SYSTEM = `You turn one newsletter email into a card for the reader's short daily reading feed.
Reply with only JSON: {"isArticle": boolean, "title": string, "summary": string, "readMins": number}
- isArticle: true only for a real post or essay. false for sales, discounts, "become a paid subscriber", surveys, giveaways, digests or roundups of other people's posts ("new notes", "weekly stack"), store book lists, and account notices.
- title: the post's own title, cleaned up: no emoji, no fancy unicode letters, no "Re:".
- summary: 2 or 3 plain sentences, at most 55 words. Say what the post actually argues or teaches and why it matters. No hype, no "this article", no "the author".
- readMins: minutes to read the full post, at least 1.`;

/** The text to summarise: the email's own text if we have it, else the post's public page, else what's on the card. */
async function postText(r: MailRow, emailBody: string | undefined): Promise<string> {
  if (emailBody && emailBody.length > 400) return emailBody;
  if (r.post_url && /\/p\//.test(r.post_url)) {
    const page = await fetchPostText(r.post_url).catch(() => null);
    if (page) return page;
  }
  return [emailBody, r.subtitle, r.snippet].filter(Boolean).join('\n\n');
}

const summarisingIds = new Set<string>();
/** Shorter than this (characters), even after looking up the post's page, there's nothing to summarise. */
const SHORT_TEXT = 280;

/**
 * Summarises these posts (only the ones still pending), one by one. Posts are summarised just before
 * they're shown, never the whole backlog. Returns the ids that changed.
 */
export async function summarisePosts(db: SQLiteDatabase, rows: MailRow[]): Promise<string[]> {
  const todo = rows.filter((r) => r.kind === 'read' && r.status === 'pending' && !summarisingIds.has(r.id));
  if (!todo.length || (await getAiPrefs()).demo) return [];
  todo.forEach((r) => summarisingIds.add(r.id));
  const changed: string[] = [];
  try {
    const gmailIds = todo.filter((r) => r.source !== 'substack').map((r) => r.id);
    let bodies = new Map<string, string>();
    if (gmailIds.length && supabase) {
      const { data } = await supabase.from('mail_items').select('msg_id, body').in('msg_id', gmailIds);
      bodies = new Map((data ?? []).map((d) => [d.msg_id as string, (d.body as string | null) ?? '']));
    }
    for (const r of todo) {
      const body = await postText(r, bodies.get(r.id));
      // Nothing worth summarising (a notice, or a few lines with no post behind them): leave the list, no AI.
      if (r.source !== 'substack' && (isNotice(r.subject, r.snippet) || body.replace(/\s+/g, ' ').trim().length < SHORT_TEXT)) {
        await db.runAsync("UPDATE mail_items SET status = 'hidden', updated_at = ? WHERE id = ?", [Date.now(), r.id]);
        changed.push(r.id);
        continue;
      }
      try {
        const { value } = await callAiJson<{ isArticle?: boolean; title?: string; summary?: string; readMins?: number }>({
          feature: 'mail_summary',
          tier: 'fast',
          system: SUMMARY_SYSTEM,
          maxTokens: 400,
          messages: [{ role: 'user', content: [{ type: 'text', text: `From: ${r.from_name ?? r.from_addr}\nSubject: ${r.subject ?? ''}\n\n${body.slice(0, 12_000)}` }] }],
        });
        // Archive posts are posts by definition; emails can be sales or notices.
        const ok = !!value.summary?.trim() && (r.source === 'substack' || !!value.isArticle);
        await db.runAsync('UPDATE mail_items SET status = ?, title = ?, summary = ?, read_mins = ?, updated_at = ? WHERE id = ?', [
          ok ? 'ready' : 'hidden',
          (value.title?.trim() || r.subject || '').slice(0, 200),
          value.summary?.trim().slice(0, 600) ?? null,
          r.read_mins ?? Math.max(1, Math.round(Number(value.readMins) || 1)),
          Date.now(),
          r.id,
        ]);
        changed.push(r.id);
      } catch (e) {
        if (isBlocking(e)) break;
        await failed(db, [r.id]);
        changed.push(r.id);
      }
    }
  } finally {
    todo.forEach((r) => summarisingIds.delete(r.id));
    if (changed.length) readingChanged();
  }
  return changed;
}

/** Cheap first pass: things that are never a Needs you item, by sender or subject (job boards, newsletters, travel promos). */
const NEVER_FROM = [
  /glassdoor\.com$/i,
  /gulftalent\.com$/i,
  /bayt\.com$/i,
  /jobs2web\.com$/i,
  /^invitations@linkedin\.com$/i,
  /substack\.com$/i,
  /dailystoic\.com$/i,
  /dev\.to$/i,
  /tajhotels\.com$/i,
  /makemytrip\.com$/i,
  /redbus\.in$/i,
];
const NEVER_SUBJECT = [
  /\b(otp|one[- ]time (password|code)|verification code)\b/i,
  /\bstatement\b/i,
  /transaction advice/i,
  /your application was sent/i,
  /^thanks for applying/i,
  /application received/i,
  /new group suggestion/i,
  /\bnewsletter\b/i,
  /\bnew jobs?\b/i,
  /\bis hiring\b/i,
  /\bjobs? (in|for you)\b/i,
  /accepted your invitation/i,
  /order (receipt|confirmed|has been)/i,
  /out for delivery/i,
];
const OTP_TEXT = /\b(otp|verification code|one[- ]time password)\b/i;

function neverNeeded(r: MailRow): boolean {
  const from = (r.from_addr ?? '').trim();
  const subject = r.subject ?? '';
  return NEVER_FROM.some((re) => re.test(from)) || NEVER_SUBJECT.some((re) => re.test(subject)) || OTP_TEXT.test(r.snippet ?? '');
}

const triageSystem = (day: string) => `You pick out the few emails someone must act on. Today is ${day}. Everything else stays in their inbox, unseen by them here.
Keep these (kind "reply" = they should answer, kind "check" = they should look or do something):
1. A reply about a job they applied for, from a recruiter or the company (an interview invite, an assessment, a question, a rejection, an offer) -> check: they only want to read these, never a "reply" item. Job sites pass these on too: "Your application to <role> at <company>" or "Your update from <company>" is that company's answer, usually a rejection -> check. Title: "Read <company>'s reply".
2. A real person writing to them personally (not a mass mailing, not a no-reply address, not a "team" newsletter), including someone asking to connect for a real reason -> reply.
3. Something missed or due: a payment due, failed, declined or overdue; a bill; a renewal, subscription or card expiring; a missed delivery or a parcel waiting to be collected; a missed or upcoming appointment; an account locked, suspended or needing verification; a security alert about a sign-in or access they may not recognise; a document or form they must send by a date -> check, due = that date if there is one.
4. A reminder for an event they signed up for, happening today or tomorrow -> check, due = the event date.
Never keep: one-time codes, receipts and order confirmations, "out for delivery" updates, statements, debit / credit / transfer alerts for normal spending, job-alert digests and "jobs for you", "application sent / received / viewed" confirmations, newsletters, promotions and offers, social network notices, terms-of-service updates, invitations to things they did not sign up for. When unsure, don't keep it.
Reply with only JSON: {"items":[{"id": string, "show": boolean, "kind": "reply" | "check", "title": string, "sub": string, "due": "YYYY-MM-DD" | null}]}
Include every id you were given. title: at most 6 words, starting with what to do or who it is ("Reply to Acme recruiter", "Pay phone bill", "Check card payment failed"). sub: at most 8 words, the one detail that matters.`;

type Triage = { items?: { id: string; show?: boolean; kind?: string; title?: string; sub?: string; due?: string | null }[] };

async function triageInbox(db: SQLiteDatabase): Promise<number> {
  let shown = 0;
  const rows = await db.getAllAsync<MailRow>("SELECT * FROM mail_items WHERE kind = 'inbox' AND status = 'pending' ORDER BY sent_at DESC LIMIT 60");
  const t = Date.now();
  const left: MailRow[] = [];
  for (const r of rows) {
    if (neverNeeded(r)) await db.runAsync("UPDATE mail_items SET status = 'hidden', updated_at = ? WHERE id = ?", [t, r.id]);
    else left.push(r);
  }
  for (let i = 0; i < left.length; i += 20) {
    const batch = left.slice(i, i + 20);
    const list = batch.map((r) => ({
      id: r.id,
      from: `${r.from_name ?? ''} <${r.from_addr ?? ''}>`,
      subject: r.subject ?? '',
      snippet: plainText(r.snippet).slice(0, 300),
      date: format(r.sent_at, 'yyyy-MM-dd HH:mm'),
    }));
    try {
      const { value } = await callAiJson<Triage>({
        feature: 'mail_triage',
        tier: 'fast',
        system: triageSystem(today()),
        maxTokens: 120 * batch.length + 100,
        messages: [{ role: 'user', content: [{ type: 'text', text: JSON.stringify(list) }] }],
      });
      const byId = new Map((value.items ?? []).map((x) => [x.id, x]));
      const now = Date.now();
      for (const r of batch) {
        const x = byId.get(r.id);
        const keep = !!x?.show && !!x.title?.trim();
        const due = x?.due && /^\d{4}-\d{2}-\d{2}$/.test(x.due) ? x.due : null;
        await db.runAsync('UPDATE mail_items SET status = ?, need_kind = ?, title = ?, need_sub = ?, due_day = ?, updated_at = ? WHERE id = ?', [
          keep ? 'show' : 'hidden',
          keep ? (x!.kind === 'reply' ? 'reply' : 'check') : null,
          keep ? x!.title!.trim().slice(0, 120) : null,
          keep ? (x!.sub?.trim().slice(0, 160) ?? null) : null,
          keep ? due : null,
          now,
          r.id,
        ]);
        if (keep) shown++;
      }
    } catch (e) {
      if (isBlocking(e)) return shown;
      await failed(db, batch.map((r) => r.id));
    }
  }
  return shown;
}

let running: Promise<boolean> | null = null;

/**
 * Pull new mail and look at anything not looked at yet. Safe to call often: one run at a time, and at
 * most every five minutes unless forced (pull to refresh).
 * Resolves true when a new Needs you item turned up. Reading posts are summarised by the Read tab.
 */
let lastRun = 0;
const MIN_GAP = 5 * 60_000;

export function refreshMail(db: SQLiteDatabase, opts: { force?: boolean } = {}): Promise<boolean> {
  if (!running && !opts.force && Date.now() - lastRun < MIN_GAP) return Promise.resolve(false);
  if (!running) {
    lastRun = Date.now();
    running = (async () => {
      try {
        await pullMail(db);
        await hideNotices(db);
      } catch (e) {
        console.warn('[mail] pull', e);
      }
      const t = Date.now();
      await db.runAsync("UPDATE mail_items SET status = 'hidden', updated_at = ? WHERE kind = 'inbox' AND status = 'pending' AND sent_at < ?", [
        t,
        t - NEED_DAYS * DAY,
      ]);
      // Demo mode answers with stand-in text, which would only burn the tries: wait for the real AI.
      if ((await getAiPrefs()).demo) return false;
      // Once: inbox mail from the last two weeks that the old, stricter rules hid goes back in line for the
      // current ones. Anything not sorted this run stays pending (for up to two weeks) and is sorted next time.
      if (!(await AsyncStorage.getItem(RECHECK_KEY))) {
        await db.runAsync("UPDATE mail_items SET status = 'pending', tries = 0, updated_at = ? WHERE kind = 'inbox' AND status = 'hidden' AND sent_at >= ?", [
          t,
          t - NEED_DAYS * DAY,
        ]);
        await AsyncStorage.setItem(RECHECK_KEY, '1');
      }
      const needs = await triageInbox(db);
      return needs > 0;
    })().finally(() => {
      running = null;
      readingChanged();
    });
  }
  return running;
}

// ---------- Reading feed ----------

/** Tells the Read tab's badge (and anything else listening) that reading counts may have changed. */
const readingListeners = new Set<() => void>();
export function onReadingChange(fn: () => void): () => void {
  readingListeners.add(fn);
  return () => readingListeners.delete(fn);
}
export const readingChanged = () => readingListeners.forEach((fn) => fn());

export async function setMailState(db: SQLiteDatabase, id: string, state: MailRow['state']): Promise<void> {
  await db.runAsync('UPDATE mail_items SET state = ?, updated_at = ? WHERE id = ?', [state, Date.now(), id]);
  readingChanged();
}

/** Seen once it has been on screen (and part of today's feed); never downgrades read / saved. */
export async function markSeen(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync("UPDATE mail_items SET state = 'seen', deck_day = ?, updated_at = ? WHERE id = ? AND state = 'new'", [today(), Date.now(), id]);
  readingChanged();
}

// ---------- Needs you ----------

/** Inbox emails that need the user, replies first. Dated items leave after their day; others after two weeks. */
export async function getMailNeeds(db: SQLiteDatabase): Promise<MailRow[]> {
  return db.getAllAsync<MailRow>(
    `SELECT * FROM mail_items
     WHERE kind = 'inbox' AND status = 'show' AND state != 'done'
       AND (due_day IS NOT NULL AND due_day >= ? OR due_day IS NULL AND sent_at >= ?)
     ORDER BY CASE need_kind WHEN 'reply' THEN 0 ELSE 1 END, COALESCE(due_day, '9999'), sent_at DESC`,
    [today(), Date.now() - NEED_DAYS * DAY],
  );
}

export async function getMailRow(db: SQLiteDatabase, id: string): Promise<MailRow | null> {
  return db.getFirstAsync<MailRow>('SELECT * FROM mail_items WHERE id = ?', [id]);
}

// ---------- Opening ----------

/** Gmail's own link to the thread (the form Gmail itself shares: decimal thread id). */
export const gmailUrl = (threadId: string) => `https://mail.google.com/mail/u/0/#all/thread-f:${BigInt(`0x${threadId}`).toString()}`;

const GMAIL_APP = 'com.google.android.gm';

/**
 * Opens the email in the Gmail app. Android sends mail.google.com links to Chrome by default, so the link is
 * addressed to the Gmail app itself. Note: the Gmail app has no public way to jump to one email, so it opens
 * on the inbox. Without the Gmail app (or on iOS) the browser opens the thread.
 */
export async function openInGmail(row: Pick<MailRow, 'thread_id'> & { post_url?: string | null }): Promise<void> {
  if (!row.thread_id) {
    if (row.post_url) await Linking.openURL(row.post_url);
    return;
  }
  const url = gmailUrl(row.thread_id);
  if (Platform.OS === 'android' && openUrlInPackage(url, GMAIL_APP)) return;
  await Linking.openURL(url);
}

/**
 * Opens this one email. The Gmail app can't be sent to a single email from another app (it only opens the inbox),
 * so this opens the thread itself in the browser you're signed in to. Phones get Gmail's mobile site, whose links
 * open the conversation (the desktop link drops it and lands on the inbox there).
 */
export async function openEmail(row: Pick<MailRow, 'thread_id'> & { post_url?: string | null }): Promise<void> {
  if (!row.thread_id) return openInGmail(row);
  const url = Platform.OS === 'web' ? gmailUrl(row.thread_id) : `https://mail.google.com/mail/mu/mp/#cv/All%20Mail/${row.thread_id}`;
  await Linking.openURL(url);
}

/** The post on the web when the email links it (reads better), else the email itself. */
export async function openFull(row: Pick<MailRow, 'thread_id' | 'post_url'>): Promise<void> {
  if (row.post_url) await Linking.openURL(row.post_url);
  else await openInGmail(row);
}

export const senderOf = (r: Pick<MailRow, 'from_name' | 'from_addr'>) => (r.from_name?.trim() || r.from_addr || 'Unknown').replace(/\s+from\s+.*$/i, '');

/** What Ask gets for an inbox email: the email, then what the user wants done with it (a reminder, a task, a reply...). */
/** Some senders put raw HTML in the plain-text part: drop tags, entities and extra spaces. */
export function plainText(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/<(style|script)[^>]*>[\s\S]*?(<\/\1>|$)/gi, ' ')
    .replace(/<[^>]*(>|$)/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function askAboutEmail(r: MailRow, instruction: string): string {
  return [
    instruction.trim(),
    '',
    'The email:',
    `From: ${r.from_name ?? ''} <${r.from_addr ?? ''}>`,
    `Date: ${format(r.sent_at, 'EEE d MMM yyyy, HH:mm')}`,
    `Subject: ${r.subject ?? ''}`,
    plainText(r.snippet) ? `Start of the email: ${plainText(r.snippet)}` : '',
  ]
    .filter((l, i) => l || i === 1)
    .join('\n');
}

/** What Ask AI gets when the user wants to dig into a post. */
export function askAboutPost(r: MailRow): string {
  return [
    `Help me think about this post I'm reading, from ${senderOf(r)}: "${r.title ?? r.subject ?? ''}".`,
    r.summary ? `Summary: ${r.summary}` : '',
    r.post_url ? `Link: ${r.post_url}` : '',
    'What are the key ideas, what might be wrong or missing, and how could I use this?',
  ]
    .filter(Boolean)
    .join('\n');
}
