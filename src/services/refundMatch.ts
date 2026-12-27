/** Ties a bank refund to the payment it gives back. Pure, so it can be tested without a phone. */
import type { RefundEvent } from './bankTexts';
import { nameScore, type Payment } from './paymentMatch';

const DAY = 86_400_000;
const LOOK_BACK = 90 * DAY;
/** A reversal that names no shop is only trusted soon after the payment. */
const LOOK_BACK_NO_NAME = 5 * DAY;

export const refundKey = (r: Pick<RefundEvent, 'at' | 'amount'>) => `ref:${r.at}|${r.amount}`;

export type RefundMatch = { refund: RefundEvent; payment: Payment; /** Part of the payment given back, 0–1. */ ratio: number };

/** `done`: refund key → the payment key it was used for (both are then taken). */
export function matchRefunds(refunds: RefundEvent[], payments: Payment[], done: Record<string, string>): RefundMatch[] {
  const taken = new Set(Object.values(done));
  const out: RefundMatch[] = [];
  for (const r of [...refunds].sort((a, b) => a.at - b.at)) {
    if (done[refundKey(r)]) continue;
    const fits = payments.filter(({ d, keys }) => {
      if (keys.some((k) => taken.has(k)) || d.currency !== r.currency || d.bank !== r.bank || d.at >= r.at) return false;
      if (d.card && r.last4 && d.card.last4 !== r.last4) return false;
      if (!r.merchant) return d.amount === r.amount && r.at - d.at < LOOK_BACK_NO_NAME;
      return r.at - d.at < LOOK_BACK && d.amount >= r.amount - 0.001 && nameScore(r.merchant, d.merchant) > 0;
    });
    // The exact amount first (a full refund), then the most recent.
    const exact = (p: Payment) => Number(Math.abs(p.d.amount - r.amount) < 0.005);
    const best = fits.sort((a, b) => exact(b) - exact(a) || b.d.at - a.d.at)[0];
    if (!best) continue;
    for (const k of best.keys) taken.add(k);
    out.push({ refund: r, payment: best, ratio: Math.min(1, r.amount / best.d.amount) });
  }
  return out;
}
