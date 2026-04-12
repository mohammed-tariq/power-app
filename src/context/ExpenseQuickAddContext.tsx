import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter, Platform } from 'react-native';

import { ExpenseQuickAddSheet } from '../components/ExpenseQuickAddSheet';
import { useDatabase } from './DatabaseContext';
import { insertExpense } from '../db/repos';
import type { ExpenseCategoryId } from '../data/expenseCategories';
import { parseAmountFromPaymentText } from '../utils/parsePaymentText';

type QuickAddOpenArgs = {
  initialAmount?: string;
  initialTitle?: string;
  initialNotes?: string;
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

type PaymentNativePayload = {
  packageName: string;
  title: string;
  text: string;
  combinedText: string;
};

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

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = DeviceEventEmitter.addListener('paymentNotification', (raw: PaymentNativePayload) => {
      const combined = raw?.combinedText ?? `${raw?.title ?? ''} ${raw?.text ?? ''}`;
      const amt = parseAmountFromPaymentText(combined);
      openQuickAdd({
        initialAmount: amt != null ? String(amt) : '',
        initialTitle: raw?.title?.trim() || raw?.text?.trim()?.slice(0, 80) || 'Payment',
        initialNotes: raw?.packageName ? `via ${raw.packageName}` : undefined,
      });
    });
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
      />
    </ExpenseQuickAddContext.Provider>
  );
}
