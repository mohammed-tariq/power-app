/**
 * Which bank debits are already in Money. Pure, so it can be tested without a phone.
 *
 * An expense made from an SMS stands for that one message only. Matching by "about the same amount within
 * 2 days" is just for expenses typed in by hand; otherwise a logged AED 22.75 lunch would hide a new AED 23 one.
 */
import type { DebitEvent } from './bankTexts';

const DAY = 86_400_000;
/** The same payment can arrive as an SMS and an app alert a few minutes apart. */
export const SAME_ALERT_MS = 15 * 60_000;

export const debitKey = (d: Pick<DebitEvent, 'at' | 'amount'>) => `sms:${d.at}|${d.amount}`;

const parseKey = (source: string) => {
  const m = source.match(/^sms:(\d+)\|([\d.]+)$/);
  return m ? { at: Number(m[1]), amount: Number(m[2]) } : null;
};

/** Shared words between an expense title and a merchant (0 when unrelated). */
export const nameScore = (title: string, merchant: string | null) => {
  if (!merchant) return 0;
  const words = (x: string) => new Set(x.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2));
  const a = words(title);
  return [...words(merchant)].filter((w) => a.has(w)).length;
};

/** One real payment: the message it came from, and the keys of every alert about it. */
export type Payment = { d: DebitEvent; keys: string[] };

/**
 * Turns alerts into payments. Two SMS from a bank are always two payments, even for the same amount minutes apart
 * (two people can use one card). An app notification, or the shop's own "payment received" SMS, near a bank SMS of
 * that amount is the same payment.
 */
export function groupDebits(debits: DebitEvent[]): Payment[] {
  const sorted = [...debits].sort((a, b) => a.at - b.at);
  const same = (a: DebitEvent, b: DebitEvent) => a.amount === b.amount && a.currency === b.currency && Math.abs(a.at - b.at) < SAME_ALERT_MS;
  // bankOf gives 'Bank' for senders that aren't one (Etisalat's receipt).
  const fromBank = (d: DebitEvent) => d.via === 'sms' && d.bank !== 'Bank';
  const sms: Payment[] = sorted.filter(fromBank).map((d) => ({ d, keys: [debitKey(d)] }));
  const paired = new Set<Payment>();
  const alone: Payment[] = [];
  for (const d of sorted.filter((x) => !fromBank(x))) {
    const gap = (p: Payment) => Math.abs(p.d.at - d.at);
    const near = sms.filter((p) => same(p.d, d)).sort((a, b) => Number(paired.has(a)) - Number(paired.has(b)) || gap(a) - gap(b))[0];
    const home = near ?? alone.find((p) => same(p.d, d));
    if (near) paired.add(near);
    if (home) home.keys.push(debitKey(d));
    else alone.push({ d, keys: [debitKey(d)] });
  }
  return [...sms, ...alone].sort((a, b) => a.d.at - b.d.at);
}

export type LoggedExpense = { id: string; title: string; amount: number; at: number; source: string | null };
/** `full`: the whole charge in AED. `aed`: what counts for the user (their share on a shared card). */
export type PricedPayment = Payment & { full: number; aed: number };

/** The payments with no expense yet. Each expense can cover only one payment. */
export function unloggedPayments(payments: PricedPayment[], expenses: LoggedExpense[]): PricedPayment[] {
  const sources = new Set(expenses.map((e) => e.source).filter(Boolean) as string[]);
  const known = new Set(payments.flatMap((p) => p.keys));
  // Logged from an alert this phone no longer has: it covers the nearest message of that amount.
  const orphans = [...sources].filter((k) => !known.has(k)).map(parseKey).filter((k) => k !== null);
  const typed = expenses.filter((e) => !e.source);
  const used = new Set<string>();
  return payments.filter(({ d, keys, full, aed }) => {
    if (keys.some((k) => sources.has(k))) return false;
    const orphan = orphans.findIndex((k) => k.amount === d.amount && Math.abs(k.at - d.at) < SAME_ALERT_MS);
    if (orphan >= 0) {
      orphans.splice(orphan, 1);
      return false;
    }
    // Typed expenses are in AED: rupee payments (the Indian account) never match them; dollar ones match loosely.
    const tol = d.currency === 'AED' ? Math.max(0.5, aed * 0.01) : d.currency === 'USD' ? aed * 0.04 : -1;
    // On a shared card the user may have typed either the full charge or their share.
    const near = (x: number) => Math.abs(x - aed) <= tol || (full !== aed && Math.abs(x - full) <= tol);
    // Several with the same amount: the one whose name looks like the shop, then the closest in time.
    const match = typed
      .filter((e) => !used.has(e.id) && Math.abs(e.at - d.at) <= 2 * DAY && near(e.amount))
      .sort((a, b) => nameScore(b.title, d.merchant) - nameScore(a.title, d.merchant) || Math.abs(a.at - d.at) - Math.abs(b.at - d.at))[0];
    if (!match) return true;
    used.add(match.id);
    return false;
  });
}
