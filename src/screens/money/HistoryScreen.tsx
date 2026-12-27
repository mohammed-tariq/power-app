import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { addMonths, endOfMonth, format, getDay, isSameMonth, startOfMonth, subMonths } from 'date-fns';

import { showAlert, showToast } from '../../components/Dialog';
import { PaybackTag, RefundTag, SplitTag } from '../../components/SplitTag';
import { SplitPicker } from '../../components/SplitPicker';
import { Card, Chip, IconButton, Muted, Screen } from '../../components/ui';
import { Segmented, Sheet, StackHeader, ToggleRow } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { EXPENSE_CATEGORIES, labelForCategoryId, normalizeExpenseCategoryId } from '../../data/expenseCategories';
import { labelForSubcategory, subcategoriesFor } from '../../data/expenseSubcategories';
import { deleteExpense, getExpensesInRange, updateExpense } from '../../db/repos';
import type { ExpenseRow } from '../../db/types';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { setStoreCategory } from '../../services/expenseImport';
import { setExpenseWays, type SplitChoice } from '../../services/split';
import { paybackInfo, splitInfo, splitTotals } from '../../services/splitNote';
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
  /** All dates: only payments on a shared card that count as your share. */
  const [splitOnly, setSplitOnly] = useState(false);
  /** All dates: one category, or every one. */
  const [category, setCategory] = useState<string | null>(null);
  /** All dates, inside a category: one subcategory ('none' = not set), or all of them. */
  const [sub, setSub] = useState<string | null>(null);
  /** In the payment sheet: use the new category for this store from now on. */
  const [always, setAlways] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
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
  const inCategory = (e: ExpenseRow) => !category || normalizeExpenseCategoryId(e.category) === category;
  const inSub = (e: ExpenseRow) => !category || !sub || (sub === 'none' ? !e.subcategory : e.subcategory === sub);
  const isListed = (e: ExpenseRow) => inCategory(e) && inSub(e) && (!splitOnly || !!splitInfo(e)?.split);
  /** The chosen category split by subcategory, biggest first ("Not set" last). */
  const subTotals = category
    ? [...subcategoriesFor(category), { id: 'none', label: 'Not set' }]
        .map((s) => {
          const items = expenses.filter((e) => inCategory(e) && (s.id === 'none' ? !e.subcategory : e.subcategory === s.id));
          return { ...s, count: items.length, total: items.reduce((t, e) => t + e.amount, 0) };
        })
        .filter((s) => s.count > 0 && (s.id !== 'none' || subcategoriesFor(category).length > 0))
        .sort((a, b) => (a.id === 'none' ? 1 : b.id === 'none' ? -1 : b.total - a.total))
    : [];
  const allDays = [...byDay.keys()].filter((k) => byDay.get(k)!.some(isListed)).sort((a, b) => (a < b ? 1 : -1));
  const splits = splitTotals(expenses.filter(inCategory));
  const listed = expenses.filter(isListed);
  const spentIn = (id: string) => expenses.reduce((t, e) => t + (normalizeExpenseCategoryId(e.category) === id ? e.amount : 0), 0);

  const row = (e: ExpenseRow) => {
    const cat = labelForCategoryId(e.category);
    const subLabel = labelForSubcategory(e.subcategory);
    return (
      <Pressable
        key={e.id}
        accessibilityRole="button"
        accessibilityHint="Tap to change the category or split. Long press to delete"
        onPress={() => {
          setAlways(false);
          setEditing(e);
        }}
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
            {subLabel ? ` · ${subLabel}` : ''}
            {e.spent_at ? ` · ${format(new Date(e.spent_at), 'h:mm a')}` : ''}
          </Muted>
          <SplitTag expense={e} />
          <RefundTag notes={e.notes} />
          <PaybackTag notes={e.notes} />
        </View>
        <Text className="font-inter-semibold text-[15px] text-ng-ink">{e.amount ? '-' : ''}{formatMoney(e.amount)}</Text>
      </Pressable>
    );
  };
  const selDate = new Date(`${selected}T12:00:00`);

  const editSplit = editing ? splitInfo(editing) : null;
  // Only bank payments come back by themselves, so only they can have a rule for next time.
  const fromSms = !!(editing as { source?: string | null } | null)?.source;

  const setWays = async (e: ExpenseRow, choice: SplitChoice) => {
    if (!db) return;
    setEditing(null);
    const mine = await setExpenseWays(db, e, choice);
    showToast(choice === 'roommate' ? `${e.title}: split with your roommate, ${formatMoney(mine)} counts` : choice > 1 ? `${e.title}: split ${choice} ways, ${formatMoney(mine)} counts` : `${e.title}: counted at full price`);
    bump();
  };
  const editBack = editing ? paybackInfo(editing.notes) : null;

  const moveTo = async (e: ExpenseRow, id: string) => {
    if (!db) return;
    setEditing(null);
    await updateExpense(db, e.id, { category: id });
    if (always) await setStoreCategory(e.title, id);
    showToast(always ? `${e.title} is ${labelForCategoryId(id)} from now on` : `${e.title} moved to ${labelForCategoryId(id)}`);
    bump();
  };

  /** Tapping the chosen subcategory again clears it. */
  const setSubOf = async (e: ExpenseRow, id: string) => {
    if (!db) return;
    setEditing(null);
    const next = e.subcategory === id ? null : id;
    await updateExpense(db, e.id, { subcategory: next });
    showToast(next ? `${e.title}: ${labelForSubcategory(next)}` : `${e.title}: no subcategory`);
    bump();
  };
  const editSubs = editing ? subcategoriesFor(editing.category) : [];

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
      ) : (
        <>
          <View className="flex-row gap-2">
            <Chip label="All payments" selected={!splitOnly} onPress={() => setSplitOnly(false)} />
            <Chip label={`Split only · ${splits.all}`} tone="amber" selected={splitOnly} onPress={() => setSplitOnly(true)} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            <Chip
              label="All categories"
              selected={!category}
              onPress={() => {
                setCategory(null);
                setSub(null);
              }}
            />
            {EXPENSE_CATEGORIES.map((c) => {
              const sum = spentIn(c.id);
              return <Chip key={c.id} label={sum ? `${c.label} · ${formatMoney(sum)}` : c.label} selected={category === c.id} onPress={() => {
                    setCategory(category === c.id ? null : c.id);
                    setSub(null);
                  }} />;
            })}
          </ScrollView>
          {category && !splitOnly && (listed.length || subTotals.length) ? (
            <Card style={{ padding: 14, gap: 2 }}>
              <Muted className="text-xs">
                {labelForCategoryId(category)}
                {sub ? ` · ${sub === 'none' ? 'Not set' : labelForSubcategory(sub)}` : ''} in {format(month, 'MMMM')} · {listed.length} payment{listed.length === 1 ? '' : 's'}
              </Muted>
              <Text className="font-display text-xl text-ng-ink">{formatMoney(listed.reduce((t, e) => t + e.amount, 0))}</Text>
              {subTotals.length > 1 || (subTotals.length === 1 && subTotals[0]!.id !== 'none') ? (
                <SubBreakdown items={subTotals} selected={sub} onPick={(id) => setSub(sub === id ? null : id)} />
              ) : null}
            </Card>
          ) : null}
          {splitOnly && splits.all ? (
            <Card style={{ padding: 14, gap: 8 }}>
              <Text className="font-inter-semibold text-[15px] text-ng-ink">With your roommate in {format(month, 'MMMM')}{category ? ` · ${labelForCategoryId(category)}` : ''}</Text>
              <View className="flex-row gap-2">
                <SplitStat label="Your share" value={splits.mine} strong />
                <SplitStat label="Roommate's share" value={splits.roommate} />
                <SplitStat label="Full price" value={splits.full} />
              </View>
              <Muted className="text-xs">
                {splits.all > splits.count ? `Only payments shared with your roommate; ${splits.all - splits.count} split with others ${splits.all - splits.count === 1 ? "isn't" : "aren't"} counted here. ` : ''}Tap a payment to change who shares it, or its category.
              </Muted>
            </Card>
          ) : null}
        </>
      )}

      {view === 'day' ? null : allDays.length ? (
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
              <Text className="font-inter-semibold text-[15px] text-ng-ink">{formatMoney(byDay.get(k)!.filter(isListed).reduce((t, e) => t + e.amount, 0))}</Text>
            </Pressable>
            {byDay.get(k)!.filter(isListed).map(row)}
          </View>
        ))
      ) : (
        <Muted className="py-3 text-center">{splitOnly ? 'No split payments' : 'Nothing spent'}{category ? ` on ${labelForCategoryId(category)}` : ''} in {format(month, 'MMMM')}.</Muted>
      )}

      <Sheet visible={!!editing} onClose={() => setEditing(null)}>
        {editing ? (
          <>
            <Text className="font-display text-xl text-ng-ink">{editing.title}</Text>
            <Muted>
              {formatMoney(editing.amount)} · {format(new Date(editing.spent_at ?? editing.date), 'EEE d MMM, h:mm a')}
              {editSplit ? ` · full price ${formatMoney(editSplit.full)}, shared card ··${editSplit.last4}` : ''}
            </Muted>
            {editBack ? <Muted className="text-xs">{formatMoney(editBack.back)} of {formatMoney(editBack.full)} was paid back to you, so {formatMoney(editing.amount)} counts.</Muted> : null}
            {editing.amount > 0 || editSplit ? <SplitPicker key={editing.id} full={editSplit?.full ?? editing.amount} value={editSplit?.split ? (editSplit.roommate ? 'roommate' : editSplit.ways) : 1} onPick={(n) => void setWays(editing, n)} /> : null}
            {editSubs.length ? (
              <>
                <Text className="font-inter-medium text-[14px] text-ng-ink">{labelForCategoryId(editing.category)}: what kind?</Text>
                <View className="flex-row flex-wrap gap-2">
                  {editSubs.map((s) => (
                    <Chip key={s.id} label={s.label} tone="amber" selected={editing.subcategory === s.id} onPress={() => void setSubOf(editing, s.id)} />
                  ))}
                </View>
              </>
            ) : null}
            <Text className="font-inter-medium text-[14px] text-ng-ink">Move to another category</Text>
            {fromSms ? (
              <ToggleRow label="Same for future payments here" hint={`New ${editing.title} payments will go to the category you pick`} value={always} onChange={setAlways} />
            ) : null}
            <View className="flex-row flex-wrap gap-2">
              {EXPENSE_CATEGORIES.map((c) => (
                <Chip key={c.id} label={c.label} selected={normalizeExpenseCategoryId(editing.category) === c.id} onPress={() => void moveTo(editing, c.id)} />
              ))}
            </View>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

/** Spend per subcategory as bars; tap one to list only those payments. */
function SubBreakdown({
  items,
  selected,
  onPick,
}: {
  items: { id: string; label: string; count: number; total: number }[];
  selected: string | null;
  onPick: (id: string) => void;
}) {
  const max = Math.max(...items.map((i) => i.total), 0);
  return (
    <View className="mt-2 gap-2">
      {items.map((i) => {
        const on = selected === i.id;
        return (
          <Pressable
            key={i.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${i.label}: ${formatMoney(i.total)}, ${i.count} payment${i.count === 1 ? '' : 's'}`}
            onPress={() => onPick(i.id)}
            className="gap-1"
            style={{ opacity: selected && !on ? 0.5 : 1 }}
          >
            <View className="flex-row items-baseline justify-between">
              <Text className="font-inter-medium text-[13px]" style={{ color: on ? ng.amber : ng.ink }}>
                {i.label} <Text className="font-inter text-[11px] text-ng-muted">· {i.count}</Text>
              </Text>
              <Text className="font-inter-semibold text-[13px] text-ng-ink">{formatMoney(i.total)}</Text>
            </View>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: ng.line }}>
              <View style={{ height: 5, borderRadius: 3, width: `${max ? Math.max(3, (i.total / max) * 100) : 0}%`, backgroundColor: on ? ng.amber : ng.emerald }} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function SplitStat({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <View className="flex-1 gap-0.5 rounded-2xl bg-ng-bg p-2.5">
      <Muted className="text-[11px]">{label}</Muted>
      <Text className="font-inter-semibold text-[14px]" style={{ color: strong ? ng.amber : ng.ink }}>
        {formatMoney(value)}
      </Text>
    </View>
  );
}
