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

import { useTheme } from '../context/ThemeContext';
import {
  DEFAULT_EXPENSE_CATEGORY,
  EXPENSE_CATEGORIES,
  type ExpenseCategoryId,
} from '../data/expenseCategories';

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
};

export function ExpenseQuickAddSheet({
  visible,
  onClose,
  onSave,
  initialAmount = '',
  initialTitle = '',
  initialNotes = '',
}: Props) {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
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

  const main = isDark ? 'text-dink' : 'text-ink';
  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const card = isDark ? 'bg-dsurface-card' : 'bg-white';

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

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1 justify-end"
      >
        <Pressable className="flex-1 bg-black/50" onPress={onClose} accessibilityLabel="Dismiss" />
        <View
          className={`rounded-t-3xl border-t border-ink-faint/15 ${card}`}
          style={{ paddingBottom: Math.max(insets.bottom, 16) }}
        >
          <View className="mx-auto mt-2 h-1 w-10 rounded-full bg-ink-faint/30 dark:bg-dink-muted/40" />
          <View className="px-5 pt-4">
            <Text className={`text-center text-xs font-semibold uppercase tracking-wider text-accent dark:text-accent-soft`}>
              Log expense
            </Text>
            <Text className={`mt-1 text-center text-sm ${muted}`}>
              AED · auto-dismisses in 60s if you leave it
            </Text>

            <Text className={`mb-1 mt-5 text-xs font-semibold uppercase ${muted}`}>Amount</Text>
            <View
              className={`flex-row items-center rounded-2xl border border-ink-faint/25 px-4 py-3 dark:border-dink-muted/35 ${
                isDark ? 'bg-dsurface' : 'bg-surface-muted'
              }`}
            >
              <Text className="text-lg font-bold text-accent dark:text-accent-soft">AED</Text>
              <TextInput
                ref={amountRef}
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor="#A39E97"
                className={`ml-3 flex-1 text-2xl font-semibold tabular-nums ${main}`}
                selectTextOnFocus
              />
            </View>

            <Text className={`mb-2 mt-4 text-xs font-semibold uppercase ${muted}`}>Category</Text>
            <View className="flex-row flex-wrap gap-2">
              {EXPENSE_CATEGORIES.map((c) => {
                const on = category === c.id;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setCategory(c.id)}
                    className={`flex-row items-center gap-1.5 rounded-2xl border px-3 py-2.5 ${
                      on
                        ? 'border-accent bg-accent'
                        : isDark
                          ? 'border-dink-muted/30 bg-dsurface-muted'
                          : 'border-ink-faint/20 bg-surface-muted'
                    }`}
                  >
                    <Ionicons name={c.icon} size={18} color={on ? '#fff' : isDark ? '#A39E97' : '#6B6560'} />
                    <Text
                      className={`text-sm font-semibold ${on ? 'text-white' : main}`}
                      numberOfLines={1}
                    >
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Title (optional)</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Carrefour, Uber"
              placeholderTextColor="#A39E97"
              className={`rounded-2xl border border-ink-faint/25 px-4 py-3 text-base ${main} ${
                isDark ? 'border-dink-muted/35 bg-dsurface' : 'bg-white'
              }`}
            />

            <Text className={`mb-1 mt-3 text-xs font-semibold uppercase ${muted}`}>Note (optional)</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Anything else?"
              placeholderTextColor="#A39E97"
              multiline
              className={`min-h-[72px] rounded-2xl border border-ink-faint/25 px-4 py-3 text-base ${main} ${
                isDark ? 'border-dink-muted/35 bg-dsurface' : 'bg-white'
              }`}
            />

            <View className="mt-6 flex-row gap-3">
              <Pressable
                onPress={onClose}
                className="flex-1 items-center rounded-2xl border border-ink-faint/25 py-4 dark:border-dink-muted/40"
              >
                <Text className={`font-semibold ${muted}`}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void submit()}
                disabled={saving}
                className="flex-1 items-center rounded-2xl bg-accent py-4 active:opacity-90"
              >
                <Text className="font-semibold text-white">{saving ? 'Saving…' : 'Save'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
