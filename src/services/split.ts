import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { updateExpense } from '../db/repos';
import { getSharedCards } from './expenseImport';
import { splitInfo, splitNote, waysNote } from './splitNote';

type Payment = { id: string; amount: number; notes: string | null };

const cents = (n: number) => Math.round(n * 100) / 100;

/** Counts a shared-card payment in full, or as the user's share again. */
export async function setExpenseSplit(db: SQLiteDatabase, e: Payment, split: boolean): Promise<void> {
  const info = splitInfo(e);
  if (!info?.last4 || !e.notes) return;
  const share = (await getSharedCards()).find((c) => c.last4 === info.last4)?.share ?? 0.5;
  await updateExpense(db, e.id, {
    amount: split ? cents(info.full * share) : info.full,
    notes: splitNote(e.notes, split),
  });
}

/** Who shares a payment: just the user (1), the roommate, or `n` people (someone else). */
export type SplitChoice = number | 'roommate';

/**
 * Shares any payment so only the user's part counts: with the roommate (their card's share, or half),
 * or between `n` people, the user included (1 counts it in full). Returns the amount now counted.
 */
export async function setExpenseWays(db: SQLiteDatabase, e: Payment, choice: SplitChoice): Promise<number> {
  const n = choice === 'roommate' ? 2 : Math.max(1, Math.min(50, Math.round(choice)));
  const info = splitInfo(e);
  const full = info?.full ?? e.amount;
  if (info?.last4 && e.notes) {
    // A shared card is the roommate's: "roommate" uses the card's share; anyone else is an even split noted on its own.
    const share = (await getSharedCards()).find((c) => c.last4 === info.last4)?.share ?? 0.5;
    const amount = n === 1 ? full : cents(choice === 'roommate' ? full * share : full / n);
    const base = splitNote(waysNote(e.notes, 1, full) ?? '', choice === 'roommate');
    await updateExpense(db, e.id, { amount, notes: choice === 'roommate' || n === 1 ? base : waysNote(base, n, full) });
    return amount;
  }
  const amount = cents(full / n);
  await updateExpense(db, e.id, { amount, notes: waysNote(e.notes, choice === 'roommate' ? 'roommate' : n, full) });
  return amount;
}

const TWO_WAY_FIX_KEY = '@power_app_split_two_way_roommate';

/**
 * Once: splits made with the old "2 · roommate" chip (noted "Split 2 ways") were all with the roommate,
 * so they become "Split with roommate" and count in the roommate card. Later "2 people" splits are left alone.
 */
export async function fixOldTwoWaySplits(db: SQLiteDatabase): Promise<void> {
  if ((await AsyncStorage.getItem(TWO_WAY_FIX_KEY).catch(() => null)) === '1') return;
  await db.runAsync("UPDATE expenses SET notes = replace(notes, 'Split 2 ways:', 'Split with roommate:'), updated_at = ? WHERE notes LIKE '%Split 2 ways:%'", [Date.now()]);
  await AsyncStorage.setItem(TWO_WAY_FIX_KEY, '1');
}
