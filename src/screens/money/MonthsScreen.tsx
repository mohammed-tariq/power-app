import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { endOfMonth, format, getDaysInMonth, isSameMonth, startOfMonth, subMonths } from 'date-fns';

import { aiErrorMessage, callAi } from '../../ai/client';
import { getAiPrefs } from '../../ai/settings';
import { textOf } from '../../ai/types';
import { showToast } from '../../components/Dialog';
import { Button, Card, Muted, ProgressBar, Screen } from '../../components/ui';
import { StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { EXPENSE_CATEGORIES, labelForCategoryId, normalizeExpenseCategoryId } from '../../data/expenseCategories';
import { getExpenseCategoryTargets, getExpensesInRange } from '../../db/repos';
import type { ExpenseRow } from '../../db/types';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { fixedAed, getFixedCosts, getIncome, type Income } from '../../services/savingsAdvisor';
import { getDebts } from '../../db/moneyRepos';
import { ng } from '../../theme/nightGarden';
import { formatMoney } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';

const MONTHS = 6;
const INSIGHT_KEY = '@power_app_month_insights';

type MonthStats = {
  start: Date;
  total: number;
  count: number;
  byCat: Map<string, number>;
  places: { name: string; times: number; total: number }[];
  biggestDay: { day: string; total: number } | null;
};

/** Shop names vary ("BIG BUY Market Dmcc" vs "Big Buy Market"): group on the first two words. */
const placeKey = (t: string) => t.toLowerCase().replace(/[^a-z ]+/g, ' ').trim().split(/\s+/).slice(0, 2).join(' ');

function statsFor(start: Date, rows: ExpenseRow[]): MonthStats {
  const byCat = new Map<string, number>();
  const places = new Map<string, { name: string; times: number; total: number }>();
  const days = new Map<string, number>();
  for (const e of rows) {
    const cat = normalizeExpenseCategoryId(e.category);
    byCat.set(cat, (byCat.get(cat) ?? 0) + e.amount);
    const k = placeKey(e.title) || e.title;
    const p = places.get(k) ?? { name: e.title, times: 0, total: 0 };
    places.set(k, { ...p, times: p.times + 1, total: p.total + e.amount });
    const d = format(e.spent_at ?? e.date, 'yyyy-MM-dd');
    days.set(d, (days.get(d) ?? 0) + e.amount);
  }
  const big = [...days.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    start,
    total: rows.reduce((t, e) => t + e.amount, 0),
    count: rows.length,
    byCat,
    places: [...places.values()].sort((a, b) => b.total - a.total),
    biggestDay: big ? { day: big[0], total: big[1] } : null,
  };
}

/** Month by month: how much, on what, against the budget and the month before, with the AI's read. */
export function MonthsScreen() {
  useMoneyDisplay();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, ready, revision } = useDatabase();
  const [months, setMonths] = useState<MonthStats[] | null>(null);
  const [budget, setBudget] = useState(new Map<string, number>());
  const [income, setIncome] = useState<Income | null>(null);
  /** Rent, family support and loan payments: leave every month before any spending. */
  const [fixedOut, setFixedOut] = useState(0);
  const [pick, setPick] = useState(0);
  const [insight, setInsight] = useState<{ key: string; text: string } | null>(null);
  const [thinking, setThinking] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const now = new Date();
    const first = startOfMonth(subMonths(now, MONTHS - 1));
    const rows = await getExpensesInRange(db, first.getTime(), endOfMonth(now).getTime());
    const list: MonthStats[] = [];
    for (let k = 0; k < MONTHS; k++) {
      const start = startOfMonth(subMonths(now, k));
      list.push(statsFor(start, rows.filter((e) => isSameMonth(new Date(e.spent_at ?? e.date), start))));
    }
    setMonths(list);
    setBudget(new Map((await getExpenseCategoryTargets(db)).map((t) => [normalizeExpenseCategoryId(t.category), t.max_amount_aed])));
    setIncome(await getIncome());
    const [fx, debts] = await Promise.all([getFixedCosts(), getDebts(db)]);
    setFixedOut(
      fx.reduce((t, f) => t + fixedAed(f), 0) +
        debts.filter((d) => d.status === 'open' && d.kind !== 'owed_to_me').reduce((t, d) => t + (d.monthly_payment ?? 0), 0),
    );
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  const m = months?.[pick] ?? null;
  const prev = months?.[pick + 1] ?? null;
  const key = m ? `${format(m.start, 'yyyy-MM')}|${Math.round(m.total)}|${m.count}` : '';

  // The AI's read is kept per month and only redone when that month's numbers change.
  useEffect(() => {
    if (!key) return;
    void AsyncStorage.getItem(INSIGHT_KEY).then((raw) => {
      const all = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      setInsight(all[key] ? { key, text: all[key]! } : null);
    });
  }, [key]);

  const ask = async () => {
    if (!m || !months) return;
    if ((await getAiPrefs()).demo) return showToast('AI is in demo mode');
    setThinking(true);
    try {
      const pack = (s: MonthStats | null) =>
        s && {
          month: format(s.start, 'MMMM yyyy'),
          spent_aed: Math.round(s.total),
          payments: s.count,
          by_category: Object.fromEntries([...s.byCat.entries()].map(([c, v]) => [labelForCategoryId(c), Math.round(v)])),
          top_places: s.places.slice(0, 8).map((p) => `${p.name}: ${p.times}× AED ${Math.round(p.total)}`),
        };
      const res = await callAi({
        feature: 'month_insight',
        tier: 'fast',
        system:
          'You review one month of spending for someone in Dubai (AED). Reply in 3 to 4 short "- " lines: what stood out, the biggest change vs the previous month, and one specific, doable suggestion for next month with an AED figure. Use only the numbers given. No headings, no praise filler.',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  this_month: pack(m),
                  previous_month: pack(prev),
                  monthly_budget: Object.fromEntries([...budget.entries()].map(([c, v]) => [labelForCategoryId(c), v])),
                  income_per_month: income ? income.salary + income.other : null,
                  fixed_costs_and_loans_per_month: Math.round(fixedOut),
                  month_complete: !isSameMonth(m.start, new Date()),
                }),
              },
            ],
          },
        ],
        maxTokens: 800,
      });
      const text = textOf(res.content).trim();
      setInsight({ key, text });
      const raw = await AsyncStorage.getItem(INSIGHT_KEY);
      await AsyncStorage.setItem(INSIGHT_KEY, JSON.stringify({ ...(raw ? JSON.parse(raw) : {}), [key]: text }));
    } catch (e) {
      showToast(aiErrorMessage(e));
    } finally {
      setThinking(false);
    }
  };

  const max = useMemo(() => Math.max(1, ...(months ?? []).map((x) => x.total)), [months]);
  if (!months || !m) return <Screen withNav={false}>{null}</Screen>;

  const current = isSameMonth(m.start, new Date());
  const daysGone = current ? new Date().getDate() : getDaysInMonth(m.start);
  const budgetTotal = [...budget.values()].reduce((t, v) => t + v, 0);
  const pay = income ? income.salary + income.other : 0;
  const change = prev && prev.total > 0 ? (m.total - prev.total) / prev.total : null;
  const cats = [...m.byCat.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <Screen withNav={false}>
      <StackHeader title="Months" subtitle="How each month went" />

      {/* Six months at a glance: tap a bar */}
      <Card style={{ paddingVertical: 14 }}>
        <View className="h-28 flex-row items-end justify-between gap-2">
          {[...months].reverse().map((x) => {
            const k = months.indexOf(x);
            const on = k === pick;
            return (
              <Pressable key={k} accessibilityRole="button" accessibilityLabel={`${format(x.start, 'MMMM')}: ${formatMoney(x.total)}`} onPress={() => setPick(k)} className="flex-1 items-center gap-1.5">
                <Text className="font-inter text-[10.5px]" style={{ color: on ? ng.ink : ng.faint }} numberOfLines={1}>
                  {x.total ? `${Math.round(x.total / 100) / 10}k` : ''}
                </Text>
                <View className="w-full rounded-lg" style={{ height: Math.max(4, (x.total / max) * 72), backgroundColor: on ? ng.emerald : ng.line }} />
                <Text className="font-inter-semibold text-[11.5px]" style={{ color: on ? ng.emerald : ng.muted }}>
                  {format(x.start, 'MMM')}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* The month */}
      <Card style={{ gap: 8 }}>
        <View className="flex-row items-center justify-between">
          <Muted className="text-xs">{format(m.start, 'MMMM yyyy')}{current ? ' · so far' : ''}</Muted>
          {change != null ? (
            <View className="flex-row items-center gap-1">
              <Ionicons name={change > 0 ? 'arrow-up' : 'arrow-down'} size={12} color={change > 0 ? ng.amber : ng.emerald} />
              <Text className="font-inter-semibold text-[12px]" style={{ color: change > 0 ? ng.amber : ng.emerald }}>
                {Math.abs(Math.round(change * 100))}% vs {format(prev!.start, 'MMM')}
              </Text>
            </View>
          ) : null}
        </View>
        <Text className="font-display-bold text-[32px] text-ng-ink">{formatMoney(m.total)}</Text>
        {budgetTotal > 0 ? (
          <View className="gap-1">
            <ProgressBar value={Math.min(1, m.total / budgetTotal)} color={m.total > budgetTotal ? ng.amber : ng.emerald} height={6} />
            <Muted className="text-xs">
              {m.total > budgetTotal
                ? `${formatMoney(m.total - budgetTotal)} over your ${formatMoney(budgetTotal, false)} budget`
                : `${formatMoney(budgetTotal - m.total)} left of your ${formatMoney(budgetTotal, false)} budget`}
            </Muted>
          </View>
        ) : null}
        <View className="flex-row flex-wrap gap-x-4 gap-y-1 pt-1">
          <Stat label="Payments" value={String(m.count)} />
          <Stat label="A day" value={formatMoney(m.total / Math.max(1, daysGone), false)} />
          {pay > 0 ? <Stat label="Left after all" value={formatMoney(pay - fixedOut - m.total, false)} warm={pay - fixedOut - m.total < 0} /> : null}
          {fixedOut > 0 ? <Stat label="Fixed + loans" value={formatMoney(fixedOut, false)} /> : null}
          {m.biggestDay ? <Stat label={`Biggest · ${format(new Date(m.biggestDay.day), 'd MMM')}`} value={formatMoney(m.biggestDay.total, false)} /> : null}
        </View>
      </Card>

      {/* What it went on */}
      {cats.length ? (
        <Card style={{ gap: 10 }}>
          <Muted className="text-xs">Where it went</Muted>
          {cats.map(([c, v]) => {
            const def = EXPENSE_CATEGORIES.find((x) => x.id === c);
            const was = prev?.byCat.get(c) ?? 0;
            const cap = budget.get(c);
            return (
              <View key={c} className="gap-1">
                <View className="flex-row items-center gap-2">
                  <Ionicons name={def?.icon ?? 'ellipse-outline'} size={15} color={ng.muted} />
                  <Text className="flex-1 font-inter text-[14px] text-ng-ink">{labelForCategoryId(c)}</Text>
                  {was > 0 ? (
                    <Text className="font-inter text-[11.5px]" style={{ color: v > was ? ng.amber : ng.emerald }}>
                      {v > was ? '+' : '−'}
                      {formatMoney(Math.abs(v - was), false)}
                    </Text>
                  ) : null}
                  <Text className="w-[84px] text-right font-inter-medium text-[14px] text-ng-ink">{formatMoney(v, false)}</Text>
                </View>
                <ProgressBar value={cap ? Math.min(1, v / cap) : v / Math.max(1, cats[0]![1])} color={cap && v > cap ? ng.amber : ng.emerald} height={4} />
              </View>
            );
          })}
        </Card>
      ) : (
        <Card>
          <Muted>Nothing logged for {format(m.start, 'MMMM')}.</Muted>
        </Card>
      )}

      {/* Where you go most */}
      {m.places.length ? (
        <Card style={{ gap: 8 }}>
          <Muted className="text-xs">Top places</Muted>
          {m.places.slice(0, 5).map((p) => (
            <View key={p.name} className="flex-row items-center justify-between">
              <Text className="flex-1 font-inter text-[14px] text-ng-ink" numberOfLines={1}>
                {p.name}
              </Text>
              <Muted className="w-12 text-right text-xs">{p.times}×</Muted>
              <Text className="w-[84px] text-right font-inter-medium text-[14px] text-ng-ink">{formatMoney(p.total, false)}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {/* The AI's read */}
      {m.count ? (
        <Card style={{ gap: 8, borderColor: ng.emeraldLine }}>
          <View className="flex-row items-center justify-between">
            <Text className="font-inter-semibold text-[12px] text-ng-emerald">✦ AI read of {format(m.start, 'MMMM')}</Text>
            {thinking ? <ActivityIndicator size="small" color={ng.emerald} /> : null}
          </View>
          {insight?.key === key ? (
            <Text className="font-inter text-[14px] leading-[21px] text-ng-ink">{insight.text}</Text>
          ) : (
            <Button label={thinking ? 'Reading your month…' : 'What stood out?'} variant="subtle" onPress={() => void ask()} disabled={thinking} />
          )}
        </Card>
      ) : null}

      <View className="flex-row gap-2">
        <Button label="See the days" variant="subtle" className="flex-1" onPress={() => navigation.navigate('MoneyMore')} />
        <Button label="From bank SMS" variant="subtle" className="flex-1" onPress={() => navigation.navigate('PaymentsImport')} />
      </View>
    </Screen>
  );
}

function Stat({ label, value, warm }: { label: string; value: string; warm?: boolean }) {
  return (
    <View className="gap-0.5">
      <Muted className="text-[11px]">{label}</Muted>
      <Text className="font-inter-semibold text-[14px]" style={{ color: warm ? ng.amber : ng.ink }}>
        {value}
      </Text>
    </View>
  );
}
