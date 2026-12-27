import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { callAiJson } from '../ai/client';
import { getAiPrefs } from '../ai/settings';
import { EXPENSE_CATEGORIES } from '../data/expenseCategories';
import { getExpensesInRange, insertExpense } from '../db/repos';
import { getMoneyDisplay } from '../utils/moneyDisplay';
import type { DebitEvent } from './bankTexts';
import { getDeletedPayments } from './deletedPayments';
import { getBankDebits } from './moneyAuto';
import { debitKey, groupDebits, unloggedPayments } from './paymentMatch';

/** Cards shared with someone: payments on them count only your share (synced setting, set on the SMS screen). */
export const SHARED_CARDS_KEY = '@power_app_shared_cards';
export type SharedCard = { last4: string; share: number; label?: string };

export async function getSharedCards(): Promise<SharedCard[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(SHARED_CARDS_KEY)) ?? '[]') as SharedCard[];
  } catch {
    return [];
  }
}

export async function setSharedCard(last4: string, share: number | null, label?: string): Promise<void> {
  const rest = (await getSharedCards()).filter((c) => c.last4 !== last4);
  await AsyncStorage.setItem(SHARED_CARDS_KEY, JSON.stringify(share == null ? rest : [...rest, { last4, share, label }]));
}

/** A payment from bank texts that isn't in Money yet. */
export type NewPayment = {
  key: string;
  at: number;
  /** In AED (INR converted at the user's rate, USD at the peg). */
  amount: number;
  original: { amount: number; currency: string };
  bank: string;
  merchant: string | null;
  flag: DebitEvent['flag'];
  card: DebitEvent['card'];
  /** On a shared card: the full charge (amount is then your share). */
  fullAmount: number | null;
  /** Filled by the AI: a clean name and a category id. */
  title: string;
  category: string;
  /** Ticked by default: AED card spending with a merchant. Transfers, card bills, cash and INR stay unticked. */
  suggested: boolean;
};

const CATS_KEY = '@power_app_merchant_cats_v3';
const CARD_BILL = /credit card payment|card payment|cc payment|card bill|card dues|payment to (your )?card/i;

/** When the AI is unavailable or unsure: a category from the shop's name. */
const RULES: [RegExp, string][] = [
  [/anthropic|claude|openai|chatgpt|icloud|apple\.com|youtube|netflix|spotify|google (one|cloud|workspace|play)|bayyinah|careem plus|noon one|osn|shahid|anghami/i, 'subscriptions'],
  [/ihsan welfare|mosq|masjid|charity|sadaqa|zakat|red crescent|dubai cares|beit al khair|awqaf/i, 'charity'],
  [/taxi|careem|uber|rta|road and transport|salik|enoc|adnoc|emarat|metro|nol|parking|zed mobility|mobility|fuel|petrol/i, 'transport'],
  [/supermarket|market|grocer|carrefour|lulu|spinneys|waitrose|union coop|choithrams|kibsons|fmart|mart\b|baqala|hypermarket/i, 'groceries'],
  [/restaurant|resta|cafe|coffee|burger|pizza|keeta|talabat|deliveroo|noon food|kfc|mcdonald|shawarma|mandi|grill|kitchen|bakery|dine|food/i, 'food'],
  [/pharmacy|clinic|medical|hospital|dental|health|aster|life pharmacy/i, 'health'],
  [/cyber gym|ps5|playstation|gaming|cinema|vox|reel|steam|efootball|game|billiards|esports|switch|rally|bowling|karting/i, 'entertainment'],
  [/salon|barber|gents|spa\b|gym|fitness/i, 'health'],
  [/etisalat|e&|\bdu\b|virgin mobile|dewa|sewa|internet/i, 'internet_bills'],
  [/noon|amazon|namshi|shein|ikea|sharaf|emax|jumbo|mall|centrepoint|max\b|tabby|tamara/i, 'shopping'],
];

const ruleCategory = (m: string) => RULES.find(([re]) => re.test(m))?.[1] ?? 'other';

