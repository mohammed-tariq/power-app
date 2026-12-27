import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { addDebtPayment, getDebts, insertDebt, updateDebt, type DebtKind } from '../db/moneyRepos';
import { getExpense, getExpensesInRange, updateExpense } from '../db/repos';
import type { ExpenseRow } from '../db/types';
import { formatAed } from '../utils/money';
import { paybackNote } from './splitNote';
import { getMoneyDisplay } from '../utils/moneyDisplay';
import { findNewPayments, getSkipped, importPayments, skipPayments } from './expenseImport';
import { getBankCredits, getBankDebits } from './moneyAuto';
import { debitKey } from './paymentMatch';
import { openTransfers, personKey, type RawTransfer } from './transferMatch';

/**
 * Money sent to or received from people. It's never spending or income by itself: Sabr asks what it was for,
 * and only the answer changes anything (spending, or a debt either way).
 */
export type Transfer = RawTransfer & { /** In AED. */ amount: number };

export type TransferAnswer =
  | { kind: 'spent'; category: string; title: string }
  /** They owe you (sent) or you owe them (received): starts a debt, or adds to the open one with them. */
  | { kind: 'debt'; person: string }
  /** Paying back an open debt, whichever side owes. */
  | { kind: 'repay'; debtId: string }
  /** Received: their part of something the user paid for. Only what's left counts as the user's spending. */
  | { kind: 'payback'; expenseId: string }
  /** Your own account: never asked about this name again. */
  | { kind: 'own' }
  | { kind: 'ignore' };

/** Names the user marked as their own accounts (synced). */
const OWN_KEY = '@power_app_own_transfers';

async function getOwn(): Promise<Set<string>> {
  try {
    return new Set(JSON.parse((await AsyncStorage.getItem(OWN_KEY)) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

const toAed = (n: number, c: RawTransfer['currency']) => Math.round((c === 'INR' ? n / (getMoneyDisplay().inrPerAed || 1) : c === 'USD' ? n * 3.6725 : n) * 100) / 100;

/** Transfers since `since` still waiting for an answer, newest first. */
export async function findTransfers(db: SQLiteDatabase, since: number): Promise<Transfer[]> {
  const [debits, credits, skipped, own, payments] = await Promise.all([getBankDebits(), getBankCredits(), getSkipped(), getOwn(), findNewPayments(db, since)]);
  // A sent transfer that's already in Money (added from here, or typed in by hand) needs no question.
  const open = new Set(payments.fresh.map((p) => p.key));
  const sent = debits.filter((d) => d.flag === 'transfer');
  const done = new Set([...skipped, ...sent.map(debitKey).filter((k) => !open.has(k))]);
  const all: RawTransfer[] = [
    ...sent.map((d) => ({ key: debitKey(d), dir: 'out' as const, at: d.at, bank: d.bank, currency: d.currency, raw: d.amount, person: d.merchant })),
    ...credits.map((c) => ({ key: `in:${c.at}|${c.amount}`, dir: 'in' as const, at: c.at, bank: c.bank, currency: c.currency, raw: c.amount, person: c.from })),
  ].filter((t) => t.at >= since);
  return openTransfers(all, own, done).map((t) => ({ ...t, amount: toAed(t.raw, t.currency) }));
}

/** Applies the answer; returns a line for the toast. */
export async function answerTransfer(db: SQLiteDatabase, t: Transfer, a: TransferAnswer): Promise<string> {
  const note = `${t.bank} transfer`;
  if (a.kind === 'spent') {
    // The expense carries the message's key, so it's done without a skip.
    await importPayments(db, [
      {
        key: t.key,
        at: t.at,
        amount: t.amount,
        original: { amount: t.raw, currency: t.currency },
        bank: t.bank,
        merchant: t.person,
        flag: 'transfer',
        card: null,
        fullAmount: null,
        title: a.title,
        category: a.category,
        suggested: false,
      },
    ]);
    return `${a.title} added to spending`;
  }
  if (a.kind === 'debt') {
    const kind: DebtKind = t.dir === 'out' ? 'owed_to_me' : 'i_owe';
    const open = (await getDebts(db)).find((d) => d.status === 'open' && d.kind === kind && personKey(d.person) === personKey(a.person));
    if (open) await updateDebt(db, open.id, { principal: open.principal + t.amount });
    else await insertDebt(db, { kind, person: a.person, principal: t.amount, notes: `From ${note}` });
    await skipPayments([t.key]);
    return kind === 'owed_to_me' ? `${a.person} owes you this now` : `You owe ${a.person} this now`;
  }
  if (a.kind === 'payback') {
    const e = await getExpense(db, a.expenseId);
    if (!e) throw new Error('That payment no longer exists');
    const back = Math.min(t.amount, e.amount);
    const left = Math.round((e.amount - back) * 100) / 100;
    await updateExpense(db, e.id, { amount: left, notes: paybackNote(e.notes, back, e.amount) });
    await skipPayments([t.key]);
    return left > 0 ? `${e.title}: ${formatAed(left)} is yours now` : `${e.title} is fully paid back`;
  }
  if (a.kind === 'repay') {
    await addDebtPayment(db, a.debtId, t.amount, note);
    await skipPayments([t.key]);
    return 'Recorded in Debts';
  }
  if (a.kind === 'own' && t.person) {
    const own = await getOwn();
    own.add(personKey(t.person));
    await AsyncStorage.setItem(OWN_KEY, JSON.stringify([...own]));
  }
  await skipPayments([t.key]);
  return 'Not counted';
}

/**
 * What money received could be paying back: payments in the 45 days before it, best guesses first
 * (it's about half, a third… of the payment, or the same amount, and close in time).
 */
export async function paybackCandidates(db: SQLiteDatabase, t: Transfer, limit = 12): Promise<ExpenseRow[]> {
  const rows = (await getExpensesInRange(db, t.at - 45 * 86_400_000, t.at + 3_600_000)).filter((e) => e.amount >= t.amount - 0.01);
  const fit = (e: ExpenseRow) => {
    const parts = e.amount / t.amount;
    const even = Math.abs(parts - Math.round(parts)) < 0.04 && Math.round(parts) <= 10 ? 0 : 1;
    const days = (t.at - (e.spent_at ?? e.date)) / 86_400_000;
    return even * 10 + Math.max(0, days) / 5;
  };
  return rows.sort((a, b) => fit(a) - fit(b)).slice(0, limit);
}
