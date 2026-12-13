import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { addMonths, endOfMonth, format, getDay, isSameMonth, startOfMonth, subMonths } from 'date-fns';

import { showAlert } from '../../components/Dialog';
import { Card, IconButton, Muted, Screen } from '../../components/ui';
import { Segmented, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { labelForCategoryId } from '../../data/expenseCategories';
import { deleteExpense, getExpensesInRange } from '../../db/repos';
import type { ExpenseRow } from '../../db/types';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { ng } from '../../theme/nightGarden';
import { formatMoney } from '../../utils/money';

const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');
const spentDay = (e: ExpenseRow) => dayKey(new Date(e.spent_at ?? e.date));
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Shade for a day's spend relative to the month's biggest day; the biggest day itself is amber. */
function shade(total: number, max: number): { bg: string; fg: string } {
  if (total <= 0 || max <= 0) return { bg: 'transparent', fg: ng.muted };
  if (total === max) return { bg: ng.amber, fg: ng.amberInk };
  const r = total / max;
  if (r < 0.25) return { bg: '#13261C', fg: ng.ink };
  if (r < 0.5) return { bg: '#1F6B47', fg: ng.ink };
  return { bg: '#2FA36B', fg: ng.bg };
}

/** Spending history as a month calendar shaded by spend; tap a day to see what you bought. */
export function HistoryScreen() {
  useMoneyDisplay();
  const { db, ready, revision, bump } = useDatabase();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [selected, setSelected] = useState(() => dayKey(new Date()));
  /** 'day': spends for the tapped day; 'all': every day of the month, newest first. */
  const [view, setView] = useState<'day' | 'all'>('day');
  const [width, setWidth] = useState(0);

  const load = useCallback(async () => {
    if (!db) return;
    setExpenses(await getExpensesInRange(db, month.getTime(), endOfMonth(month).getTime()));
  }, [db, month]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  const byDay = useMemo(() => {
    const m = new Map<string, ExpenseRow[]>();
    for (const e of expenses) {
      const k = spentDay(e);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return m;
  }, [expenses]);
  const totalOf = (k: string) => (byDay.get(k) ?? []).reduce((t, e) => t + e.amount, 0);

  const today = new Date();
  const isCurrent = isSameMonth(month, today);
  const daysInMonth = endOfMonth(month).getDate();
  const daysSoFar = isCurrent ? today.getDate() : daysInMonth;
  const total = expenses.reduce((t, e) => t + e.amount, 0);
  const totals = Array.from({ length: daysInMonth }, (_, i) => totalOf(dayKey(new Date(month.getFullYear(), month.getMonth(), i + 1))));
  const max = Math.max(0, ...totals);
  const bigIdx = max > 0 ? totals.indexOf(max) : -1;
  const lead = (getDay(month) + 6) % 7; // Monday-first grid

  const gap = 5;
  // Rounded down: a fraction over the row width wraps the 7th day onto the next line.
  const cell = width ? Math.floor((width - gap * 6) / 7) : 0;

  const goMonth = (m: Date) => {
    setMonth(m);
    setSelected(isSameMonth(m, today) ? dayKey(today) : dayKey(m));
  };

  const dayItems = byDay.get(selected) ?? [];
  /** Days with spends this month, newest first (for "All dates"). */
  const allDays = [...byDay.keys()].sort((a, b) => (a < b ? 1 : -1));

  const row = (e: ExpenseRow) => {
    const cat = labelForCategoryId(e.category);
    return (
      <Pressable
        key={e.id}
        accessibilityHint="Long press to delete"
        onLongPress={() => confirmDelete(e)}
        className="flex-row items-center gap-3 rounded-2xl border border-ng-line bg-ng-card px-3.5 py-3"
      >
        <View className="h-10 w-10 items-center justify-center rounded-xl bg-ng-raised">
          <Text className="font-display-bold text-sm text-ng-emerald">{cat[0]}</Text>
        </View>
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="font-inter-medium text-[15px] text-ng-ink">
            {e.title}
          </Text>
          <Muted className="text-xs">
            {cat}
            {e.spent_at ? ` · ${format(new Date(e.spent_at), 'h:mm a')}` : ''}
          </Muted>
        </View>
        <Text className="font-inter-semibold text-[15px] text-ng-ink">-{formatMoney(e.amount)}</Text>
      </Pressable>
    );
  };
  const selDate = new Date(`${selected}T12:00:00`);

  const confirmDelete = (e: ExpenseRow) =>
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

  return (
    <Screen withNav={false}>
      <StackHeader title="History" subtitle="Tap a day to see what you bought" />

      <View className="flex-row items-center justify-between">
        <IconButton accessibilityLabel="Previous month" onPress={() => goMonth(subMonths(month, 1))}>
          <Ionicons name="chevron-back" size={20} color={ng.ink} />
        </IconButton>
        <View className="items-center">
          <Text className="font-display text-xl text-ng-ink">{format(month, 'MMMM yyyy')}</Text>
          <Muted className="text-xs">{formatMoney(total)} spent</Muted>
        </View>
        <IconButton
          accessibilityLabel="Next month"
          disabled={isCurrent}
          onPress={() => goMonth(addMonths(month, 1))}
          className={isCurrent ? 'opacity-30' : ''}
        >
          <Ionicons name="chevron-forward" size={20} color={ng.ink} />
        </IconButton>
      </View>

      <Card style={{ padding: 14, gap: 10 }}>
        <View className="flex-row" style={{ gap }}>
          {WEEKDAYS.map((d, i) => (
            <Text key={i} className="text-center font-inter text-[11px] text-ng-muted" style={{ width: cell || undefined, flex: cell ? undefined : 1 }}>
              {d}
            </Text>
          ))}
        </View>
        <View className="flex-row flex-wrap" style={{ gap }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {cell
            ? [
                ...Array.from({ length: lead }, (_, i) => <View key={`pad${i}`} style={{ width: cell, height: cell }} />),
                ...Array.from({ length: daysInMonth }, (_, i) => {
                  const date = new Date(month.getFullYear(), month.getMonth(), i + 1);
                  const k = dayKey(date);
                  const future = isCurrent && i + 1 > today.getDate();
                  const isToday = isCurrent && i + 1 === today.getDate();
                  const isSel = k === selected;
                  const { bg, fg } = shade(totals[i]!, max);
                  return (
                    <Pressable
                      key={k}
                      disabled={future}
                      onPress={() => {
                        setSelected(k);
                        setView('day');
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSel }}
                      accessibilityLabel={`${format(date, 'EEEE d MMMM')}: ${totals[i] ? formatMoney(totals[i]!) : 'nothing spent'}`}
                      style={{
                        width: cell,
                        height: cell,
                        borderRadius: 9,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: bg,
                        borderWidth: isSel && view === 'day' ? 2 : isToday ? 1.5 : bg === 'transparent' && !future ? 1 : 0,
                        borderColor: isSel && view === 'day' ? ng.ink : isToday ? ng.amber : ng.line,
                        opacity: future ? 0.35 : 1,
                      }}
                    >
                      <Text className="font-inter-semibold text-[13px]" style={{ color: future ? ng.faint : fg }}>
                        {i + 1}
                      </Text>
                    </Pressable>
                  );
                }),
              ]
            : null}
        </View>
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-1">
            <Muted className="text-[11px]">Less</Muted>
            {['#13261C', '#1F6B47', '#2FA36B', ng.amber].map((c) => (
              <View key={c} style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c }} />
            ))}
            <Muted className="text-[11px]">Most</Muted>
          </View>
          <Muted className="text-[11px]">
            {formatMoney(daysSoFar ? total / daysSoFar : 0)} / day
          </Muted>
        </View>
      </Card>

      {bigIdx >= 0 ? (
        <Muted className="text-xs">
          Biggest day: {format(new Date(month.getFullYear(), month.getMonth(), bigIdx + 1), 'EEEE d MMM')} · {formatMoney(max)}
        </Muted>
      ) : null}

      <Segmented<'day' | 'all'>
        options={[
          { value: 'day', label: format(selDate, 'EEE d MMM') },
          { value: 'all', label: 'All dates' },
        ]}
        value={view}
        onChange={setView}
      />

      {view === 'day' ? (
        <View className="gap-2">
          <View className="flex-row items-baseline justify-between border-b border-ng-line pb-1.5">
            <Text className="font-inter-semibold text-[15px] text-ng-ink">{format(selDate, 'EEEE d MMMM')}</Text>
            <Text className="font-inter-semibold text-[15px] text-ng-ink">{formatMoney(totalOf(selected))}</Text>
          </View>
          {dayItems.length ? dayItems.map(row) : <Muted className="py-3 text-center">Nothing spent this day.</Muted>}
        </View>
      ) : allDays.length ? (
        allDays.map((k) => (
          <View key={k} className="gap-2">
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Show this day on the calendar"
              onPress={() => {
                setSelected(k);
                setView('day');
              }}
              className="flex-row items-baseline justify-between border-b border-ng-line pb-1.5"
            >
              <Text className="font-inter-semibold text-[15px] text-ng-ink">{format(new Date(`${k}T12:00:00`), 'EEEE d MMMM')}</Text>
              <Text className="font-inter-semibold text-[15px] text-ng-ink">{formatMoney(totalOf(k))}</Text>
            </Pressable>
            {(byDay.get(k) ?? []).map(row)}
          </View>
        ))
      ) : (
        <Muted className="py-3 text-center">Nothing spent in {format(month, 'MMMM')}.</Muted>
      )}
    </Screen>
  );
}
