import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import {
  DEFAULT_EXPENSE_CATEGORY,
  EXPENSE_CATEGORIES,
  type ExpenseCategoryId,
} from '../data/expenseCategories';
import { ng } from '../theme/nightGarden';

/** Labels that fit the 4-column grid. */
const SHORT_LABEL: Partial<Record<ExpenseCategoryId, string>> = {
  weekend_fun: 'Fun',
  entertainment: 'Movies',
  internet_bills: 'Bills',
};

const AUTO_DISMISS_MS = 60_000;

export type ExpenseQuickAddPayload = {
  amount: number;
  category: ExpenseCategoryId;
  title: string;
  notes: string | null;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  onSave: (payload: ExpenseQuickAddPayload) => void | Promise<void>;
  /** Prefilled amount string (digits / decimal) */
  initialAmount?: string;
  /** Suggested title e.g. from notification */
  initialTitle?: string;
  /** Optional note hint */
  initialNotes?: string;
  /** Opened by the Wallet notification listener (changes the header copy). */
  fromWallet?: boolean;
};

export function ExpenseQuickAddSheet({
  visible,
  onClose,
  onSave,
  initialAmount = '',
  initialTitle = '',
  initialNotes = '',
  fromWallet = false,
}: Props) {
  const insets = useSafeAreaInsets();
  const amountRef = useRef<TextInput>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategoryId>(DEFAULT_EXPENSE_CATEGORY);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setAmount(initialAmount);
    setTitle(initialTitle || '');
    setNotes(initialNotes || '');
    setCategory(DEFAULT_EXPENSE_CATEGORY);
    const t = setTimeout(() => amountRef.current?.focus(), 300);
    return () => clearTimeout(t);
  }, [visible, initialAmount, initialTitle, initialNotes]);

  useEffect(() => {
    if (!visible) return;
    const id = setTimeout(() => onCloseRef.current(), AUTO_DISMISS_MS);
    return () => clearTimeout(id);
  }, [visible]);

  const submit = async () => {
    const cleaned = amount.replace(/,/g, '.').replace(/[^\d.]/g, '');
    const n = parseFloat(cleaned);
    if (Number.isNaN(n) || n <= 0) return;
    const t = title.trim() || EXPENSE_CATEGORIES.find((c) => c.id === category)?.label || 'Expense';
    setSaving(true);
    try {
      await onSave({
        amount: n,
        category,
        title: t,
        notes: notes.trim() || null,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const amountOk = parseFloat(amount.replace(/,/g, '.').replace(/[^\d.]/g, '')) > 0;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior="padding"
        className="flex-1 justify-end"
      >
        <Pressable className="flex-1 bg-black/60" onPress={onClose} accessibilityLabel="Dismiss" />
        <View
          accessibilityViewIsModal
          accessibilityLabel="Log payment"
          className="gap-4 rounded-t-[28px] border-t border-ng-line bg-ng-card px-5 pt-3"
          style={{ paddingBottom: Math.max(insets.bottom, 16) + 12 }}
        >
          <View className="h-[5px] w-10 self-center rounded-full bg-ng-line-strong" />
          <View className="flex-row items-center gap-3">
            <View className="h-11 w-11 items-center justify-center rounded-[14px] bg-ng-emerald-soft">
              <Ionicons name="card-outline" size={22} color={ng.emerald} />
            </View>
            <View className="flex-1 gap-0.5">
              <Text className="font-display text-lg text-ng-ink">{fromWallet ? 'Payment spotted' : 'Log expense'}</Text>
              <Text className="font-inter text-[13px] text-ng-muted">
                {fromWallet ? 'Just now · 2 quick questions' : 'Amount and category, that is all'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              className="h-10 w-10 items-center justify-center rounded-xl bg-ng-raised"
            >
              <Ionicons name="close" size={18} color={ng.muted} />
            </Pressable>
          </View>

          <View className="gap-1.5">
            <Text nativeID="qa-amount" className="font-inter text-[13px] text-ng-muted">
              1. How much?
            </Text>
            <View
              className="h-[60px] flex-row items-center gap-2.5 rounded-2xl bg-ng-bg px-4"
              style={{ borderWidth: 1.5, borderColor: ng.emerald }}
            >
              <Text className="font-inter-semibold text-lg text-ng-muted">AED</Text>
              <TextInput
                ref={amountRef}
                accessibilityLabelledBy="qa-amount"
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={ng.faint}
                className="min-w-0 flex-1 font-display-bold text-[28px] text-ng-ink"
                selectTextOnFocus
              />
            </View>
          </View>

          <View className="gap-2">
            <Text className="font-inter text-[13px] text-ng-muted">2. What for?</Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {EXPENSE_CATEGORIES.map((c) => {
                const on = category === c.id;
                return (
                  <Pressable
                    key={c.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => setCategory(c.id)}
                    className={`h-11 items-center justify-center rounded-xl px-1 ${
                      on ? 'bg-ng-emerald' : 'border border-ng-line bg-ng-bg'
                    }`}
                    style={{ width: '23.3%' }}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      className={`font-inter-semibold text-xs ${on ? 'text-ng-bg' : 'text-ng-ink'}`}
                    >
                      {SHORT_LABEL[c.id] ?? c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <TextInput
            accessibilityLabel="Title, optional"
            value={title}
            onChangeText={setTitle}
            placeholder="What was it? (optional)"
            placeholderTextColor={ng.faint}
            className="h-11 rounded-xl border border-ng-line bg-ng-bg px-3.5 font-inter text-sm text-ng-ink"
          />

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !amountOk || saving }}
            onPress={() => void submit()}
            disabled={!amountOk || saving}
            className={`h-14 items-center justify-center rounded-2xl ${amountOk ? 'bg-ng-emerald' : 'bg-ng-line'}`}
          >
            <Text className={`font-inter-semibold text-base ${amountOk ? 'text-ng-bg' : 'text-ng-muted'}`}>
              {saving ? 'Saving…' : 'Log it'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
