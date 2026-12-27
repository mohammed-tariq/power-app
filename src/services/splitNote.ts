/**
 * A payment on a shared card keeps the full charge in its note, written by the SMS import:
 * "Shared card ··1234: your share of AED 21.5" or, once marked not split, "Shared card ··1234: not split, full AED 21.5".
 */
const NOTE = /(Shared card ··(\d{4}): )(your (?:half|share) of|not split, full)( AED ([\d,]+(?:\.\d+)?))/;

/** Any other payment the user split by hand: "Split 3 ways: your share of AED 90", or "Split with roommate: your share of AED 90". */
const WAYS = /Split (\d+ ways|with roommate): your share of AED ([\d,]+(?:\.\d+)?)/;
const WAYS_PART = / ?(?:· )?Split (?:\d+ ways|with roommate): your share of AED [\d,]+(?:\.\d+)?/;

/** Added when a refund arrives: "Refunded AED 5 of AED 21.5" (of the whole charge, not the share). */
const REFUND = /Refunded AED ([\d.]+) of AED ([\d.]+)/;

/** Added when someone pays the user back for their part: "Paid back AED 40 of AED 120". */
const PAYBACK = /Paid back AED ([\d.]+) of AED ([\d.]+)/;

export function refundInfo(notes: string | null | undefined): { back: number; all: boolean } | null {
  const m = notes?.match(REFUND);
  return m ? { back: Number(m[1]), all: Number(m[1]) >= Number(m[2]) - 0.01 } : null;
}

export const refundNote = (notes: string | null, back: number, full: number) => [notes, `Refunded AED ${back} of AED ${full}`].filter(Boolean).join(' · ');

export function paybackInfo(notes: string | null | undefined): { back: number; full: number } | null {
  const m = notes?.match(PAYBACK);
  return m ? { back: Number(m[1]), full: Number(m[2]) } : null;
}

/** Adds to what was already paid back, so two people paying their parts add up. */
export function paybackNote(notes: string | null, back: number, full: number): string {
  const prev = paybackInfo(notes);
  const total = Math.round(((prev?.back ?? 0) + back) * 100) / 100;
  const line = `Paid back AED ${total} of AED ${prev?.full ?? full}`;
  return prev ? notes!.replace(PAYBACK, line) : [notes, line].filter(Boolean).join(' · ');
}

export type SplitInfo = {
  /** The shared card, or null for a payment split by hand. */
  last4: string | null;
  /** The whole charge in AED. */
  full: number;
  /** Only the user's share is counted. */
  split: boolean;
  /** How many people share it, the user included (1 when not split). */
  ways: number;
  /** Shared with the roommate (a shared card is always the roommate's), not someone else. */
  roommate: boolean;
};

const amountOf = (s: string) => parseFloat(s.replace(/,/g, ''));

/** Null for a payment that was never split and isn't on a shared card. */
export function splitInfo(e: { notes?: string | null; amount: number }): SplitInfo | null {
  const back = refundInfo(e.notes)?.back ?? 0;
  const w = e.notes?.match(WAYS);
  if (w) {
    // What's left of the charge after a refund; a fully refunded one is no longer split.
    const full = Math.round((amountOf(w[2]!) - back) * 100) / 100;
    const roommate = w[1] === 'with roommate';
    return full > 0 ? { last4: e.notes?.match(NOTE)?.[2] ?? null, full, split: true, ways: roommate ? 2 : parseInt(w[1]!, 10), roommate } : null;
  }
  const m = e.notes?.match(NOTE);
  const full = m ? Math.round((amountOf(m[5]!) - back) * 100) / 100 : NaN;
  if (!m || !(full > 0)) return null;
  const split = !m[3]!.startsWith('not split') && e.amount < full - 0.004;
  return { last4: m[2]!, full, split, ways: split ? Math.max(2, Math.round(full / Math.max(e.amount, 0.01))) : 1, roommate: split };
}

export const splitNote = (notes: string, split: boolean) => notes.replace(NOTE, (_, card, _l4, _how, amount) => `${card}${split ? 'your share of' : 'not split, full'}${amount}`);

/** The note for a payment split by hand `ways` ways (1 takes the split off). Shared-card notes are left to `splitNote`. */
export function waysNote(notes: string | null, ways: number | 'roommate', full: number): string | null {
  const rest = (notes ?? '').replace(WAYS_PART, '').replace(/^ ?· /, '').trim();
  const amount = `your share of AED ${Math.round(full * 100) / 100}`;
  const line = ways === 'roommate' ? `Split with roommate: ${amount}` : ways > 1 ? `Split ${ways} ways: ${amount}` : '';
  return [line, rest].filter(Boolean).join(' · ') || null;
}

/** What the split payments add up to: your part, and the full price. */
export function splitTotals(items: { notes?: string | null; amount: number }[]): { all: number; count: number; mine: number; full: number; roommate: number } {
  // count, mine, full and roommate cover only payments shared with the roommate; `all` counts every split payment.
  const t = { all: 0, count: 0, mine: 0, full: 0, roommate: 0 };
  for (const e of items) {
    const s = splitInfo(e);
    if (!s?.split) continue;
    t.all++;
    if (!s.roommate) continue;
    t.count++;
    t.mine += e.amount;
    t.full += s.full;
    t.roommate += s.full - e.amount;
  }
  return t;
}
