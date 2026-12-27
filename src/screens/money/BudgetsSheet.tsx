import React, { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '../../components/ui';
import { EXPENSE_CATEGORIES, type ExpenseCategoryId } from '../../data/expenseCategories';
import { ng } from '../../theme/nightGarden';
import { parseAmount } from '../../utils/money';

/** Monthly budget per category. Empty or 0 removes the budget. */
export function BudgetsSheet({
  visible,
  targets,
  onClose,
  onSave,
}: {
  visible: boolean;
  targets: Map<string, number>;
  onClose: () => void;
  onSave: (next: Map<ExpenseCategoryId, number>) => void | Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<Record<string, string>>({});
  /** Keyboard "Next" walks the categories so nobody has to tap rows that move with the keyboard. */
  const inputs = useRef<(TextInput | null)[]>([]);

  useEffect(() => {
    if (!visible) return;
    const d: Record<string, string> = {};
    for (const c of EXPENSE_CATEGORIES) {
      const v = targets.get(c.id);
      d[c.id] = v ? String(v) : '';
    }
    setDraft(d);
  }, [visible, targets]);

  const save = async () => {
    const next = new Map<ExpenseCategoryId, number>();
    for (const c of EXPENSE_CATEGORIES) next.set(c.id, parseAmount(draft[c.id] ?? ''));
    await onSave(next);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end">
        <Pressable className="flex-1 bg-black/60" onPress={onClose} accessibilityLabel="Dismiss" />
        <View
          className="max-h-[88%] gap-3 rounded-t-[28px] border-t border-ng-line bg-ng-card px-5 pt-4"
          style={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }}
        >
          <View className="flex-row items-center justify-between">
            <Text accessibilityRole="header" className="font-display text-xl text-ng-ink">
              Monthly budgets
            </Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={24} color={ng.muted} />
            </Pressable>
          </View>
          <Text className="font-inter text-[13px] text-ng-muted">Leave empty for no budget. They carry over every month.</Text>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="pb-2">
            {EXPENSE_CATEGORIES.map((c, i) => (
              <View
                key={c.id}
                className="flex-row items-center justify-between py-2.5"
                style={i < EXPENSE_CATEGORIES.length - 1 ? { borderBottomWidth: 1, borderBottomColor: ng.navLine } : undefined}
              >
                <Text className="font-inter text-sm text-ng-ink">{c.label}</Text>
                <TextInput
                  ref={(el) => {
                    inputs.current[i] = el;
                  }}
                  accessibilityLabel={`${c.label} budget`}
                  value={draft[c.id] ?? ''}
                  onChangeText={(t) => setDraft((d) => ({ ...d, [c.id]: t }))}
                  returnKeyType={i < EXPENSE_CATEGORIES.length - 1 ? 'next' : 'done'}
                  submitBehavior={i < EXPENSE_CATEGORIES.length - 1 ? 'submit' : 'blurAndSubmit'}
                  onSubmitEditing={() => inputs.current[i + 1]?.focus()}
                  keyboardType="numeric"
                  placeholder="AED 0"
                  placeholderTextColor={ng.faint}
                  className="h-10 w-[120px] rounded-[10px] border border-ng-line bg-ng-bg px-2.5 text-right font-inter text-sm text-ng-ink"
                />
              </View>
            ))}
          </ScrollView>
          <Button label="Save budgets" onPress={() => void save()} className="h-12" />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
