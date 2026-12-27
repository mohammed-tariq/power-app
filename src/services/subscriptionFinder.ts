import AsyncStorage from '@react-native-async-storage/async-storage';
import { addDays, addMonths, addYears, format, subDays } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getExpensesInRange, getSubscriptions } from '../db/repos';
import type { SubscriptionRow } from '../db/types';
import { getMoneyDisplay } from '../utils/moneyDisplay';
import { getBankDebits } from './moneyAuto';

/** Well-known services, so one charge is enough to suggest them. */
const KNOWN: [RegExp, string][] = [
  [/netflix/i, 'Netflix'],
  [/spotify/i, 'Spotify'],
  [/youtube/i, 'YouTube Premium'],
  [/apple\.com|itunes|apple services|icloud/i, 'Apple'],
  [/google (one|storage)|google\s*\*|googleplay|google play/i, 'Google'],
  [/amazon prime|primevideo|prime video|amzn prime/i, 'Amazon Prime'],
  [/\bosn\b/i, 'OSN+'],
  [/shahid/i, 'Shahid'],
  [/starzplay/i, 'STARZPLAY'],
  [/anghami/i, 'Anghami'],
  [/disney/i, 'Disney+'],
  [/openai|chatgpt/i, 'ChatGPT'],
  [/anthropic|claude\.ai/i, 'Claude'],
  [/microsoft|xbox|office ?365/i, 'Microsoft'],
  [/adobe/i, 'Adobe'],
  [/careem plus/i, 'Careem Plus'],
  [/noon one/i, 'noon One'],
  [/talabat pro/i, 'talabat pro'],
  [/amazon\.ae prime|prime membership/i, 'Amazon Prime'],
  [/fitness first|gold'?s gym|crunch fitness|gymnation|(?<!cyber )\bgym\b/i, 'Gym'],
  [/\bdu\b(?! payment)|emirates integrated/i, 'du'],
  [/etisalat|\be&\b/i, 'e&'],
  [/virgin mobile/i, 'Virgin Mobile'],
  [/\bjio\b/i, 'Jio'],
  [/airtel/i, 'Airtel'],
];

export type FoundSubscription = {
  key: string;
  name: string;
  amount: number;
  cadence: 'monthly' | 'yearly';
  last: number;
  /** yyyy-MM-dd, the next expected charge. */
  next: string;
  count: number;
  sure: boolean;
};

export type PriceChange = { sub: SubscriptionRow; from: number; to: number };

type Charge = { at: number; amount: number; label: string };

const IGNORED_KEY = '@power_app_subs_ignored';

export async function getIgnored(): Promise<string[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(IGNORED_KEY)) ?? '[]') as string[];
  } catch {
    return [];
  }
}

export async function ignoreFound(key: string): Promise<void> {
  await AsyncStorage.setItem(IGNORED_KEY, JSON.stringify([...new Set([...(await getIgnored()), key])]));
}

const known = (label: string) => KNOWN.find(([re]) => re.test(label))?.[1] ?? null;

/** A stable name for grouping: the known service, else the first two words, lowercased. */
const keyOf = (label: string) =>
  (known(label) ?? label)
    .toLowerCase()
    .replace(/[^a-z ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(' ');

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

/** Recurring charges in expenses and bank texts that aren't tracked yet, and tracked ones whose price went up. */
export async function findSubscriptions(db: SQLiteDatabase): Promise<{ found: FoundSubscription[]; changes: PriceChange[] }> {
  const now = new Date();
  const inr = getMoneyDisplay().inrPerAed || 1;
  const [expenses, debits, subs, ignored] = await Promise.all([
    getExpensesInRange(db, subDays(now, 400).getTime(), now.getTime()),
    getBankDebits(),
    getSubscriptions(db),
    getIgnored(),
  ]);
  const charges: Charge[] = [
    ...expenses.map((e) => ({ at: e.spent_at ?? e.date, amount: e.amount, label: e.title })),
    ...debits
      .filter((d) => d.merchant && !d.flag)
      .map((d) => ({ at: d.at, amount: d.currency === 'INR' ? d.amount / inr : d.currency === 'USD' ? d.amount * 3.6725 : d.amount, label: d.merchant! })),
  ];

  const groups = new Map<string, Charge[]>();
  for (const c of charges) {
    const k = keyOf(c.label);
    if (k.length < 2) continue;
    const list = groups.get(k) ?? [];
    // The same charge logged as an expense and seen in a bank text: count it once.
    if (!list.some((x) => Math.abs(x.at - c.at) < 2 * 86_400_000 && Math.abs(x.amount - c.amount) < 1)) list.push(c);
    groups.set(k, list);
  }

  const tracked = subs.map((s) => ({ sub: s, key: keyOf(s.title) }));
  const found: FoundSubscription[] = [];
  const changes: PriceChange[] = [];

  for (const [key, list] of groups) {
    list.sort((a, b) => a.at - b.at);
    const last = list[list.length - 1]!;
    const gaps = list.slice(1).map((c, k) => (c.at - list[k]!.at) / 86_400_000);
    const gap = median(gaps);
    const amounts = list.map((c) => c.amount);
    const steady = (Math.max(...amounts) - Math.min(...amounts)) / Math.max(1, last.amount) < 0.2;
    const service = known(last.label);
    let cadence: FoundSubscription['cadence'] | null = null;
    if (list.length >= 2 && steady && gap >= 25 && gap <= 35) cadence = 'monthly';
    else if (list.length >= 2 && steady && gap >= 350 && gap <= 380) cadence = 'yearly';
    else if (service && now.getTime() - last.at < 40 * 86_400_000) cadence = 'monthly';
    if (!cadence) continue;

    const mine = tracked.find((t) => t.key === key || t.key.includes(key) || key.includes(t.key));
    if (mine) {
      if (last.amount > mine.sub.amount * 1.03 && now.getTime() - last.at < 45 * 86_400_000) changes.push({ sub: mine.sub, from: mine.sub.amount, to: Math.round(last.amount * 100) / 100 });
      continue;
    }
    if (ignored.includes(key)) continue;
    // Stopped: no charge for two cycles.
    if (now.getTime() - last.at > (cadence === 'monthly' ? 65 : 400) * 86_400_000) continue;
    let next = cadence === 'monthly' ? addMonths(new Date(last.at), 1) : addYears(new Date(last.at), 1);
    while (next < now) next = cadence === 'monthly' ? addMonths(next, 1) : addYears(next, 1);
    found.push({
      key,
      name: service ?? titleCase(key),
      amount: Math.round(last.amount * 100) / 100,
      cadence,
      last: last.at,
      next: format(next < addDays(now, 1) ? addDays(now, 1) : next, 'yyyy-MM-dd'),
      count: list.length,
      sure: list.length >= 2,
    });
  }
  found.sort((a, b) => Number(b.sure) - Number(a.sure) || b.amount - a.amount);
  return { found, changes };
}
