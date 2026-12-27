import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getExpoPaymentNotification } from 'expo-payment-notification';
import { CHANNELS } from '../notifications/setup';
import { formatAed } from '../utils/money';
import { addMonths, format, parseISO } from 'date-fns';
import { addDebtPayment, getDebtPayments, getDebts, updateDebt } from '../db/moneyRepos';
import { categorize, findNewPayments, importPayments, skipPayments, type NewPayment } from './expenseImport';
import { drainLiveTexts, scanSms } from './moneyAuto';
import { applyRefunds, type AppliedRefund } from './refunds';
import { findTransfers, type Transfer } from './transfers';

/** Set once the first SMS catch-up is reviewed; payments after this are logged automatically. */
export const AUTOLOG_SINCE_KEY = '@power_app_autolog_since';
const NOTIFIED_KEY = '@power_app_payments_notified';

export async function getAutoLogSince(): Promise<number | null> {
  const v = Number(await AsyncStorage.getItem(AUTOLOG_SINCE_KEY));
  return v > 0 ? v : null;
}

/** Turns automatic logging on from `since`; the "Log it?" prompt is no longer needed. */
export async function startAutoLog(since: number): Promise<void> {
  await AsyncStorage.setItem(AUTOLOG_SINCE_KEY, String(since));
  getExpoPaymentNotification()?.setAlertsEnabled?.(false);
}

let running = false;

/**
 * Reads new bank alerts, then logs every clear payment (merchant, AED, not a transfer) with an AI category.
 * Anything unclear gets one notification that opens the review screen. Runs on open and in the background.
 */
export type AutoLogResult = { logged: number; review: number; loggedItems: NewPayment[]; reviewItems: NewPayment[]; /** Newly seen money to or from people, to ask about. */ transfers: Transfer[]; /** Taken off the payment they belong to. */ refunds: AppliedRefund[] };

