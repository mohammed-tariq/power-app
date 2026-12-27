import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { Button, Card, IconButton, Muted, ProgressBar, Screen } from '../../components/ui';
import { StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { insertPurchaseGoal, reorderPurchaseGoals, type PurchaseGoalWithSaved } from '../../db/moneyRepos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { formatMoney } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { priceCheckOf, type QueueItem } from '../../utils/savings';
import { DepositSheet, GoalSheet, IncomeSheet, MonthlySheet, Pill, Timeline, useSavings, whenFor } from './savingsKit';

const FIT = { comfortable: { text: 'Fits', warm: false }, stretch: { text: 'Stretch', warm: true }, too_much: { text: 'Too much', warm: true } } as const;

/** Saving for: one monthly amount fills the list top down; the AI says when each thing can be bought. */
export function SavingsGoalsScreen() {
  useMoneyDisplay();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, bump } = useDatabase();
  const s = useSavings();
  const [sheet, setSheet] = useState<'add' | 'monthly' | 'income' | 'deposit' | null>(null);
  const [reorder, setReorder] = useState(false);
  const [showSomeday, setShowSomeday] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const plan = s.plan;
  const queue = plan?.queue ?? [];
  const open = (g: PurchaseGoalWithSaved) => navigation.navigate('SavingsGoal', { id: g.id });

  const move = async (k: number, by: -1 | 1) => {
    if (!db) return;
    const ids = queue.map((q) => q.goal.id);
    const j = k + by;
    if (j < 0 || j >= ids.length) return;
    [ids[k], ids[j]] = [ids[j]!, ids[k]!];
    await reorderPurchaseGoals(db, ids);
    bump();
  };

  const fit = s.advice && !s.stale ? FIT[s.advice.fit] : null;

  return (
    <Screen withNav={false}>
      <StackHeader
        title="Saving for"
        right={
          <IconButton accessibilityLabel="Add something to save for" onPress={() => setSheet('add')}>
            <Ionicons name="add" size={22} color={ng.emerald} />
          </IconButton>
        }
      />

      {plan && (queue.length || plan.someday.length) ? (
        <Card style={{ gap: 6 }}>
          <View className="flex-row items-center justify-between">
            <Muted className="text-xs">Each month</Muted>
            {s.thinking ? <ActivityIndicator size="small" color={ng.emerald} /> : fit ? <Pill text={fit.text} warm={fit.warm} /> : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityHint="Change how much you put aside each month" onPress={() => setSheet('monthly')} className="flex-row items-baseline justify-between active:opacity-70">
            <Text className="font-display-bold text-[26px] text-ng-ink">{plan.monthly ? formatMoney(plan.monthly) : 'Set amount'}</Text>
            <Muted className="text-xs">{formatMoney(plan.pot)} saved</Muted>
          </Pressable>
          {queue.length ? (
            <Timeline
              items={queue.map((q) => {
                const a = s.adviceFor(q.goal.id);
                const month = a?.verdict === 'now' || q.ready === 'now' ? format(new Date(), 'yyyy-MM') : (a?.buy ?? (q.ready ? q.ready.slice(0, 7) : null));
                return { key: q.goal.id, month, warm: whenFor(q, a).warm };
              })}
            />
          ) : null}
          <View className="mt-1 flex-row gap-2">
            <Button label="Add to savings" size="sm" variant="subtle" className="flex-1" onPress={() => setSheet('deposit')} />
            <Button label={s.thinking ? 'Thinking…' : 'Ask AI'} size="sm" variant="subtle" className="flex-1" onPress={() => void s.ask()} />
          </View>
          <Pressable accessibilityRole="button" onPress={() => setSheet('income')} hitSlop={6}>
            <Text className="font-inter text-[12px] text-ng-emerald">
              {s.income ? `Income ${formatMoney(s.income.salary + s.income.other, false)} · ${s.fixed.length} fixed cost${s.fixed.length === 1 ? '' : 's'} · Edit` : 'Add your income and fixed costs'}
            </Text>
          </Pressable>
        </Card>
      ) : plan ? (
        <Card>
          <Text className="font-inter-semibold text-[15px] text-ng-ink">What are you saving for?</Text>
          <Muted className="leading-5">Add what you want to buy. The AI looks at your spending, loans and balances, and tells you when you can afford each one.</Muted>
          <Button label="Add something" onPress={() => setSheet('add')} />
        </Card>
      ) : null}

      {s.advice?.roadmap?.length && !s.stale ? (
        <Card style={{ gap: 8, borderColor: ng.emeraldLine }}>
          <Text className="font-inter-semibold text-[12px] text-ng-emerald">✦ Your path</Text>
          {s.advice.roadmap.map((r, k) => (
            <View key={k} className="flex-row gap-3">
              <Text className="w-[64px] font-inter-semibold text-[12.5px] text-ng-muted">{r.when}</Text>
              <Text className="flex-1 font-inter text-[13.5px] leading-[19px] text-ng-ink">{r.step}</Text>
            </View>
          ))}
          {s.advice.summary ? <Muted className="pt-1 text-xs leading-[17px]">{s.advice.summary}</Muted> : null}
        </Card>
      ) : null}

      {queue.length ? (
        <View>
          <View className="flex-row items-center justify-between pb-1">
            <Muted className="text-xs uppercase tracking-[1px]">In order</Muted>
            {queue.length > 1 ? (
              <Pressable accessibilityRole="button" onPress={() => setReorder(!reorder)} hitSlop={8}>
                <Text className="font-inter-semibold text-[12.5px] text-ng-emerald">{reorder ? 'Done' : 'Reorder'}</Text>
              </Pressable>
            ) : null}
          </View>
          {queue.map((q, k) => (
            <Row key={q.goal.id} q={q} when={whenFor(q, s.adviceFor(q.goal.id))} reorder={reorder} onPress={() => open(q.goal)} onMove={(by) => void move(k, by)} first={k === 0} last={k === queue.length - 1} />
          ))}
        </View>
      ) : null}

      {plan?.someday.length ? (
        <View>
          <Pressable accessibilityRole="button" onPress={() => setShowSomeday(!showSomeday)} className="flex-row items-center gap-1 py-1">
            <Muted className="text-xs uppercase tracking-[1px]">Someday · {plan.someday.length}</Muted>
            <Ionicons name={showSomeday ? 'chevron-up' : 'chevron-down'} size={13} color={ng.muted} />
          </Pressable>
          {showSomeday
            ? plan.someday.map((g) => (
                <Pressable key={g.id} accessibilityRole="button" onPress={() => open(g)} className="flex-row items-center justify-between border-b border-ng-line py-3 active:opacity-70">
                  <Text className="font-inter text-[14.5px] text-ng-muted">{g.title}</Text>
                  <Text className="font-inter-semibold text-[12.5px] text-ng-emerald">Plan it</Text>
                </Pressable>
              ))
            : null}
        </View>
      ) : null}

      {plan?.done.length ? (
        <View>
          <Pressable accessibilityRole="button" onPress={() => setShowDone(!showDone)} className="flex-row items-center gap-1 py-1">
            <Muted className="text-xs uppercase tracking-[1px]">Bought or dropped · {plan.done.length}</Muted>
            <Ionicons name={showDone ? 'chevron-up' : 'chevron-down'} size={13} color={ng.muted} />
          </Pressable>
          {showDone
            ? plan.done.map((g) => (
                <Pressable key={g.id} accessibilityRole="button" onPress={() => open(g)} className="flex-row items-center justify-between border-b border-ng-line py-3 active:opacity-70">
                  <Text className="font-inter text-[14.5px] text-ng-faint">{g.title}</Text>
                  <Muted className="text-xs">{g.status === 'bought' ? 'Bought' : 'Dropped'}</Muted>
                </Pressable>
              ))
            : null}
        </View>
      ) : null}

      <GoalSheet
        visible={sheet === 'add'}
        onClose={() => setSheet(null)}
        plan={plan}
        onSave={async (d) => {
          if (!db) return;
          await insertPurchaseGoal(db, { ...d, price_check: d.price_check, need: d.need });
          bump();
          setSheet(null);
          showToast(`Added ${d.title}`);
        }}
      />
      {plan && s.goals ? <MonthlySheet visible={sheet === 'monthly'} onClose={() => setSheet(null)} goals={s.goals} plan={plan} advice={s.advice} /> : null}
      {plan ? <DepositSheet visible={sheet === 'deposit'} onClose={() => setSheet(null)} plan={plan} /> : null}
      <IncomeSheet visible={sheet === 'income'} onClose={() => setSheet(null)} onSaved={() => void s.reload()} />
    </Screen>
  );
}

function Row({
  q,
  when,
  reorder,
  onPress,
  onMove,
  first,
  last,
}: {
  q: QueueItem;
  when: { text: string; warm: boolean };
  reorder: boolean;
  onPress: () => void;
  onMove: (by: -1 | 1) => void;
  first: boolean;
  last: boolean;
}) {
  const g = q.goal;
  const pc = priceCheckOf(g);
  const drop = pc?.best && pc.best < g.price ? g.price - pc.best : 0;
  const bits = [formatMoney(g.price), g.need == null ? null : g.need ? 'need' : 'want'].filter(Boolean).join(' · ');
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={reorder} className="border-b border-ng-line py-3 active:opacity-70">
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 font-inter-medium text-[15px] text-ng-ink" numberOfLines={1}>
          {g.title}
        </Text>
        {reorder ? (
          <View className="flex-row gap-1">
            <IconButton accessibilityLabel={`Move ${g.title} up`} onPress={() => onMove(-1)} disabled={first}>
              <Ionicons name="arrow-up" size={16} color={first ? ng.faint : ng.ink} />
            </IconButton>
            <IconButton accessibilityLabel={`Move ${g.title} down`} onPress={() => onMove(1)} disabled={last}>
              <Ionicons name="arrow-down" size={16} color={last ? ng.faint : ng.ink} />
            </IconButton>
          </View>
        ) : (
          <Pill text={when.text} warm={when.warm} />
        )}
      </View>
      <Text className="mt-0.5 font-inter text-[12px] text-ng-muted" numberOfLines={1}>
        {bits}
        {drop > 0 ? <Text style={{ color: ng.emerald }}>{` · ${formatMoney(drop, false)} cheaper online`}</Text> : null}
        {q.late && g.target_date ? <Text style={{ color: ng.amber }}>{` · wanted ${format(parseISO(g.target_date), 'MMM')}`}</Text> : null}
      </Text>
      {q.covered > 0 && q.covered < g.price ? (
        <View className="mt-2">
          <ProgressBar value={q.covered / g.price} height={4} />
        </View>
      ) : null}
    </Pressable>
  );
}
