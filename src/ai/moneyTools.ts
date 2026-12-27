import { format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { EXPENSE_CATEGORIES, labelForCategoryId, normalizeExpenseCategoryId } from '../data/expenseCategories';
import { addDebtPayment, getDebts } from '../db/moneyRepos';
import { getExpense, updateExpense } from '../db/repos';
import { alreadyPaid, getAutoLogSince } from '../services/autoLog';
import { findNewPayments, importPayments, skipPayments, type NewPayment } from '../services/expenseImport';
import { setExpenseWays } from '../services/split';
import { splitInfo } from '../services/splitNote';
import { answerTransfer, findTransfers, type Transfer, type TransferAnswer } from '../services/transfers';
import { formatAed } from '../utils/money';
import type { AiTool } from './tools';

/**
 * Tools for what's waiting in Needs you: money to or from people, bank payments Sabr couldn't place,
 * and splitting any payment. The user explains in their own words; the model settles it with these.
 */

type Input = Record<string, unknown>;
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v.trim() : v == null ? fallback : String(v));
const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : fallback;
};
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required });
const S = (description: string) => ({ type: 'string', description });
const N = (description: string) => ({ type: 'number', description });
const E = (values: string[], description: string) => ({ type: 'string', enum: values, description });
const CATEGORY_IDS = EXPENSE_CATEGORIES.map((c) => c.id);
const when = (at: number) => format(at, 'yyyy-MM-dd HH:mm');

async function pending(db: SQLiteDatabase): Promise<{ transfers: Transfer[]; payments: NewPayment[] }> {
  const since = await getAutoLogSince();
  if (!since) return { transfers: [], payments: [] };
  const [transfers, found] = await Promise.all([findTransfers(db, since), findNewPayments(db, since)]);
  return { transfers, payments: found.fresh.filter((p) => !p.suggested && p.flag !== 'transfer') };
}

const ANSWERS = ['spent', 'lent_or_borrowed', 'repay_debt', 'paid_back', 'own_account', 'not_counted'] as const;
const ANSWER_TEXT: Record<(typeof ANSWERS)[number], string> = {
  spent: 'Spending',
  lent_or_borrowed: 'Add to Debts',
  repay_debt: 'Pays back a debt',
  paid_back: 'They paid you back for a payment',
  own_account: 'Your own account',
  not_counted: 'Not counted',
};