export async function autoLog(db: SQLiteDatabase, opts: { quiet?: boolean } = {}): Promise<AutoLogResult> {
  const none: AutoLogResult = { logged: 0, review: 0, loggedItems: [], reviewItems: [], transfers: [], refunds: [] };
  if (running) return none;
  running = true;
  try {
    await drainLiveTexts(db);
    const since = await getAutoLogSince();
    if (!since) return none;
    const { fresh: all } = await findNewPayments(db, since);
    const transfers = await findTransfers(db, since);
    // Transfers are asked about ("what was it for?"), never logged or ticked as payments.
    const fresh = all.filter((p) => p.flag !== 'transfer');
    if (!fresh.length && !transfers.length) return { ...none, refunds: await applyRefunds(db) };
    const labelled = await categorize(fresh);
    const clear = labelled.filter((p) => p.suggested);
    await importPayments(db, clear);
    const refunds = await applyRefunds(db);

    // A loan or pay-later instalment (Tabby…) paying an open loan in Debts is recorded there, not as spending.
    const debts = (await getDebts(db)).filter((d) => d.status === 'open');
    const paid: string[] = [];
    for (const p of labelled.filter((x) => x.flag === 'loan')) {
      const words = `${p.merchant ?? ''} ${p.title}`.toLowerCase();
      // By name first; a bank SMS often has none, so then by the monthly amount (one loan only, to be sure).
      const byAmount = debts.filter((d) => d.kind === 'loan' && (d.monthly_payment ?? 0) > 0 && Math.abs(d.monthly_payment! - p.amount) < 1);
      const debt = debts.find((d) => words.includes(d.person.toLowerCase().split(' ')[0]!)) ?? (byAmount.length === 1 ? byAmount[0] : undefined);
      if (!debt) continue;
      paid.push(p.key);
      // Already marked paid by hand ("Paid" in Needs you): just stop asking about the SMS.
      if (await alreadyPaid(db, debt.id, p.amount, p.at)) continue;
      await addDebtPayment(db, debt.id, p.amount, `${p.bank} · from bank SMS`);
      // Paid from the SMS: the next instalment is due a month on, so Needs you doesn't ask again.
      if (debt.due_date && Math.abs(parseISO(debt.due_date).getTime() - p.at) <= 12 * 86_400_000) {
        await updateDebt(db, debt.id, { due_date: format(addMonths(parseISO(debt.due_date), 1), 'yyyy-MM-dd') });
      }
    }
    if (paid.length) await skipPayments(paid);
    const unclear = labelled.filter((p) => !p.suggested && !paid.includes(p.key));

    // One nudge per unclear payment (never twice for the same one).
    const notified = new Set(JSON.parse((await AsyncStorage.getItem(NOTIFIED_KEY)) ?? '[]') as string[]);
    const fresh2 = unclear.filter((p) => !notified.has(p.key));
    const newTransfers = transfers.filter((t) => !notified.has(t.key));
    // Pull to refresh shows its own popup instead of a notification.
    if (fresh2.length && !opts.quiet) {
      const one = fresh2.length === 1 ? fresh2[0]! : null;
      await Notifications.scheduleNotificationAsync({
        identifier: `snooze-payments-${Date.now()}`,
        content: {
          title: one ? `${formatAed(one.amount)} ${one.merchant ? `at ${one.merchant}` : `from ${one.bank}`}: log it?` : `${fresh2.length} payments need a look`,
          body: one
            ? one.flag
              ? `Looks like a ${one.flag === 'atm' ? 'cash withdrawal' : one.flag === 'card_payment' ? 'card bill payment' : 'loan payment'}. Tap to log or skip.`
              : 'Not sure what this was. Tap to add it.'
            : 'Cash, card bills or payments without a shop name. Tap to log or skip.',
          data: { url: 'ihsan://payments' },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: Date.now() + 1500, channelId: CHANNELS.money },
      });
    }
    if (newTransfers.length && !opts.quiet) {
      const t = newTransfers.length === 1 ? newTransfers[0]! : null;
      await Notifications.scheduleNotificationAsync({
        identifier: `snooze-transfers-${Date.now()}`,
        content: {
          title: t
            ? t.dir === 'out'
              ? `You sent ${formatAed(t.amount)}${t.person ? ` to ${t.person}` : ''}: what for?`
              : `${t.person ?? 'Someone'} sent you ${formatAed(t.amount)}: what is it?`
            : `${newTransfers.length} transfers: what were they for?`,
          body: 'Not counted as spending or income until you say. Tap to answer.',
          data: { url: 'ihsan://payments' },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: Date.now() + 1500, channelId: CHANNELS.money },
      });
    }
    // Shown once either way (notification or popup), so the background run doesn't nudge again.
    if (fresh2.length || newTransfers.length) {
      for (const p of [...fresh2, ...newTransfers]) notified.add(p.key);
      await AsyncStorage.setItem(NOTIFIED_KEY, JSON.stringify([...notified].slice(-2000)));
    }
    return { logged: clear.length + paid.length, review: unclear.length, loggedItems: clear, reviewItems: unclear, transfers, refunds };
  } finally {
    running = false;
  }
}

/**
 * Money's pull to refresh: read the last 7 days of bank SMS (catches anything the alert listener missed),
 * update balances and salary, then log new payments. Returns what changed for a popup.
 */
export async function refreshFromSms(db: SQLiteDatabase): Promise<(AutoLogResult & { accounts: number }) | 'denied' | 'unavailable'> {
  const scan = await scanSms(db, 7);
  if (scan === 'denied' || scan === 'unavailable') return scan;
  return { ...(await autoLog(db, { quiet: true })), accounts: scan.accounts };
}

/** A payment of about this amount already recorded on this debt within 12 days of `at`. */
export async function alreadyPaid(db: SQLiteDatabase, debtId: string, amount: number, at: number): Promise<boolean> {
  return (await getDebtPayments(db, debtId)).some((x) => Math.abs(x.amount - amount) < 1 && Math.abs(x.at - at) <= 12 * 86_400_000);
}
