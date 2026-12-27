import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';

import { getExpoPaymentNotification } from 'expo-payment-notification';

import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { useDatabase } from '../../context/DatabaseContext';
import { useExpenseQuickAdd } from '../../context/ExpenseQuickAddContext';
import { useTheme } from '../../context/ThemeContext';
import {
  deleteExpense,
  getExpenseCategoryTargets,
  getExpenseTotalsByCategoryInRange,
  getExpensesInRange,
  upsertExpenseCategoryTarget,
} from '../../db/repos';
import type { ExpenseCategoryTargetRow, ExpenseRow } from '../../db/types';
import {
  EXPENSE_CATEGORIES,
  labelForCategoryId,
  normalizeExpenseCategoryId,
  type ExpenseCategoryId,
} from '../../data/expenseCategories';
import { labelForSubcategory, subcategoriesFor } from '../../data/expenseSubcategories';
import { getMonthToDateRange, getPeriodRange, type SpendPeriod } from '../../utils/spendPeriod';

const PERIOD_LABEL: Record<SpendPeriod, string> = {
  today: 'Today',
  week: 'This week',
  month: 'This month',
};

/** Short labels so the 3-column segment fits on one line (avoid “This” only / clipped “week”). */
const SEGMENT_LABEL: Record<SpendPeriod, string> = {
  today: 'Today',
  week: 'Week',
  month: 'Month',
};

function mergeMtdMap(
  rows: { category: string | null; total: number }[],
): Map<string, number> {
  const m = new Map<string, number>();
  for (const row of rows) {
    const k = normalizeExpenseCategoryId(row.category);
    m.set(k, (m.get(k) ?? 0) + row.total);
  }
  return m;
}