export const MONEY_TOOLS: AiTool[] = [
  {
    kind: 'read',
    area: 'money',
    spec: {
      name: 'list_pending_money',
      description:
        'What is waiting in Needs you for money: transfers to or from people ("what was it for?") and bank payments Sabr could not place (card bills, loan payments, no shop name). Each has a key for answer_transfer or handle_bank_payment.',
      inputSchema: obj({}),
    },
    run: async (db) => {
      const { transfers, payments } = await pending(db);
      return {
        transfers: transfers.map((t) => ({ key: t.key, direction: t.dir === 'out' ? 'sent' : 'received', person: t.person, amountAed: t.amount, when: when(t.at), bank: t.bank })),
        bankPayments: payments.map((p) => ({ key: p.key, title: p.title, amountAed: p.amount, when: when(p.at), bank: p.bank, kind: p.flag ?? 'unknown', shop: p.merchant })),
      };
    },
  },
  {
    kind: 'write',
    area: 'money',
    spec: {
      name: 'answer_transfer',
      description:
        'Say what a transfer to or from a person was for (key from list_pending_money). spent: counts as spending (needs category). lent_or_borrowed: starts or adds to a debt with them. repay_debt: pays back an open debt (debt_id from list_debts). paid_back: money RECEIVED that is their part of a payment the user made (expense_id from query_expenses); only what is left of that payment stays counted. own_account: the user\'s own account, never asked again. not_counted: a gift, family support or settled another way.',
      inputSchema: obj(
        {
          key: S('Transfer key from list_pending_money'),
          answer: E([...ANSWERS], 'What it was'),
          current: S('The transfer, e.g. "Received AED 170 from Ayman · 24 Dec", for the confirm card'),
          category: E(CATEGORY_IDS, 'For spent: the category'),
          title: S('For spent: what it was for'),
          person: S('For lent_or_borrowed: who, if the transfer has no name'),
          debt_id: S('For repay_debt: the debt id'),
          expense_id: S('For paid_back: the payment it pays back'),
          expense: S('For paid_back: that payment, e.g. "DEWA · AED 340 · 20 Dec", for the confirm card'),
        },
        ['key', 'answer', 'current'],
      ),
    },
    preview: (i) => {
      const a = str(i.answer) as (typeof ANSWERS)[number];
      return {
        title: 'Settle transfer',
        lines: [
          str(i.current, 'Transfer'),
          `→ ${ANSWER_TEXT[a] ?? a}${a === 'spent' && i.category ? ` · ${labelForCategoryId(str(i.category))}${i.title ? ` · ${str(i.title)}` : ''}` : ''}${a === 'paid_back' && i.expense ? ` · ${str(i.expense)}` : ''}${a === 'lent_or_borrowed' && i.person ? ` · ${str(i.person)}` : ''}`,
        ],
      };
    },
    run: async (db, i: Input) => {
      const t = (await pending(db)).transfers.find((x) => x.key === str(i.key));
      if (!t) throw new Error('That transfer is no longer waiting (already answered?). Call list_pending_money again.');
      const a = str(i.answer);
      let answer: TransferAnswer;
      if (a === 'spent') {
        if (!i.category) throw new Error('Pick a category for spending.');
        answer = { kind: 'spent', category: normalizeExpenseCategoryId(str(i.category)), title: str(i.title) || (t.person ? `Paid ${t.person}` : 'Transfer') };
      } else if (a === 'lent_or_borrowed') {
        const person = str(i.person) || t.person;
        if (!person) throw new Error('Ask the user who it was.');
        answer = { kind: 'debt', person };
      } else if (a === 'repay_debt') {
        if (!str(i.debt_id)) throw new Error('Need the debt id from list_debts.');
        answer = { kind: 'repay', debtId: str(i.debt_id) };
      } else if (a === 'paid_back') {
        if (t.dir !== 'in') throw new Error('Only money received can pay a payment back.');
        if (!str(i.expense_id)) throw new Error('Need the expense id of the payment it pays back (query_expenses).');
        answer = { kind: 'payback', expenseId: str(i.expense_id) };
      } else answer = { kind: a === 'own_account' ? 'own' : 'ignore' };
      return { message: await answerTransfer(db, t, answer) };
    },
  },
  {
    kind: 'write',
    area: 'money',
    spec: {
      name: 'handle_bank_payment',
      description:
        'Settle a bank payment Sabr could not place (key from list_pending_money). log: add it as spending (title, category, optional split_ways when shared). loan_payment: record it against an open loan in Debts (debt_id from list_debts), not spending. skip: not spending at all (a card bill, money moved between own accounts).',
      inputSchema: obj(
        {
          key: S('Payment key from list_pending_money'),
          action: E(['log', 'loan_payment', 'skip'], 'What to do'),
          current: S('The payment, e.g. "Emirates NBD · AED 1,938 · 26 Dec", for the confirm card'),
          title: S('For log: a clear name'),
          category: E(CATEGORY_IDS, 'For log: the category'),
          split_ways: N('For log: people sharing it, the user included (default 1)'),
          with_roommate: { type: 'boolean', description: 'For log: shared with the roommate (instead of split_ways)' },
          debt_id: S('For loan_payment: the loan'),
          debt: S('For loan_payment: the loan\'s name, for the confirm card'),
        },
        ['key', 'action', 'current'],
      ),
    },
    preview: (i) => {
      const a = str(i.action);
      const ways = Math.round(num(i.split_ways, 1));
      return {
        title: a === 'log' ? 'Add to spending' : a === 'loan_payment' ? 'Record loan payment' : 'Not spending',
        lines: [
          str(i.current, 'Payment'),
          a === 'log'
            ? `→ ${str(i.title, 'Payment')} · ${labelForCategoryId(str(i.category))}${i.with_roommate === true ? ' · with roommate' : ways > 1 ? ` · split ${ways} ways` : ''}`
            : a === 'loan_payment'
              ? `→ ${str(i.debt, 'Loan')} in Debts`
              : '→ Skipped, not counted',
        ],
      };
    },
    run: async (db, i) => {
      const p = (await pending(db)).payments.find((x) => x.key === str(i.key));
      if (!p) throw new Error('That payment is no longer waiting. Call list_pending_money again.');
      const a = str(i.action);
      if (a === 'skip') {
        await skipPayments([p.key]);
        return { message: `${p.title} ${formatAed(p.amount)}: not counted` };
      }
      if (a === 'loan_payment') {
        const debt = (await getDebts(db)).find((d) => d.id === str(i.debt_id));
        if (!debt) throw new Error('No open debt with that id. Call list_debts.');
        await skipPayments([p.key]);
        if (await alreadyPaid(db, debt.id, p.amount, p.at)) return { message: `Already recorded on ${debt.title ?? debt.person}, so it isn't added twice` };
        await addDebtPayment(db, debt.id, p.amount, `${p.bank} · from bank SMS`);
        return { message: `${formatAed(p.amount)} paid towards ${debt.title ?? debt.person}` };
      }
      if (!i.category) throw new Error('Pick a category.');
      await importPayments(db, [{ ...p, title: str(i.title) || p.title, category: normalizeExpenseCategoryId(str(i.category)), suggested: true }]);
      const ways = Math.round(num(i.split_ways, 1));
      const row = await db.getFirstAsync<{ id: string; amount: number; notes: string | null }>('SELECT id, amount, notes FROM expenses WHERE source = ?', [p.key]);
      if (row && (ways > 1 || i.with_roommate === true)) {
        const mine = await setExpenseWays(db, row, i.with_roommate === true ? 'roommate' : ways);
        return { message: `Added ${str(i.title) || p.title}: ${formatAed(mine)}, your share of ${formatAed(p.amount)}` };
      }
      return { message: `Added ${str(i.title) || p.title} · ${formatAed(p.amount)}` };
    },
  },
  {
    kind: 'write',
    area: 'money',
    spec: {
      name: 'split_expense',
      description:
        'Share an existing payment so only the user\'s part counts: with_roommate for the roommate, or ways for anyone else (ways counts the user too; 1 counts it in full again). Ids come from query_expenses.',
      inputSchema: obj(
        {
          expense_id: S('Expense id'),
          ways: N('How many people share it, the user included (not the roommate)'),
          with_roommate: { type: 'boolean', description: 'Shared with the roommate' },
          current: S('The payment, e.g. "Carrefour · AED 240 · 22 Dec", for the confirm card'),
        },
        ['expense_id', 'current'],
      ),
    },
    preview: (i) => {
      const ways = Math.round(num(i.ways, 1));
      if (i.with_roommate === true) return { title: 'Split with roommate', lines: [str(i.current, 'Payment'), '→ only your share counts'] };
      return { title: ways > 1 ? `Split ${ways} ways` : 'Count in full', lines: [str(i.current, 'Payment'), ways > 1 ? '→ only your share counts' : '→ the full price counts'] };
    },
    run: async (db, i) => {
      const e = await getExpense(db, str(i.expense_id));
      if (!e) throw new Error('That expense no longer exists.');
      const before = { amount: e.amount, notes: e.notes };
      const roommate = i.with_roommate === true;
      const ways = roommate ? 2 : Math.max(1, Math.round(num(i.ways, 1)));
      const mine = await setExpenseWays(db, e, roommate ? 'roommate' : ways);
      const full = splitInfo({ notes: (await getExpense(db, e.id))?.notes ?? null, amount: mine })?.full ?? e.amount;
      return {
        message: roommate ? `${e.title}: split with your roommate, ${formatAed(mine)} of ${formatAed(full)} counts` : ways > 1 ? `${e.title}: split ${ways} ways, ${formatAed(mine)} of ${formatAed(full)} counts` : `${e.title}: counted in full, ${formatAed(mine)}`,
        undo: async () => {
          await updateExpense(db, e.id, before);
        },
      };
    },
  },
];
