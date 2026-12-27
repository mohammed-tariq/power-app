import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Platform, Pressable, RefreshControl, Text, View } from 'react-native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  differenceInCalendarDays,
  endOfDay,
  endOfMonth,
  format,
  getDaysInMonth,
  isToday,
  isYesterday,
  parseISO,
  startOfDay,
  startOfMonth,
  subDays,
  subMonths,
} from 'date-fns';
import Svg, { Path } from 'react-native-svg';
import { getExpoPaymentNotification } from 'expo-payment-notification';

import { Card, Eyebrow, Muted, ProgressBar, Screen, ScreenTitle } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { useExpenseQuickAdd } from '../../context/ExpenseQuickAddContext';
import { EXPENSE_CATEGORIES, labelForCategoryId, normalizeExpenseCategoryId, type ExpenseCategoryId } from '../../data/expenseCategories';
import { labelForSubcategory, subcategoriesFor } from '../../data/expenseSubcategories';
import {
  deleteExpense,
  getExpenseCategoryTargets,
  getExpenseTotalsByCategoryInRange,
  getExpensesInRange,
  getSubscriptions,
  upsertExpenseCategoryTarget,
} from '../../db/repos';
import type { ExpenseRow, SubscriptionRow } from '../../db/types';
import type { MainTabParamList, RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { formatMoney } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { BudgetsSheet } from './BudgetsSheet';
import { getAllContributions, getDebts, getPurchaseGoals } from '../../db/moneyRepos';
import { savingsPlan } from '../../utils/savings';
import { getAutoLogSince } from '../../services/autoLog';
import { checkSmsWithPopup } from '../../services/smsCheck';
import { CurrencySheet, NetWorthCard } from './NetWorthScreen';
import { refundInfo, splitInfo } from '../../services/splitNote';
import { showAlert } from '../../components/Dialog';
import { ProfileButton } from '../../components/ProfileButton';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Money'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const OVER = { bg: '#2A1C12', line: '#F08A5D', text: '#F8C3AB', soft: '#C9A898', track: '#3A2A20' };

function whenLabel(ms: number): string {
  const d = new Date(ms);
  if (isToday(d)) return `Today, ${format(d, 'h:mm a')}`;
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'EEE d MMM');
}

