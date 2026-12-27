import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionsAndroid, Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getExpoPaymentNotification } from 'expo-payment-notification';
import { upsertAlertBalance } from '../db/moneyRepos';
import { getMoneyDisplay } from '../utils/moneyDisplay';
import { parseMoneyTexts, type CreditEvent, type DebitEvent, type MoneyText, type RefundEvent } from './bankTexts';
import { getIncome, setIncome } from './savingsAdvisor';

const DEBITS_KEY = '@power_app_bank_debits';
const CREDITS_KEY = '@power_app_bank_credits';
const REFUNDS_KEY = '@power_app_bank_refunds';
const SCAN_KEY = '@power_app_sms_scan';
const DAY = 86_400_000;
const KEEP_DAYS = 400;
const KEEP_CREDIT_DAYS = 120;

export type ScanResult = { at: number; texts: number; accounts: number; salary: number | null; debits: number };

/** Charges seen in bank texts (kept on the phone for spotting subscriptions). */
export async function getBankDebits(): Promise<DebitEvent[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(DEBITS_KEY)) ?? '[]') as DebitEvent[];
  } catch {
    return [];
  }
}

/** Money received (not salary or refunds), kept on the phone so Sabr can ask what it was. Never income by itself. */
export async function getBankCredits(): Promise<CreditEvent[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(CREDITS_KEY)) ?? '[]') as CreditEvent[];
  } catch {
    return [];
  }
}

/** Refunds seen in bank texts, kept on the phone until they're matched to a payment. */
export async function getBankRefunds(): Promise<RefundEvent[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(REFUNDS_KEY)) ?? '[]') as RefundEvent[];
  } catch {
    return [];
  }
}

export async function getLastScan(): Promise<ScanResult | null> {
  try {
    const raw = await AsyncStorage.getItem(SCAN_KEY);
    return raw ? (JSON.parse(raw) as ScanResult) : null;
  } catch {
    return null;
  }
}

const toAed = (amount: number, currency: string) => (currency === 'INR' ? amount / (getMoneyDisplay().inrPerAed || 1) : amount);

/** Applies bank texts: latest balance per bank account → Net worth, latest salary → income, charges → kept for subscriptions. */
export async function applyMoneyTexts(db: SQLiteDatabase, texts: MoneyText[]): Promise<Omit<ScanResult, 'at' | 'texts'>> {
  const events = parseMoneyTexts(texts);

  // One account per bank and currency (card and account numbers differ in alerts, so they can't key it).
  const latest = new Map<string, (typeof events)[number] & { kind: 'balance' }>();
  for (const e of events) {
    // Unknown senders can't be tied to an account.
    if (e.kind !== 'balance' || e.currency === 'USD' || e.bank === 'Bank') continue;
    const key = `${e.bank}|${e.currency}`;
    if ((latest.get(key)?.at ?? 0) < e.at) latest.set(key, e);
  }
  let accounts = 0;
  for (const [source, e] of latest) {
    const name = `${e.bank}${e.currency === 'INR' ? ' (INR)' : ''}${e.last4 ? ` ··${e.last4}` : ''}`;
    if ((await upsertAlertBalance(db, { source, name, currency: e.currency as 'AED' | 'INR', amount: e.amount, at: e.at })) !== 'stale') accounts++;
  }

  // Salary: the usual credit (middle of the last three), so a bonus month doesn't count as pay. A typed income wins.
  const pays = events
    .filter((e): e is (typeof events)[number] & { kind: 'credit' } => e.kind === 'credit' && e.salary && Date.now() - e.at < 100 * DAY)
    .sort((a, b) => b.at - a.at)
    .slice(0, 3);
  let salary: number | null = null;
  if (pays.length) {
    const usual = [...pays].sort((a, b) => a.amount - b.amount)[Math.floor(pays.length / 2)]!;
    const cur = await getIncome();
    salary = Math.round(toAed(usual.amount, usual.currency));
    if (!cur || cur.auto) await setIncome({ salary, other: cur?.other ?? 0, auto: true, from: usual.bank });
  }

  const debits = events.filter((e): e is DebitEvent => e.kind === 'debit');
  if (debits.length) {
    // A re-read replaces what an older parser made of the same message (same time and amount).
    const fresh = new Set(debits.map((d) => `${d.at}|${d.amount}`));
    const old = (await getBankDebits()).filter((d) => !fresh.has(`${d.at}|${d.amount}`));
    const merged = [...old, ...debits].filter((d) => Date.now() - d.at < KEEP_DAYS * DAY);
    merged.sort((a, b) => a.at - b.at);
    await AsyncStorage.setItem(DEBITS_KEY, JSON.stringify(merged.slice(-3000)));
  }

  const credits = events.filter((e): e is CreditEvent => e.kind === 'credit' && !e.salary);
  if (credits.length) {
    const fresh = new Set(credits.map((c) => `${c.at}|${c.amount}`));
    const old = (await getBankCredits()).filter((c) => !fresh.has(`${c.at}|${c.amount}`));
    const merged = [...old, ...credits].filter((c) => Date.now() - c.at < KEEP_CREDIT_DAYS * DAY).sort((a, b) => a.at - b.at);
    await AsyncStorage.setItem(CREDITS_KEY, JSON.stringify(merged.slice(-1000)));
  }

  const refunds = events.filter((e): e is RefundEvent => e.kind === 'refund');
  if (refunds.length) {
    // The same refund as an SMS and an app alert: the first one read stays, so it's never taken off twice.
    const kept = await getBankRefunds();
    for (const r of refunds) if (!kept.some((k) => k.amount === r.amount && k.currency === r.currency && Math.abs(k.at - r.at) < 60_000)) kept.push(r);
    await AsyncStorage.setItem(REFUNDS_KEY, JSON.stringify(kept.filter((r) => Date.now() - r.at < KEEP_CREDIT_DAYS * DAY).slice(-500)));
  }
  return { accounts, salary, debits: debits.length };
}

/** Alerts the notification listener kept while Sabr was closed. */
export async function drainLiveTexts(db: SQLiteDatabase): Promise<void> {
  const raw = getExpoPaymentNotification()?.drainMoneyTexts?.();
  if (!raw || raw === '[]') return;
  try {
    await applyMoneyTexts(db, JSON.parse(raw) as MoneyText[]);
  } catch (e) {
    console.warn('[money texts]', e);
  }
}

/** One-time look back over bank SMS (asks for the SMS permission first). */
export async function scanSms(db: SQLiteDatabase, days = 200): Promise<ScanResult | 'denied' | 'unavailable'> {
  const mod = getExpoPaymentNotification();
  if (Platform.OS !== 'android' || !mod?.readSms) return 'unavailable';
  const ok = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS);
  if (ok !== PermissionsAndroid.RESULTS.GRANTED) return 'denied';
  const texts = JSON.parse(await mod.readSms(Date.now() - days * DAY, 8000)) as MoneyText[];
  const r = { at: Date.now(), texts: texts.length, ...(await applyMoneyTexts(db, texts)) };
  await AsyncStorage.setItem(SCAN_KEY, JSON.stringify(r));
  return r;
}