export function ExpensesScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { isDark } = useTheme();
  const { db, ready, revision, bump } = useDatabase();
  const { openQuickAdd } = useExpenseQuickAdd();
  const { displayCurrency, setDisplayCurrency, inrPerAed, setInrPerAed, formatAmountAed, loaded: fxLoaded } =
    useMoneyDisplay();

  const [period, setPeriod] = useState<SpendPeriod>('month');
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [mtdByCategory, setMtdByCategory] = useState<Map<string, number>>(new Map());
  const [targets, setTargets] = useState<ExpenseCategoryTargetRow[]>([]);
  const [listenerOn, setListenerOn] = useState<boolean | null>(null);
  const [showBreakdown, setShowBreakdown] = useState(true);
  const [fxModalOpen, setFxModalOpen] = useState(false);
  const [fxDraft, setFxDraft] = useState('');
  const [targetModal, setTargetModal] = useState<{ category: ExpenseCategoryId; draft: string } | null>(null);

  const refresh = useCallback(async () => {
    if (!db) return;
    const range = getPeriodRange(period);
    const mtdRange = getMonthToDateRange();
    const [ex, mtdRows, tgt] = await Promise.all([
      getExpensesInRange(db, range.fromMs, range.toMs),
      getExpenseTotalsByCategoryInRange(db, mtdRange.fromMs, mtdRange.toMs),
      getExpenseCategoryTargets(db),
    ]);
    setExpenses(ex);
    setMtdByCategory(mergeMtdMap(mtdRows));
    setTargets(tgt);
  }, [db, period]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const mod = getExpoPaymentNotification();
    if (!mod) {
      setListenerOn(null);
      return;
    }
    void mod.isListenerEnabled().then(setListenerOn).catch(() => setListenerOn(false));
  }, [ready]);

  const totalSpend = useMemo(() => expenses.reduce((s, e) => s + e.amount, 0), [expenses]);

  const periodByCategory = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of expenses) {
      const k = normalizeExpenseCategoryId(e.category);
      m.set(k, (m.get(k) ?? 0) + e.amount);
    }
    return m;
  }, [expenses]);

  /** Spend per "category|subcategory" in the period. */
  const periodBySub = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of expenses) {
      if (!e.subcategory) continue;
      const k = `${normalizeExpenseCategoryId(e.category)}|${e.subcategory}`;
      m.set(k, (m.get(k) ?? 0) + e.amount);
    }
    return m;
  }, [expenses]);

  const targetMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of targets) m.set(t.category, t.max_amount_aed);
    return m;
  }, [targets]);

  /** Largest category amount in the selected period — used to scale comparison bars. */
  const maxCategorySpendPeriod = useMemo(() => {
    let m = 0;
    for (const c of EXPENSE_CATEGORIES) {
      m = Math.max(m, periodByCategory.get(c.id) ?? 0);
    }
    return m;
  }, [periodByCategory]);

  const categoriesSortedBySpend = useMemo(() => {
    return [...EXPENSE_CATEGORIES].sort((a, b) => {
      const va = periodByCategory.get(a.id) ?? 0;
      const vb = periodByCategory.get(b.id) ?? 0;
      if (vb !== va) return vb - va;
      return a.label.localeCompare(b.label);
    });
  }, [periodByCategory]);

  const openNotifSettings = () => {
    getExpoPaymentNotification()?.openNotificationListenerSettings();
    setTimeout(() => {
      const mod = getExpoPaymentNotification();
      void mod?.isListenerEnabled().then(setListenerOn);
    }, 1500);
  };

  const canBack = navigation.canGoBack();
  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const main = isDark ? 'text-dink' : 'text-ink';

  const openFxModal = () => {
    setFxDraft(String(inrPerAed));
    setFxModalOpen(true);
  };

  const saveFx = async () => {
    const n = parseFloat(fxDraft.replace(/,/g, '.'));
    if (!Number.isNaN(n) && n > 0) await setInrPerAed(n);
    setFxModalOpen(false);
  };

  const openTargetModal = (category: ExpenseCategoryId) => {
    const cur = targetMap.get(category);
    setTargetModal({ category, draft: cur != null && cur > 0 ? String(cur) : '' });
  };

  const saveTarget = async () => {
    if (!db || !targetModal) return;
    const cleaned = targetModal.draft.trim();
    if (cleaned === '') {
      await upsertExpenseCategoryTarget(db, targetModal.category, 0);
      bump();
      setTargetModal(null);
      return;
    }
    const n = parseFloat(cleaned.replace(/,/g, '.'));
    if (Number.isNaN(n) || n < 0) return;
    await upsertExpenseCategoryTarget(db, targetModal.category, n);
    bump();
    setTargetModal(null);
  };

  const clearTarget = async () => {
    if (!db || !targetModal) return;
    await upsertExpenseCategoryTarget(db, targetModal.category, 0);
    bump();
    setTargetModal(null);
  };

  const header = (
    <>
      <View className="flex-row items-center justify-between px-5 pb-2">
        {canBack ? (
          <Pressable onPress={() => navigation.goBack()} className="p-2" hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={isDark ? '#ECF2EE' : '#ECF2EE'} />
          </Pressable>
        ) : (
          <View className="w-10" />
        )}
        <View className="min-w-0 flex-1 px-2">
          <Text className="text-2xl font-semibold text-ink dark:text-dink">Money</Text>
          <Text className={`text-sm ${muted}`}>
            Amounts stored in AED · display in AED or INR · optional auto-log (Android)
          </Text>
        </View>
        <View className="w-10" />
      </View>

      {Platform.OS === 'android' && listenerOn === false ? (
        <Pressable
          onPress={openNotifSettings}
          className="mx-5 mb-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 active:opacity-90 dark:bg-amber-500/15"
        >
          <Text className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            Enable notification access
          </Text>
          <Text className="mt-1 text-xs text-amber-900/80 dark:text-amber-200/80">
            Lets the app suggest an expense sheet when Wallet / Pay apps post a payment notification.
            Tap to open system settings and allow Sabr.
          </Text>
        </Pressable>
      ) : null}

      {Platform.OS === 'android' && listenerOn === true ? (
        <View className="mx-5 mb-3 rounded-2xl border border-accent/30 bg-accent/8 px-4 py-2.5 dark:bg-accent/15">
          <Text className="text-xs font-medium text-accent-dark dark:text-accent">
            Auto-log active — payment notifications can open the quick add sheet.
          </Text>
        </View>
      ) : null}

      <View className="mx-5 mb-3 flex-row rounded-2xl border border-ink-faint/15 p-1 dark:border-dink-muted/25">
        {(['today', 'week', 'month'] as const).map((p) => {
          const on = period === p;
          return (
            <Pressable
              key={p}
              onPress={() => setPeriod(p)}
              style={{ flex: 1, minWidth: 0 }}
              className={`items-center justify-center rounded-xl px-1 py-2.5 ${on ? 'bg-accent' : ''}`}
            >
              <Text
                className={`text-center text-sm font-semibold ${on ? 'text-white' : main}`}
                numberOfLines={1}
              >
                {SEGMENT_LABEL[p]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View className="mx-5 mb-3 rounded-2xl border border-accent-soft bg-white p-4 dark:border-accent/30 dark:bg-dsurface-card">
        <Text className={`text-xs uppercase ${muted}`}>Total spend · {PERIOD_LABEL[period]}</Text>
        <Text className="mt-1 text-2xl font-bold tabular-nums text-accent-dark dark:text-accent">
          {fxLoaded ? formatAmountAed(totalSpend) : '…'}
        </Text>
        <View className="mt-3 flex-row flex-wrap items-center gap-2">
          <View className="flex-row rounded-xl border border-ink-faint/20 p-0.5 dark:border-dink-muted/30">
            <Pressable
              onPress={() => void setDisplayCurrency('AED')}
              className={`rounded-lg px-3 py-1.5 ${displayCurrency === 'AED' ? 'bg-accent' : ''}`}
            >
              <Text className={`text-xs font-semibold ${displayCurrency === 'AED' ? 'text-white' : muted}`}>
                AED
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void setDisplayCurrency('INR')}
              className={`rounded-lg px-3 py-1.5 ${displayCurrency === 'INR' ? 'bg-accent' : ''}`}
            >
              <Text className={`text-xs font-semibold ${displayCurrency === 'INR' ? 'text-white' : muted}`}>
                INR
              </Text>
            </Pressable>
          </View>
          <Pressable onPress={openFxModal} className="rounded-xl border border-ink-faint/20 px-3 py-1.5 dark:border-dink-muted/30">
            <Text className={`text-xs font-medium ${muted}`}>
              1 AED = {inrPerAed.toFixed(2)} INR · edit
            </Text>
          </Pressable>
        </View>
      </View>

      <View className="mx-5 mb-4 overflow-hidden rounded-3xl border border-ink-faint/12 bg-white dark:border-dink-muted/22 dark:bg-dsurface-card">
        <Pressable
          onPress={() => setShowBreakdown((v) => !v)}
          className="flex-row items-center justify-between px-4 py-4 active:opacity-90"
        >
          <View className="min-w-0 flex-1 flex-row items-center gap-3">
            <View className="rounded-2xl bg-accent/12 p-2.5 dark:bg-accent/18">
              <Ionicons name="pie-chart-outline" size={22} color={isDark ? '#3DD68C' : '#3DD68C'} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className={`text-base font-semibold ${main}`}>Category spend</Text>
              <Text className={`mt-0.5 text-xs ${muted}`}>
                {PERIOD_LABEL[period]} · sorted by amount · bar vs top category
              </Text>
            </View>
          </View>
          <Ionicons name={showBreakdown ? 'chevron-up' : 'chevron-down'} size={22} color={isDark ? '#9AA8A1' : '#6F7D76'} />
        </Pressable>

        {showBreakdown ? (
          <View className="border-t border-ink-faint/10 px-4 pb-4 pt-1 dark:border-dink-muted/15">
            {categoriesSortedBySpend.map((c) => {
              const amt = periodByCategory.get(c.id) ?? 0;
              const shareOfTop =
                maxCategorySpendPeriod > 0 ? Math.min(100, (amt / maxCategorySpendPeriod) * 100) : 0;
              const pctOfTotal =
                totalSpend > 0 && amt > 0 ? Math.round((amt / totalSpend) * 1000) / 10 : 0;
              const trackBg = isDark ? 'bg-white/10' : 'bg-ink-faint/25';
              const subs = subcategoriesFor(c.id)
                .map((x) => ({ ...x, amt: periodBySub.get(`${c.id}|${x.id}`) ?? 0 }))
                .filter((x) => x.amt > 0)
                .sort((a, b) => b.amt - a.amt);
              return (
                <View key={c.id} className="mb-4 border-b border-ink-faint/8 pb-4 last:mb-0 last:border-b-0 last:pb-0 dark:border-white/8">
                  <View className="flex-row items-start justify-between gap-3">
                    <View className="min-w-0 flex-1 flex-row items-center gap-3">
                      <View className="h-11 w-11 items-center justify-center rounded-2xl bg-accent/10 dark:bg-accent/16">
                        <Ionicons name={c.icon} size={22} color={isDark ? '#3DD68C' : '#3DD68C'} />
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className={`text-[15px] font-semibold ${main}`} numberOfLines={1}>
                          {c.label}
                        </Text>
                        {totalSpend > 0 && amt > 0 ? (
                          <Text className={`mt-0.5 text-xs ${muted}`}>{pctOfTotal}% of period total</Text>
                        ) : (
                          <Text className={`mt-0.5 text-xs ${muted}`}>
                            {amt <= 0 ? 'No spend' : '—'}
                          </Text>
                        )}
                      </View>
                    </View>
                    <Text className={`text-base font-bold tabular-nums ${main}`}>{formatAmountAed(amt)}</Text>
                  </View>
                  <View className={`mt-3 h-2 overflow-hidden rounded-full ${trackBg}`}>
                    <View
                      style={{
                        width: `${shareOfTop}%`,
                        height: '100%',
                        borderRadius: 999,
                        backgroundColor: isDark ? '#3DD68C' : '#3DD68C',
                        opacity: amt <= 0 ? 0.35 : 1,
                      }}
                    />
                  </View>
                  {subs.length ? (
                    <View className="mt-2.5 gap-1 pl-14">
                      {subs.map((x) => (
                        <View key={x.id} className="flex-row items-center justify-between">
                          <Text className={`text-xs ${muted}`}>{x.label}</Text>
                          <Text className={`text-xs font-semibold tabular-nums ${main}`}>{formatAmountAed(x.amt)}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      <View className="mx-5 mb-3">
        <View className="flex-row items-center gap-2">
          <View className="rounded-xl bg-accent/12 p-2 dark:bg-accent/18">
            <Ionicons name="flag-outline" size={20} color={isDark ? '#3DD68C' : '#3DD68C'} />
          </View>
          <View className="min-w-0 flex-1">
            <Text className={`text-base font-semibold ${main}`}>Monthly budgets</Text>
            <Text className={`mt-0.5 text-xs leading-relaxed ${muted}`}>
              Month-to-date vs your cap · tap a row to edit target (stored in AED)
            </Text>
          </View>
        </View>
      </View>

      <View className="mx-5 mb-4 gap-3">
        {EXPENSE_CATEGORIES.map((c) => {
          const spent = mtdByCategory.get(c.id) ?? 0;
          const cap = targetMap.get(c.id);
          const hasCap = cap != null && cap > 0;
          const over = hasCap && spent > cap;
          const left = hasCap ? cap - spent : null;
          const ratio = hasCap && cap! > 0 ? spent / cap! : 0;
          const barPct = hasCap ? Math.min(100, ratio * 100) : 0;
          const stripColor = !hasCap
            ? isDark
              ? '#3D3C39'
              : '#E8E6E1'
            : over
              ? '#C1121F'
              : ratio >= 0.85
                ? '#D97706'
                : isDark
                  ? '#3DD68C'
                  : '#3DD68C';
          let barFill = '#3DD68C';
          if (hasCap) {
            if (over) barFill = '#C1121F';
            else if (ratio >= 0.85) barFill = '#D97706';
            else barFill = isDark ? '#3DD68C' : '#3DD68C';
          }
          const trackBg = isDark ? 'bg-white/10' : 'bg-ink-faint/25';
          return (
            <Pressable
              key={c.id}
              onPress={() => openTargetModal(c.id)}
              className="flex-row overflow-hidden rounded-2xl border border-ink-faint/10 bg-white active:opacity-95 dark:border-dink-muted/18 dark:bg-dsurface-card"
            >
              <View style={{ width: 4, backgroundColor: stripColor }} />
              <View className="min-w-0 flex-1 px-3.5 py-3.5">
                <View className="flex-row items-start justify-between gap-2">
                  <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                    <View className="h-10 w-10 items-center justify-center rounded-xl bg-accent/10 dark:bg-accent/16">
                      <Ionicons name={c.icon} size={20} color={isDark ? '#3DD68C' : '#3DD68C'} />
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className={`text-[15px] font-semibold ${main}`} numberOfLines={1}>
                        {c.label}
                      </Text>
                      {hasCap ? (
                        <Text className={`mt-1 text-xs tabular-nums ${muted}`}>
                          {formatAmountAed(spent)} of {formatAmountAed(cap!)}
                        </Text>
                      ) : (
                        <Text className={`mt-1 text-xs ${muted}`}>No monthly cap · tap to add</Text>
                      )}
                    </View>
                  </View>
                  <View className="items-end gap-1">
                    {over ? (
                      <View className="flex-row items-center gap-1 rounded-full bg-red-500/12 px-2.5 py-1">
                        <Ionicons name="warning" size={14} color="#C1121F" />
                        <Text className="text-[11px] font-bold uppercase tracking-wide text-red-600">Over</Text>
                      </View>
                    ) : hasCap ? (
                      <View
                        className={`rounded-full px-2.5 py-1 ${
                          ratio >= 0.85 ? 'bg-amber-500/15' : 'bg-accent/12 dark:bg-accent/18'
                        }`}
                      >
                        <Text
                          className={`text-[11px] font-bold uppercase tracking-wide ${
                            ratio >= 0.85 ? 'text-amber-700 dark:text-amber-400' : 'text-accent-dark dark:text-accent'
                          }`}
                        >
                          {ratio >= 0.85 ? 'Tight' : 'On track'}
                        </Text>
                      </View>
                    ) : (
                      <View className="rounded-full bg-ink-faint/15 px-2.5 py-1 dark:bg-white/10">
                        <Text className={`text-[11px] font-semibold uppercase tracking-wide ${muted}`}>Open</Text>
                      </View>
                    )}
                    <Ionicons name="chevron-forward" size={16} color={isDark ? '#6F7D76' : '#9AA8A1'} />
                  </View>
                </View>

                {hasCap ? (
                  <>
                    <View className={`mt-3 h-2 overflow-hidden rounded-full ${trackBg}`}>
                      <View
                        style={{
                          width: `${barPct}%`,
                          height: '100%',
                          borderRadius: 999,
                          backgroundColor: barFill,
                        }}
                      />
                    </View>
                    <View className="mt-2 flex-row flex-wrap items-center gap-x-2 gap-y-1">
                      {over ? (
                        <Text className="text-sm font-semibold text-red-600">
                          {formatAmountAed(spent - cap!)} over budget
                        </Text>
                      ) : (
                        <Text className={`text-sm font-semibold tabular-nums ${main}`}>
                          {formatAmountAed(left!)} left
                        </Text>
                      )}
                      <Text className={`text-xs ${muted}`}>
                        {Math.round(Math.min(999, ratio * 100))}% of cap
                      </Text>
                    </View>
                  </>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      <Text className={`mb-2 px-5 text-xs font-semibold uppercase ${muted}`}>All entries · {PERIOD_LABEL[period]}</Text>
    </>
  );

  return (
    <View className="flex-1 bg-surface dark:bg-dsurface" style={{ paddingTop: insets.top + 8 }}>
      <FlatList keyboardShouldPersistTaps="handled"
        data={expenses}
        keyExtractor={(e) => e.id}
        ListHeaderComponent={header}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 12, gap: 10 }}
        ListEmptyComponent={
          <Text className={`mt-2 px-5 text-center ${muted}`}>
            No expenses in this period — tap below to add (stored in AED).
          </Text>
        }
        renderItem={({ item }) => {
          const cat = labelForCategoryId(item.category);
          const icon =
            EXPENSE_CATEGORIES.find((x) => x.id === item.category)?.icon ?? 'pricetag-outline';
          const when = item.spent_at ?? item.date;
          return (
            <View className="mx-5 overflow-hidden rounded-2xl border border-ink-faint/14 bg-white dark:border-dink-muted/22 dark:bg-dsurface-card">
              <View className="flex-row">
                <View
                  className="w-[3px] self-stretch"
                  style={{ backgroundColor: isDark ? '#3DD68C' : '#3DD68C' }}
                />
                <View className="min-w-0 flex-1 flex-row items-center justify-between px-4 py-3">
                  <View className="min-w-0 flex-1 pr-2">
                    <View className="flex-row items-center gap-2">
                      <Ionicons name={icon} size={18} color={isDark ? '#3DD68C' : '#3DD68C'} />
                      <Text className={`text-base font-semibold ${main}`} numberOfLines={2}>
                        {item.title}
                      </Text>
                    </View>
                    <Text className={`mt-1 text-xs ${muted}`}>
                      {format(when, 'MMM d, yyyy · h:mm a')}
                      {` · ${cat}`}
                      {item.subcategory ? ` · ${labelForSubcategory(item.subcategory)}` : ''}
                      {item.is_planned ? ' · planned' : ''}
                    </Text>
                    {item.notes ? (
                      <Text className={`mt-1 text-sm ${muted}`} numberOfLines={2}>
                        {item.notes}
                      </Text>
                    ) : null}
                  </View>
                  <View className="items-end gap-2">
                    <Text className={`text-base font-bold tabular-nums ${main}`}>
                      {formatAmountAed(item.amount)}
                    </Text>
                    <Pressable
                      onPress={async () => {
                        if (!db) return;
                        await deleteExpense(db, item.id);
                        bump();
                      }}
                      hitSlop={8}
                    >
                      <Ionicons name="trash-outline" size={20} color="#C1121F" />
                    </Pressable>
                  </View>
                </View>
              </View>
            </View>
          );
        }}
      />

      <Modal visible={fxModalOpen} transparent animationType="fade" onRequestClose={() => setFxModalOpen(false)}>
        <Pressable className="flex-1 justify-center bg-black/50 px-6" onPress={() => setFxModalOpen(false)}>
          <Pressable
            className="rounded-2xl bg-white p-5 dark:bg-dsurface-card"
            onPress={(e) => e.stopPropagation()}
          >
            <Text className={`text-base font-semibold ${main}`}>INR per 1 AED</Text>
            <Text className={`mt-1 text-sm ${muted}`}>Used when showing amounts in INR.</Text>
            <TextInput
              value={fxDraft}
              onChangeText={setFxDraft}
              keyboardType="decimal-pad"
              placeholder="22.5"
              className={`mt-4 rounded-xl border border-ink-faint/25 px-4 py-3 text-lg ${main} dark:border-dink-muted/35`}
            />
            <View className="mt-4 flex-row gap-2">
              <Pressable
                onPress={() => setFxModalOpen(false)}
                className="flex-1 items-center rounded-xl border border-ink-faint/25 py-3 dark:border-dink-muted/40"
              >
                <Text className={muted}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void saveFx()} className="flex-1 items-center rounded-xl bg-accent py-3">
                <Text className="font-semibold text-white">Save</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={targetModal != null} transparent animationType="fade" onRequestClose={() => setTargetModal(null)}>
        <Pressable className="flex-1 justify-center bg-black/50 px-6" onPress={() => setTargetModal(null)}>
          <Pressable
            className="rounded-2xl bg-white p-5 dark:bg-dsurface-card"
            onPress={(e) => e.stopPropagation()}
          >
            <Text className={`text-base font-semibold ${main}`}>
              Monthly target (AED)
              {targetModal ? ` · ${labelForCategoryId(targetModal.category)}` : ''}
            </Text>
            <Text className={`mt-1 text-sm ${muted}`}>Max spend this calendar month. Clear to remove.</Text>
            <TextInput
              value={targetModal?.draft ?? ''}
              onChangeText={(t) => setTargetModal((prev) => (prev ? { ...prev, draft: t } : prev))}
              keyboardType="decimal-pad"
              placeholder="e.g. 1500"
              className={`mt-4 rounded-xl border border-ink-faint/25 px-4 py-3 text-lg ${main} dark:border-dink-muted/35`}
            />
            <View className="mt-4 flex-row gap-2">
              <Pressable
                onPress={() => void clearTarget()}
                className="flex-1 items-center rounded-xl border border-red-200 py-3 dark:border-red-900/50"
              >
                <Text className="font-semibold text-red-600">Clear</Text>
              </Pressable>
              <Pressable onPress={() => void saveTarget()} className="flex-1 items-center rounded-xl bg-accent py-3">
                <Text className="font-semibold text-white">Save</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <View
        className="border-t border-ink-faint/15 bg-surface pt-3 dark:border-dink-muted/20 dark:bg-dsurface"
        style={{
          paddingBottom: Math.max(insets.bottom, 16),
          paddingHorizontal: 20,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.06,
          shadowRadius: 8,
          elevation: 8,
        }}
      >
        <Pressable
          onPress={() => openQuickAdd()}
          className="flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 active:opacity-90"
        >
          <Ionicons name="add-circle-outline" size={22} color="#0D1311" />
          <Text className="text-base font-semibold text-white">Add expense</Text>
        </Pressable>
      </View>
    </View>
  );
}