/** v2 Money: month spend, over-budget help, budgets, recent, subscriptions/zakat, bills. */
export function MoneyScreen() {
  const { displayCurrency, inrPerAed } = useMoneyDisplay();
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const navigation = useNavigation<Nav>();
  const { db, ready, revision, bump } = useDatabase();
  const { openQuickAdd } = useExpenseQuickAdd();

  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  /** Last 7 days (may cross into last month), for the bar chart. */
  const [week, setWeek] = useState<ExpenseRow[]>([]);
  const [targets, setTargets] = useState<Map<string, number>>(new Map());
  const [subs, setSubs] = useState<SubscriptionRow[]>([]);
  const [lastMonthTotal, setLastMonthTotal] = useState<number | null>(null);
  const [threeMonthAvg, setThreeMonthAvg] = useState<Map<string, number>>(new Map());
  const [walletOn, setWalletOn] = useState<boolean | null>(null);
  const [budgetsOpen, setBudgetsOpen] = useState(false);
  const [autoSince, setAutoSince] = useState<number | null>(null);
  const [savings, setSavings] = useState<{ count: number; saved: number; price: number }>({ count: 0, saved: 0, price: 0 });
  const [debts, setDebts] = useState<{ owe: number; owed: number; loans: number }>({ owe: 0, owed: 0, loans: 0 });
  const [refreshing, setRefreshing] = useState(false);

  const now = new Date();

  const load = useCallback(async () => {
    if (!db) return;
    const from = startOfMonth(new Date()).getTime();
    const to = endOfMonth(new Date()).getTime();
    // Last 3 full months: previous-month total + per-category averages for "raise budget".
    const weekFrom = startOfDay(subDays(new Date(), 6)).getTime();
    const [ex, wk, tg, sb, ...older] = await Promise.all([
      getExpensesInRange(db, from, to),
      getExpensesInRange(db, weekFrom, endOfDay(new Date()).getTime()),
      getExpenseCategoryTargets(db),
      getSubscriptions(db),
      ...[1, 2, 3].map((k) => {
        const m = subMonths(new Date(), k);
        return getExpenseTotalsByCategoryInRange(db, startOfMonth(m).getTime(), endOfMonth(m).getTime());
      }),
    ]);
    setExpenses(ex);
    setWeek(wk);
    setTargets(new Map(tg.map((t) => [t.category, t.max_amount_aed])));
    setSubs(sb);
    setLastMonthTotal(older[0]!.reduce((s, r) => s + r.total, 0));
    const avg = new Map<string, number>();
    for (const month of older) {
      for (const r of month) {
        const k = normalizeExpenseCategoryId(r.category);
        avg.set(k, (avg.get(k) ?? 0) + r.total / 3);
      }
    }
    setThreeMonthAvg(avg);
    const [goals, ds, deposits] = await Promise.all([getPurchaseGoals(db), getDebts(db), getAllContributions(db)]);
    setAutoSince(await getAutoLogSince());
    const active = goals.filter((g) => g.status === 'saving');
    // One shared pot: everything deposited, less what bought items cost.
    setSavings({ count: active.length, saved: savingsPlan(goals, deposits, 0).pot, price: active.reduce((t, g) => t + g.price, 0) });
    const left = (k: string) => ds.filter((d) => d.kind === k && d.status === 'open').reduce((t, d) => t + Math.max(0, d.principal - d.paid), 0);
    setDebts({ owe: left('i_owe'), owed: left('owed_to_me'), loans: left('loan') });
  }, [db]);

  useEffect(() => {
    if (ready && db) void load();
  }, [ready, db, revision, load]);

  useFocusEffect(
    useCallback(() => {
      const mod = getExpoPaymentNotification();
      if (!mod) return;
      void mod.isListenerEnabled().then(setWalletOn).catch(() => setWalletOn(null));
    }, []),
  );

  // Pulling down also reads new bank SMS and says what it found.
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      if (db) await checkSmsWithPopup(db, { onChange: bump, onReview: () => navigation.navigate('PaymentsImport') });
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const spentBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of expenses) {
      const k = normalizeExpenseCategoryId(e.category);
      m.set(k, (m.get(k) ?? 0) + e.amount);
    }
    return m;
  }, [expenses]);

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const budgetTotal = [...targets.values()].reduce((s, v) => s + v, 0);
  const daysInMonth = getDaysInMonth(now);
  const dayN = now.getDate();
  const daysLeft = daysInMonth - dayN;
  const projected = dayN ? (total / dayN) * daysInMonth : total;
  const pacePct = budgetTotal ? Math.round(((budgetTotal - projected) / budgetTotal) * 100) : 0;

  const [openCat, setOpenCat] = useState<string | null>(null);
  const budgets = EXPENSE_CATEGORIES.filter((c) => targets.has(c.id)).map((c) => {
    const limit = targets.get(c.id)!;
    const spent = spentBy.get(c.id) ?? 0;
    // Where it went inside the category, biggest first: "Lunch AED 300 · Dinner AED 180".
    const subs = subcategoriesFor(c.id)
      .map((x) => ({ label: x.label, amt: expenses.reduce((t, e) => t + (normalizeExpenseCategoryId(e.category) === c.id && e.subcategory === x.id ? e.amount : 0), 0) }))
      .filter((x) => x.amt > 0)
      .sort((a, b) => b.amt - a.amt);
    return { id: c.id, label: c.label, limit, spent, left: limit - spent, ratio: spent / limit, subs };
  });
  const over = [...budgets].filter((b) => b.spent > b.limit).sort((a, b) => b.spent / b.limit - a.spent / a.limit)[0];

  const saveTargets = async (next: Map<ExpenseCategoryId, number>) => {
    if (!db) return;
    for (const [cat, v] of next) await upsertExpenseCategoryTarget(db, cat, v);
    bump();
  };

  const confirmDelete = (e: ExpenseRow) => {
    showAlert('Delete expense?', `${e.title} · ${formatMoney(e.amount)}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await deleteExpense(db, e.id);
          bump();
        },
      },
    ]);
  };

  const today0 = parseISO(format(now, 'yyyy-MM-dd'));
  const billsSoon = subs
    .map((s) => ({ s, days: differenceInCalendarDays(parseISO(s.renews_on), today0) }))
    .filter((x) => x.days >= 0 && x.days <= 7 && !x.s.suppress_reminder)
    .sort((a, b) => a.days - b.days);
  const subsMonthly = subs.reduce((t, s) => t + (s.currency === 'INR' ? s.amount / inrPerAed : s.amount), 0);

  const recent = expenses.slice(0, 10);
  const noExpenses = expenses.length === 0;

  return (
    <>
      <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ng.emerald} />}>
        <View className="flex-row items-center justify-between">
          <ScreenTitle>Money</ScreenTitle>
          <View className="flex-row items-center gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Showing ${displayCurrency}. Change currency`}
            onPress={() => setCurrencyOpen(true)}
            className="h-11 flex-row items-center gap-1 rounded-[14px] border border-ng-line bg-ng-card px-3 active:opacity-80"
          >
            <Text className="font-inter-semibold text-sm text-ng-ink">{displayCurrency === 'INR' ? '₹ INR' : 'AED'}</Text>
            <Ionicons name="swap-horizontal" size={15} color={ng.muted} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Log expense"
            onPress={() => openQuickAdd()}
            className="h-11 flex-row items-center gap-1.5 rounded-[14px] bg-ng-emerald px-3.5 active:opacity-80"
          >
            <Ionicons name="add" size={20} color={ng.bg} />
            <Text className="font-inter-semibold text-sm text-ng-bg">Log</Text>
          </Pressable>
          <ProfileButton />
          </View>
        </View>

        {Platform.OS === 'android' && walletOn === false ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('WalletSetup')}
            className="flex-row items-center gap-3 rounded-[18px] border border-ng-emerald-line bg-ng-emerald-soft p-3.5 active:opacity-80"
          >
            <Ionicons name="card-outline" size={22} color={ng.emerald} />
            <View className="flex-1 gap-0.5">
              <Text className="font-inter-semibold text-sm text-ng-emerald">Log Wallet payments in 2 taps</Text>
              <Muted className="text-xs">Turn on payment detection</Muted>
            </View>
            <Ionicons name="chevron-forward" size={18} color={ng.emerald} />
          </Pressable>
        ) : null}

        {/* Month spend */}
        <Card tone="prayer" accessibilityLabel="This month">
          <Eyebrow className="text-ng-emerald">{noExpenses ? 'New month, fresh start' : `${format(now, 'MMMM')} spend`}</Eyebrow>
          <View className="flex-row items-baseline gap-2">
            <Text className="font-display-bold text-[38px] text-ng-ink">{formatMoney(total)}</Text>
            {budgetTotal ? <Muted className="text-sm">of {formatMoney(budgetTotal, false)}</Muted> : null}
          </View>
          {budgetTotal ? <ProgressBar value={total / budgetTotal} height={8} color={total > budgetTotal ? OVER.line : ng.emerald} /> : null}
          <Muted>
            {noExpenses && lastMonthTotal
              ? `${format(subMonths(now, 1), 'MMMM')} closed at ${formatMoney(lastMonthTotal)}.`
              : budgetTotal
                ? `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left · on pace to finish ${Math.abs(pacePct)}% ${pacePct >= 0 ? 'under' : 'over'} budget`
                : `${daysLeft} days left · set budgets to track your pace`}
          </Muted>
          {budgets.length ? (
            <View className="gap-2.5 border-t border-ng-line pt-3">
              {budgets.map((b) => {
                const warn = b.ratio >= 0.85;
                const isOver = b.ratio > 1;
                const open = openCat === b.id;
                return (
                  <View key={b.id} className="gap-[5px]">
                    <Pressable
                      disabled={!b.subs.length}
                      onPress={() => setOpenCat(open ? null : b.id)}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      accessibilityHint={b.subs.length ? 'Shows where it went inside this category' : undefined}
                      className="gap-[5px]"
                    >
                      <View className="flex-row items-center justify-between">
                        <View className="flex-row items-center gap-1">
                          <Text className="font-inter text-[13px] text-ng-ink">{b.label}</Text>
                          {b.subs.length ? <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={13} color={ng.muted} /> : null}
                        </View>
                        <Text className="font-inter text-[13px]" style={{ color: isOver ? OVER.line : warn ? ng.amber : ng.muted }}>
                          {formatMoney(b.spent)} / {formatMoney(b.limit, false)}
                        </Text>
                      </View>
                      <ProgressBar value={b.ratio} height={5} color={isOver ? OVER.line : warn ? ng.amber : ng.emerald} />
                    </Pressable>
                    {open ? (
                      <View className="ml-3 gap-2 border-l border-ng-line pb-1 pl-3 pt-1">
                        {b.subs.map((x) => (
                          <View key={x.label} className="gap-1">
                            <View className="flex-row justify-between">
                              <Text className="font-inter text-[12px] text-ng-ink">{x.label}</Text>
                              <Text className="font-inter text-[12px] text-ng-muted">
                                {formatMoney(x.amt)} · {Math.round((x.amt / Math.max(b.spent, 0.01)) * 100)}%
                              </Text>
                            </View>
                            <ProgressBar value={x.amt / Math.max(b.spent, 0.01)} height={4} color={ng.partial} />
                          </View>
                        ))}
                        {b.spent - b.subs.reduce((t, x) => t + x.amt, 0) > 0.5 ? (
                          <Muted className="text-[11px]">Not sorted: {formatMoney(b.spent - b.subs.reduce((t, x) => t + x.amt, 0))}</Muted>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}
          <Pressable onPress={() => setBudgetsOpen(true)} hitSlop={8} accessibilityRole="button" className="self-start">
            <Text className="font-inter-medium text-[13px] text-ng-emerald">{budgets.length ? 'Edit budgets' : 'Set budgets'}</Text>
          </Pressable>
        </Card>

        <WeekBars expenses={week} now={now} />

        {over ? (
          <OverBudget
            over={over}
            daysLeft={daysLeft}
            donor={[...budgets].filter((b) => b.id !== over.id && b.left > 0).sort((a, b) => b.left - a.left)[0]}
            avg={threeMonthAvg.get(over.id) ?? 0}
            onMove={async (fromId, amount) => {
              if (!db) return;
              await upsertExpenseCategoryTarget(db, fromId, targets.get(fromId)! - amount);
              await upsertExpenseCategoryTarget(db, over.id, over.limit + amount);
              bump();
            }}
            onRaise={async (amount) => {
              if (!db) return;
              await upsertExpenseCategoryTarget(db, over.id, amount);
              bump();
            }}
          />
        ) : null}

        {/* Recent */}
        <View accessibilityLabel="Recent" className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text accessibilityRole="header" className="font-inter-semibold text-[13px] uppercase tracking-[0.8px] text-ng-muted">
              Recent
            </Text>
            <Pressable onPress={() => navigation.navigate('MoneyMore')} hitSlop={10} accessibilityRole="link">
              <Text className="font-inter-medium text-[13px] text-ng-emerald">History</Text>
            </Pressable>
          </View>
          {noExpenses ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => openQuickAdd()}
              className="flex-row items-center justify-between rounded-2xl border border-dashed border-ng-line px-3.5 py-3 active:opacity-80"
            >
              <Muted>No expenses yet this month</Muted>
              <Text className="font-inter-medium text-[13px] text-ng-emerald">Log one</Text>
            </Pressable>
          ) : (
            <ReceiptStack
              items={recent}
              more={expenses.length - recent.length}
              onOpen={() => navigation.navigate('MoneyMore')}
              onDelete={confirmDelete}
            />
          )}
        </View>

        <NetWorthCard />

        {/* Everything else in one compact list */}
        <Card style={{ paddingVertical: 4, gap: 0 }}>
          <MoneyRow icon="bar-chart-outline" label="Months" value="How each month went" onPress={() => navigation.navigate('Months')} />
          <MoneyRow
            icon="chatbox-ellipses-outline"
            label="From bank SMS"
            value={autoSince ? 'Auto' : 'Find missed'}
            onPress={() => navigation.navigate('PaymentsImport')}
          />
          <MoneyRow
            icon="flag-outline"
            label="Saving for"
            value={savings.count ? `${formatMoney(savings.saved)} saved` : 'Plan a purchase'}
            onPress={() => navigation.navigate('SavingsGoals')}
          />
          <MoneyRow
            icon="swap-horizontal-outline"
            label="Debts & loans"
            value={debts.owe + debts.loans > 0 ? `You owe ${formatMoney(debts.owe + debts.loans)}` : debts.owed > 0 ? `Owed ${formatMoney(debts.owed)}` : 'All clear'}
            onPress={() => navigation.navigate('Debts')}
          />
          <MoneyRow
            icon="repeat-outline"
            label="Subscriptions"
            value={`${formatMoney(subsMonthly)} / mo`}
            alert={billsSoon.length ? `${billsSoon.length} due this week` : undefined}
            onPress={() => navigation.navigate('Subscriptions')}
          />
          <MoneyRow icon="moon-outline" label="Zakat calculator" value="Nisab · 2.5%" amber last onPress={() => navigation.navigate('Zakat')} />
        </Card>
      </Screen>

      <BudgetsSheet visible={budgetsOpen} targets={targets} onClose={() => setBudgetsOpen(false)} onSave={saveTargets} />
      <CurrencySheet visible={currencyOpen} onClose={() => setCurrencyOpen(false)} />
    </>
  );
}

type BudgetLine = { id: string; label: string; limit: number; spent: number; left: number };

function OverBudget({
  over,
  daysLeft,
  donor,
  avg,
  onMove,
  onRaise,
}: {
  over: BudgetLine;
  daysLeft: number;
  donor?: BudgetLine;
  avg: number;
  onMove: (fromId: string, amount: number) => void;
  onRaise: (amount: number) => void;
}) {
  const gap = over.spent - over.limit;
  const move = donor ? Math.min(Math.ceil(gap / 50) * 50, Math.floor(donor.left)) : 0;
  const raiseTo = Math.ceil(Math.max(avg, over.spent) / 50) * 50;
  return (
    <>
      <View accessibilityRole="alert" className="gap-3 rounded-3xl p-[18px]" style={{ backgroundColor: OVER.bg, borderWidth: 1.5, borderColor: OVER.line }}>
        <View className="flex-row items-center gap-2.5">
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#F4A27E" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M12 3l9.5 17h-19z" />
            <Path d="M12 10v4M12 17.5h.01" />
          </Svg>
          <Text className="font-inter-semibold text-[15px]" style={{ color: OVER.text }}>
            {over.label} budget passed
          </Text>
        </View>
        <View className="flex-row items-baseline gap-2">
          <Text className="font-display-bold text-[34px] text-ng-ink">{formatMoney(over.spent)}</Text>
          <Text className="font-inter text-sm" style={{ color: OVER.soft }}>
            of {formatMoney(over.limit, false)}
          </Text>
        </View>
        <ProgressBar value={1} height={8} color={OVER.line} />
        <Text className="font-inter text-[13px]" style={{ color: OVER.soft }}>
          {daysLeft} days left · {formatMoney(gap)} over
        </Text>
      </View>
      {(donor && move > 0) || raiseTo > over.limit ? (
        <Card style={{ gap: 10, padding: 16 }}>
          <Text className="font-inter-semibold text-sm text-ng-ink">Options</Text>
          {donor && move > 0 ? (
            <OptionButton
              title={`Move ${formatMoney(move)} from ${donor.label}`}
              detail={`${donor.label} has ${formatMoney(donor.left)} left`}
              onPress={() => onMove(donor.id, move)}
            />
          ) : null}
          {raiseTo > over.limit ? (
            <OptionButton
              title={`Raise ${over.label.toLowerCase()} budget to ${formatMoney(raiseTo)}`}
              detail={avg > 0 ? `Your last 3 months averaged ${formatMoney(Math.round(avg))}` : 'Matches what you have spent so far'}
              onPress={() => onRaise(raiseTo)}
            />
          ) : null}
        </Card>
      ) : null}
    </>
  );
}

function OptionButton({ title, detail, onPress }: { title: string; detail: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-0.5 rounded-[14px] border border-ng-line bg-ng-bg px-3.5 py-3 active:opacity-80"
    >
      <Text className="font-inter-semibold text-sm text-ng-ink">{title}</Text>
      <Muted className="text-xs">{detail}</Muted>
    </Pressable>
  );
}

/** One row of the compact list at the bottom of Money. */
function MoneyRow({
  icon,
  label,
  value,
  alert,
  amber,
  last,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  alert?: string;
  amber?: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`flex-row items-center gap-3 py-3 active:opacity-80 ${last ? '' : 'border-b border-ng-line'}`}
    >
      <View className="h-9 w-9 items-center justify-center rounded-xl bg-ng-raised">
        <Ionicons name={icon} size={17} color={amber ? ng.amber : ng.emerald} />
      </View>
      {/* The label keeps its line; a long value is the one that gets cut. */}
      <View className="flex-shrink-0">
        <Text className="font-inter-medium text-[15px] text-ng-ink" numberOfLines={1}>
          {label}
        </Text>
        {alert ? <Text className="font-inter-medium text-xs text-ng-amber">{alert}</Text> : null}
      </View>
      <Text className="flex-1 text-right font-inter text-[13px] text-ng-muted" numberOfLines={1}>
        {value}
      </Text>
      <Ionicons name="chevron-forward" size={16} color={ng.faint} />
    </Pressable>
  );
}

/** Last 7 days of spending as bars: today in emerald, the biggest day in amber. */
function WeekBars({ expenses, now }: { expenses: ExpenseRow[]; now: Date }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = subDays(startOfDay(now), 6 - i);
    const key = format(d, 'yyyy-MM-dd');
    const total = expenses
      .filter((e) => format(new Date(e.spent_at ?? e.date), 'yyyy-MM-dd') === key)
      .reduce((t, e) => t + e.amount, 0);
    return { d, total, today: i === 6 };
  });
  const max = Math.max(...days.map((x) => x.total));
  const sum = days.reduce((t, x) => t + x.total, 0);
  const big = max > 0 ? days.find((x) => x.total === max)! : null;
  const BAR_H = 56;

  return (
    <Card accessibilityLabel="Last 7 days" style={{ padding: 16, gap: 10 }}>
      <View className="flex-row items-baseline justify-between">
        <Text className="font-inter-semibold text-[15px] text-ng-ink">Last 7 days</Text>
        <Text className="font-inter text-[13px] text-ng-muted">{formatMoney(sum)}</Text>
      </View>
      <View className="flex-row items-end gap-1.5" style={{ height: BAR_H + 18 }}>
        {days.map((x) => {
          const h = max > 0 ? Math.max(3, Math.round((x.total / max) * BAR_H)) : 3;
          const color = x.total === 0 ? ng.line : big && x === big && !x.today ? ng.amber : x.today ? ng.emerald : ng.partial;
          return (
            <View key={x.d.toISOString()} className="flex-1 items-center gap-1" accessibilityLabel={`${format(x.d, 'EEEE')}: ${formatMoney(x.total)}`}>
              <View style={{ width: '100%', height: h, borderRadius: 4, backgroundColor: color }} />
              <Text className="font-inter text-[10px]" style={{ color: x.today ? ng.emerald : ng.muted }}>
                {format(x.d, 'EEEEE')}
              </Text>
            </View>
          );
        })}
      </View>
      <Muted className="text-xs">
        {big
          ? big.today
            ? `Today is your biggest day this week · ${formatMoney(big.total)}`
            : `${format(big.d, 'EEEE')} was the big one · ${formatMoney(big.total)}`
          : 'No spending in the last 7 days'}
      </Muted>
    </Card>
  );
}

const STACK_PEEK = 7;

/**
 * Latest spends as a pile of receipts: the newest on top, the next two peeking out beneath.
 * Swiping left sends the top receipt away and brings the next one forward.
 */
function ReceiptStack({
  items,
  more,
  onOpen,
  onDelete,
}: {
  items: ExpenseRow[];
  more: number;
  onOpen: () => void;
  onDelete: (e: ExpenseRow) => void;
}) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const x = useMemo(() => new Animated.Value(0), []);
  const count = items.length + (more > 0 ? 1 : 0);

  useEffect(() => {
    x.addListener(({ value }) => width && setIndex(Math.min(count - 1, Math.max(0, Math.round(value / width)))));
    return () => x.removeAllListeners();
  }, [x, width, count]);

  /** Card i sits `depth` places down the pile; cards still to come are pulled back under the top one. */
  const cardStyle = (i: number) => {
    const at = (depth: number) => (i - depth) * width;
    return {
      width,
      zIndex: count - i,
      // Opaque from second-in-pile onwards so nothing shows through a card mid-swipe.
      opacity: x.interpolate({ inputRange: [at(3), at(2), at(1)], outputRange: [0, 0.6, 1], extrapolate: 'clamp' }),
      transform: [
        { translateX: x.interpolate({ inputRange: [at(3), at(0), at(-1)], outputRange: [-3 * width, 0, 0], extrapolate: 'clamp' }) },
        { translateY: x.interpolate({ inputRange: [at(2), at(0)], outputRange: [STACK_PEEK * 2, 0], extrapolate: 'clamp' }) },
        { scale: x.interpolate({ inputRange: [at(2), at(0), at(-1)], outputRange: [0.9, 1, 0.94], extrapolate: 'clamp' }) },
        { rotate: x.interpolate({ inputRange: [at(0), at(-1)], outputRange: ['0deg', '-6deg'], extrapolate: 'clamp' }) },
      ],
    };
  };

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width ? (
        <>
          <Animated.ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
            contentContainerStyle={{ paddingBottom: STACK_PEEK * 2 }}
          >
            {items.map((e, i) => {
              const cat = labelForCategoryId(e.category);
              return (
                <Animated.View key={e.id} style={cardStyle(i)}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${e.title}, ${formatMoney(e.amount)}, ${whenLabel(e.spent_at ?? e.date)}`}
                    accessibilityHint="Opens History. Long press to delete"
                    onPress={onOpen}
                    onLongPress={() => onDelete(e)}
                    className="flex-row items-center gap-3 rounded-2xl border border-ng-line bg-ng-card px-3.5 py-3"
                  >
                    <View className="h-9 w-9 items-center justify-center rounded-xl bg-ng-raised">
                      <Text className="font-display-bold text-sm text-ng-emerald">{cat[0]}</Text>
                    </View>
                    <View className="flex-1 gap-0.5">
                      <Text numberOfLines={1} className="font-inter-medium text-[15px] text-ng-ink">
                        {e.title}
                      </Text>
                      <Muted className="text-xs">
                        {cat}
                        {e.subcategory ? ` · ${labelForSubcategory(e.subcategory)}` : ''} · {whenLabel(e.spent_at ?? e.date)}
                        {splitInfo(e)?.split ? <Text style={{ color: ng.amber }}> · Split</Text> : null}
                        {refundInfo(e.notes) ? <Text style={{ color: ng.emerald }}> · Refunded</Text> : null}
                      </Muted>
                    </View>
                    <Text className="font-inter-semibold text-[15px] text-ng-ink">{e.amount ? '-' : ''}{formatMoney(e.amount)}</Text>
                  </Pressable>
                </Animated.View>
              );
            })}
            {more > 0 ? (
              <Animated.View style={cardStyle(items.length)}>
                <Pressable
                  accessibilityRole="button"
                  onPress={onOpen}
                  className="flex-row items-center justify-center gap-2 rounded-2xl border border-ng-line bg-ng-card px-3.5"
                  style={{ height: 62 }}
                >
                  <Text className="font-inter-medium text-[15px] text-ng-emerald">{more} more in History</Text>
                  <Ionicons name="chevron-forward" size={16} color={ng.emerald} />
                </Pressable>
              </Animated.View>
            ) : null}
          </Animated.ScrollView>
          {count > 1 ? (
            <View className="mt-1 flex-row items-center justify-center gap-1">
              {Array.from({ length: count }, (_, i) => (
                <View
                  key={i}
                  style={{ width: i === index ? 14 : 4, height: 4, borderRadius: 2, backgroundColor: i === index ? ng.emerald : ng.line }}
                />
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