/** The AI may answer with an id ("transport"), a label ("Transport") or "transport (Transport)". */
const toCategory = (raw: unknown, merchant: string) => {
  const x = String(raw ?? '').toLowerCase().trim();
  const hit = EXPENSE_CATEGORIES.find((c) => x === c.id || x.startsWith(`${c.id} `) || x === c.label.toLowerCase() || x.includes(c.label.toLowerCase()));
  return hit && hit.id !== 'other' ? hit.id : ruleCategory(merchant);
};
const USD_AED = 3.6725;
const DAY = 86_400_000;

const SKIPPED_KEY = '@power_app_payments_skipped';

/** Payments not to log: ones the user said no to (transfers, duplicates…) or deleted from Money. */
export async function getSkipped(): Promise<Set<string>> {
  try {
    return new Set([...(JSON.parse((await AsyncStorage.getItem(SKIPPED_KEY)) ?? '[]') as string[]), ...(await getDeletedPayments())]);
  } catch {
    return new Set();
  }
}

export async function skipPayments(keys: string[]): Promise<void> {
  const cur = await getSkipped();
  for (const k of keys) cur.add(k);
  await AsyncStorage.setItem(SKIPPED_KEY, JSON.stringify([...cur].slice(-3000)));
}

const toAed = (d: DebitEvent) =>
  d.currency === 'INR' ? d.amount / (getMoneyDisplay().inrPerAed || 1) : d.currency === 'USD' ? d.amount * USD_AED : d.amount;

/** Bank debits since `since` that aren't in Money yet (see paymentMatch for what counts as logged). */
export async function findNewPayments(db: SQLiteDatabase, since: number): Promise<{ fresh: NewPayment[]; alreadyLogged: number }> {
  const skipped = await getSkipped();
  const shared = await getSharedCards();
  const payments = groupDebits((await getBankDebits()).filter((d) => d.at >= since)).filter((p) => !p.keys.some((k) => skipped.has(k)));
  const expenses = await getExpensesInRange(db, since - 3 * DAY, Date.now() + DAY);
  const cardOf = (d: DebitEvent) => (d.card ? shared.find((c) => c.last4 === d.card!.last4) : undefined);
  const priced = payments.map((p) => ({ ...p, full: toAed(p.d), aed: toAed(p.d) * (cardOf(p.d)?.share ?? 1) }));
  const fresh: NewPayment[] = [];
  const open = unloggedPayments(
    priced,
    expenses.map((e) => ({ id: e.id, title: e.title, amount: e.amount, at: e.spent_at ?? e.date, source: (e as { source?: string | null }).source ?? null })),
  );
  for (const { d, full, aed } of open) {
    const split = cardOf(d);
    fresh.push({
      key: debitKey(d),
      at: d.at,
      amount: Math.round(aed * 100) / 100,
      original: { amount: d.amount, currency: d.currency },
      bank: d.bank,
      merchant: d.merchant,
      flag: d.flag,
      card: d.card ?? null,
      fullAmount: split ? Math.round(full * 100) / 100 : null,
      title: d.merchant ?? (d.flag === 'atm' ? 'Cash withdrawal' : d.flag === 'card_payment' ? 'Card bill payment' : d.flag === 'loan' ? 'Loan payment' : d.flag === 'transfer' ? 'Transfer' : `${d.bank} payment`),
      category: 'other',
      suggested: !d.flag && !!d.merchant && d.currency !== 'INR',
    });
  }
  return { fresh: fresh.sort((a, b) => b.at - a.at), alreadyLogged: payments.length - open.length };
}

async function getCats(): Promise<Record<string, { title: string; category: string }>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(CATS_KEY)) ?? '{}') as Record<string, { title: string; category: string }>;
  } catch {
    return {};
  }
}

/** Categories the user fixed for a store ("big buy market" → groceries). Synced; they win over the AI and the rules above. */
const STORE_RULES_KEY = '@power_app_store_categories';

async function getStoreRules(): Promise<[string, string][]> {
  try {
    const all = Object.entries(JSON.parse((await AsyncStorage.getItem(STORE_RULES_KEY)) ?? '{}') as Record<string, string>);
    // The most specific name first.
    return all.filter(([, c]) => EXPENSE_CATEGORIES.some((x) => x.id === c)).sort((a, b) => b[0].length - a[0].length);
  } catch {
    return [];
  }
}

