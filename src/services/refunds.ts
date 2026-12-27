import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getExpensesInRange, updateExpense } from '../db/repos';
import { getSkipped } from './expenseImport';
import { getBankDebits, getBankRefunds } from './moneyAuto';
import { groupDebits, nameScore } from './paymentMatch';
import { matchRefunds, refundKey } from './refundMatch';
import { refundNote, splitInfo } from './splitNote';

/** Refunds already dealt with: refund key → payment key (synced). */
const DONE_KEY = '@power_app_refunds_done';
const DAY = 86_400_000;

export type AppliedRefund = { title: string; amount: number };

async function getDone(): Promise<Record<string, string>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(DONE_KEY)) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

/** Takes refunds off the payment they belong to. The payment stays in History, marked refunded. */
export async function applyRefunds(db: SQLiteDatabase): Promise<AppliedRefund[]> {
  const refunds = await getBankRefunds();
  const done = await getDone();
  if (!refunds.some((r) => !done[refundKey(r)])) return [];
  const matches = matchRefunds(refunds, groupDebits(await getBankDebits()), done);
  if (!matches.length) return [];

  const skipped = await getSkipped();
  const expenses = await getExpensesInRange(db, Math.min(...matches.map((m) => m.payment.d.at)) - 3 * DAY, Date.now() + DAY);
  const used = new Set<string>();
  const out: AppliedRefund[] = [];
  for (const { refund, payment, ratio } of matches) {
    const { d, keys } = payment;
    const source = (e: (typeof expenses)[number]) => (e as { source?: string | null }).source ?? null;
    const free = expenses.filter((e) => !used.has(e.id) && !/Refunded AED/.test(e.notes ?? ''));
    const expense =
      free.find((e) => keys.includes(source(e) ?? '')) ??
      // Typed in by hand: same amount, close in time, and the name must look like the shop.
      free.find((e) => !source(e) && d.currency === 'AED' && Math.abs(e.amount - d.amount) <= 0.5 && Math.abs((e.spent_at ?? e.date) - d.at) <= 2 * DAY && nameScore(e.title, d.merchant) > 0);
    if (!expense) {
      // Never counted (deleted or skipped): nothing to take off. Otherwise wait until the payment is logged.
      if (keys.some((k) => skipped.has(k))) done[refundKey(refund)] = keys[0]!;
      continue;
    }
    used.add(expense.id);
    const full = splitInfo(expense)?.full ?? expense.amount;
    const back = Math.round(expense.amount * ratio * 100) / 100;
    await updateExpense(db, expense.id, {
      amount: ratio > 0.999 ? 0 : Math.round((expense.amount - back) * 100) / 100,
      notes: refundNote(expense.notes, Math.round(full * ratio * 100) / 100, full),
    });
    done[refundKey(refund)] = keys[0]!;
    out.push({ title: expense.title, amount: back });
  }
  await AsyncStorage.setItem(DONE_KEY, JSON.stringify(done));
  return out;
}
