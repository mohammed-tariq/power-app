import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Linking, Platform } from 'react-native';

import { ExpenseQuickAddSheet } from '../components/ExpenseQuickAddSheet';
import { useDatabase } from './DatabaseContext';
import { insertExpense } from '../db/repos';
import type { ExpenseCategoryId } from '../data/expenseCategories';
import { getMoneyDisplay } from '../utils/moneyDisplay';
import { getExpoPaymentNotification } from 'expo-payment-notification';

type QuickAddOpenArgs = {
  initialAmount?: string;
  initialTitle?: string;
  initialNotes?: string;
  fromWallet?: boolean;
};

type Ctx = {
  openQuickAdd: (args?: QuickAddOpenArgs) => void;
  closeQuickAdd: () => void;
};

const ExpenseQuickAddContext = createContext<Ctx | undefined>(undefined);

export function useExpenseQuickAdd(): Ctx {
  const v = useContext(ExpenseQuickAddContext);
  if (!v) throw new Error('useExpenseQuickAdd must be used inside ExpenseQuickAddProvider');
  return v;
}

export function ExpenseQuickAddProvider({ children }: { children: React.ReactNode }) {
  const { db, ready, bump } = useDatabase();
  const [open, setOpen] = useState(false);
  const [sheetKey, setSheetKey] = useState(0);
  const [args, setArgs] = useState<QuickAddOpenArgs>({});

  const openQuickAdd = useCallback((a?: QuickAddOpenArgs) => {
    setArgs(a ?? {});
    setSheetKey((k) => k + 1);
    setOpen(true);
  }, []);

  const closeQuickAdd = useCallback(() => {
    setOpen(false);
  }, []);

  const onSave = useCallback(
    async (payload: {
      amount: number;
      category: ExpenseCategoryId;
      title: string;
      notes: string | null;
    }) => {
      if (!db) return;
      const t = Date.now();
      await insertExpense(db, {
        title: payload.title,
        amount: payload.amount,
        category: payload.category,
        currency: 'AED',
        is_planned: false,
        date: t,
        spent_at: t,
        notes: payload.notes,
      });
      bump();
    },
    [db, bump],
  );

  // "Spent AED 72.98 at Carrefour?" notifications (posted natively from bank alerts) open ihsan://quick-add.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const open = (url: string | null) => {
      if (!url?.startsWith('ihsan://quick-add')) return;
      const q = new URLSearchParams(url.split('?')[1] ?? '');
      const nid = Number(q.get('nid'));
      if (nid) getExpoPaymentNotification()?.dismissAlert?.(nid);
      const raw = Number(q.get('amount'));
      const currency = (q.get('currency') ?? 'AED').toUpperCase();
      // Money is kept in AED: an INR alert is converted at the rate set on the Money screen.
      const aed = currency === 'INR' ? raw / getMoneyDisplay().inrPerAed : raw;
      openQuickAdd({
        initialAmount: Number.isFinite(aed) && aed > 0 ? String(Math.round(aed * 100) / 100) : '',
        initialTitle: q.get('title') ?? 'Payment',
        initialNotes: currency !== 'AED' && Number.isFinite(raw) ? `${currency} ${raw.toLocaleString()}` : undefined,
        fromWallet: true,
      });
    };
    void Linking.getInitialURL().then(open);
    const sub = Linking.addEventListener('url', (e) => open(e.url));
    return () => sub.remove();
  }, [openQuickAdd]);

  const value = useMemo(
    () => ({
      openQuickAdd,
      closeQuickAdd,
    }),
    [openQuickAdd, closeQuickAdd],
  );

  return (
    <ExpenseQuickAddContext.Provider value={value}>
      {children}
      <ExpenseQuickAddSheet
        key={sheetKey}
        visible={open}
        onClose={closeQuickAdd}
        onSave={onSave}
        initialAmount={args.initialAmount}
        initialTitle={args.initialTitle}
        initialNotes={args.initialNotes}
        fromWallet={args.fromWallet}
      />
    </ExpenseQuickAddContext.Provider>
  );
}