const merchantKey = (m: string) => m.toLowerCase().replace(/[^a-z]+/g, ' ').trim();

/** Future payments at this store go to `category`, whatever the AI thinks. Longer names for the same store ("big buy market dmcc") follow. */
export async function setStoreCategory(store: string, category: string): Promise<void> {
  const key = merchantKey(store);
  if (key.length < 3) return;
  const rest = (await getStoreRules()).filter(([k]) => !k.includes(key));
  await AsyncStorage.setItem(STORE_RULES_KEY, JSON.stringify({ ...Object.fromEntries(rest), [key]: category }));
}

/** Clean names and categories for each merchant: remembered ones first, the rest in one fast AI call. */
export async function categorize(items: NewPayment[]): Promise<NewPayment[]> {
  const cache = await getCats();
  const unknown = [...new Set(items.filter((i) => i.merchant && !cache[merchantKey(i.merchant)]).map((i) => i.merchant!))].slice(0, 80);
  if (unknown.length && !(await getAiPrefs()).demo) {
    try {
      const { value } = await callAiJson<{ items: { merchant: string; title: string; category: string }[] }>({
        feature: 'expense_categories',
        tier: 'fast',
        system: `You label card payments for someone in Dubai. For each merchant string from a bank SMS, give a clean short name (e.g. "CARREFOUR MOE 2" → "Carrefour", "UBER *TRIP" → "Uber", "NETFLIX COM" → "Netflix") and one category id from: ${EXPENSE_CATEGORIES.map((c) => `${c.id} (${c.label})`).join(', ')}. Groceries are supermarkets; food is restaurants, cafes and delivery; internet_bills is the phone, internet and utility bills; subscriptions are monthly apps and services (Claude, YouTube, Netflix, Google); health includes salons and gyms; charity is sadaqah, mosques and charities; entertainment is cinema, games and outings. Reply with ONLY {"items":[{"merchant":"…","title":"…","category":"…"}]}`,
        messages: [{ role: 'user', content: [{ type: 'text', text: JSON.stringify(unknown) }] }],
        maxTokens: 4000,
      });
      for (const x of value.items ?? []) {
        if (x.merchant) cache[merchantKey(x.merchant)] = { title: String(x.title || x.merchant), category: toCategory(x.category, `${x.merchant} ${x.title ?? ''}`) };
      }
      await AsyncStorage.setItem(CATS_KEY, JSON.stringify(cache));
    } catch (e) {
      console.warn('[categorize]', e);
    }
  }
  const stores = await getStoreRules();
  return items.map((i) => {
    const c = i.merchant ? cache[merchantKey(i.merchant)] : null;
    const out = c ? { ...i, title: c.title, category: c.category } : i.merchant ? { ...i, category: ruleCategory(i.merchant) } : i;
    const name = merchantKey(`${i.merchant ?? ''} ${out.title}`);
    const fixed = i.merchant ? stores.find(([store]) => name.includes(store)) : undefined;
    if (fixed) out.category = fixed[1];
    // Paying off a card isn't spending (the card's purchases already are): never ticked, never auto-logged.
    if (!out.flag && CARD_BILL.test(`${out.title} ${out.merchant ?? ''}`)) return { ...out, flag: 'card_payment' as const, title: 'Card bill payment', suggested: false };
    return out;
  });
}

/** Adds the chosen payments to Money (each carries its source key, so it's never added twice). */
export async function importPayments(db: SQLiteDatabase, items: NewPayment[]): Promise<number> {
  for (const i of items) {
    const id = (
      await insertExpense(db, {
        title: i.title,
        amount: i.amount,
        category: i.category,
        is_planned: false,
        date: i.at,
        spent_at: i.at,
        notes: [
          `From ${i.bank} SMS`,
          i.original.currency !== 'AED' ? `${i.original.currency} ${i.original.amount.toLocaleString('en-US')}` : null,
          i.fullAmount != null ? `Shared card ··${i.card?.last4}: your share of AED ${i.fullAmount.toLocaleString('en-US')}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      })
    ).id;
    await db.runAsync('UPDATE expenses SET source = ? WHERE id = ?', [i.key, id]);
  }
  return items.length;
}
