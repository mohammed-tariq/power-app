/** Which bank transfers still need "what was this for?". Pure, so it can be tested without a phone. */
import type { Ccy } from './bankTexts';
import { SAME_ALERT_MS } from './paymentMatch';

export type RawTransfer = { key: string; dir: 'out' | 'in'; at: number; bank: string; currency: Ccy; raw: number; person: string | null };

/** Moving money between your own banks shows up as a send and a receive of the same amount, minutes apart. */
const OWN_MOVE_MS = 15 * 60_000;
/** Smaller than this (AED 1, Rs 25) is a test transfer. */
const TINY: Record<Ccy, number> = { AED: 1, INR: 25, USD: 1 };

export const personKey = (p: string) => p.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** `own`: names (personKey) the user said are their own accounts. `done`: keys already answered. */
export function openTransfers(all: RawTransfer[], own: Set<string>, done: Set<string>): RawTransfer[] {
  // The same transfer as an SMS and an app alert: keep the first.
  const unique: RawTransfer[] = [];
  for (const t of [...all].sort((a, b) => a.at - b.at)) {
    if (!unique.some((u) => u.dir === t.dir && u.bank === t.bank && u.raw === t.raw && u.currency === t.currency && t.at - u.at < SAME_ALERT_MS && (!u.person || !t.person || personKey(u.person) === personKey(t.person)))) unique.push(t);
  }
  const isOwnMove = (t: RawTransfer) =>
    unique.some((o) => o.dir !== t.dir && o.bank !== t.bank && o.raw === t.raw && o.currency === t.currency && Math.abs(o.at - t.at) < OWN_MOVE_MS);
  return unique
    .filter((t) => t.raw >= TINY[t.currency] && !done.has(t.key) && !(t.person && own.has(personKey(t.person))) && !isOwnMove(t))
    .sort((a, b) => b.at - a.at);
}
