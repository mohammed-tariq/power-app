import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { addMonths, format, parseISO } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { Button, Card, Eyebrow, IconButton, Muted, ProgressBar, Screen, Tag } from '../../components/ui';
import { DateField, Field, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { COOL_OFF_THRESHOLD_AED, getPurchaseGoals, insertPurchaseGoal, type PurchaseGoalWithSaved } from '../../db/moneyRepos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { formatMoney, parseAmount } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { planFor, STATE_LABEL, type GoalState } from '../../utils/savings';

const STATE_COLOR: Record<GoalState, { color: string; bg: string }> = {
  funded: { color: ng.bg, bg: ng.emerald },
  cooling: { color: ng.night, bg: ng.nightBox },
  behind: { color: '#F8C3AB', bg: '#2A1C12' },
  on_track: { color: ng.emerald, bg: ng.emeraldSoft },
  no_date: { color: ng.muted, bg: ng.raised },
  bought: { color: ng.muted, bg: ng.raised },
  dropped: { color: ng.faint, bg: ng.raised },
};

/** Long-term purchases you're saving for: how much, by when, and whether you're on pace. */
export function SavingsGoalsScreen() {
  useMoneyDisplay();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, ready, revision, bump } = useDatabase();
  const [goals, setGoals] = useState<PurchaseGoalWithSaved[]>([]);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    if (db) setGoals(await getPurchaseGoals(db));
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  const active = goals.filter((g) => g.status === 'saving');
  const done = goals.filter((g) => g.status !== 'saving');
  const saved = active.reduce((t, g) => t + g.saved, 0);
  const total = active.reduce((t, g) => t + g.price, 0);
  const monthly = active.reduce((t, g) => t + (planFor(g).perMonth ?? 0), 0);

  return (
    <Screen withNav={false}>
      <StackHeader
        title="Saving for"
        subtitle="Plan big purchases before you make them"
        right={
          <IconButton accessibilityLabel="Add savings goal" onPress={() => setAdding(true)}>
            <Ionicons name="add" size={22} color={ng.ink} />
          </IconButton>
        }
      />

      {active.length ? (
        <Card tone="prayer">
          <Eyebrow className="text-ng-emerald">Total saved</Eyebrow>
          <View className="flex-row items-baseline gap-2">
            <Text className="font-display-bold text-[34px] text-ng-ink">{formatMoney(saved)}</Text>
            <Muted>of {formatMoney(total, false)}</Muted>
          </View>
          <ProgressBar value={total ? saved / total : 0} height={8} />
          {monthly > 0 ? <Muted className="text-xs">Put aside about {formatMoney(Math.ceil(monthly))} a month to stay on plan</Muted> : null}
        </Card>
      ) : (
        <Card>
          <Text className="font-inter-semibold text-[15px] text-ng-ink">Nothing planned yet</Text>
          <Muted className="leading-5">
            Add something you want to buy, like a new phone, a car or Umrah, with the price and when you want it. You’ll see how much
            to put aside each month. Anything over {formatMoney(COOL_OFF_THRESHOLD_AED)} gets a 7-day cooling-off before you buy.
          </Muted>
          <Button label="Add a savings goal" onPress={() => setAdding(true)} />
        </Card>
      )}

      {active.map((g) => (
        <GoalCard key={g.id} goal={g} onPress={() => navigation.navigate('SavingsGoal', { id: g.id })} />
      ))}

      {done.length ? (
        <>
          <Eyebrow className="mt-2 text-ng-muted">Done</Eyebrow>
          {done.map((g) => (
            <GoalCard key={g.id} goal={g} onPress={() => navigation.navigate('SavingsGoal', { id: g.id })} />
          ))}
        </>
      ) : null}

      <AddGoalSheet
        visible={adding}
        onClose={() => setAdding(false)}
        onSave={async (input) => {
          if (!db) return;
          await insertPurchaseGoal(db, input);
          bump();
          setAdding(false);
          showToast(`Saving for ${input.title}`);
        }}
      />
    </Screen>
  );
}

function GoalCard({ goal, onPress }: { goal: PurchaseGoalWithSaved; onPress: () => void }) {
  const p = planFor(goal);
  const c = STATE_COLOR[p.state];
  const faded = goal.status !== 'saving';
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className={`active:opacity-80 ${faded ? 'opacity-60' : ''}`}>
      <Card>
        <View className="flex-row items-start gap-3">
          <View className="flex-1 gap-0.5">
            <Text className="font-inter-semibold text-base text-ng-ink">{goal.title}</Text>
            <Muted className="text-xs">
              {goal.target_date ? `By ${format(parseISO(goal.target_date), 'd MMM yyyy')}` : 'No target date'}
              {p.perMonth && goal.status === 'saving' ? ` · ${formatMoney(Math.ceil(p.perMonth))}/month` : ''}
            </Muted>
          </View>
          <Tag label={STATE_LABEL[p.state]} color={c.color} bg={c.bg} />
        </View>
        <ProgressBar value={p.pct} color={p.state === 'behind' ? '#F08A5D' : ng.emerald} height={6} />
        <View className="flex-row justify-between">
          <Text className="font-inter-medium text-[13px] text-ng-ink">{formatMoney(goal.saved)} saved</Text>
          <Muted className="text-xs">{p.left > 0 ? `${formatMoney(p.left)} to go` : `of ${formatMoney(goal.price)}`}</Muted>
        </View>
      </Card>
    </Pressable>
  );
}

export function AddGoalSheet({
  visible,
  onClose,
  onSave,
  initial,
}: {
  visible: boolean;
  onClose: () => void;
  onSave: (v: { title: string; price: number; target_date: string | null; saved: number; notes: string | null }) => void | Promise<void>;
  initial?: { title: string; price: number; target_date: string | null; notes: string | null };
}) {
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [saved, setSaved] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!visible) return;
    setTitle(initial?.title ?? '');
    setPrice(initial ? String(initial.price) : '');
    setSaved('');
    setDate(initial ? initial.target_date : format(addMonths(new Date(), 6), 'yyyy-MM-dd'));
    setNotes(initial?.notes ?? '');
  }, [visible, initial]);

  const ok = title.trim() && parseAmount(price) > 0;
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">{initial ? 'Edit goal' : 'New savings goal'}</Text>
      <Field label="What do you want to buy?" value={title} onChangeText={setTitle} placeholder="iPhone 17 Pro" autoFocus={!initial} />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Field label="Price (AED)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="5,099" />
        </View>
        {!initial ? (
          <View className="flex-1">
            <Field label="Already saved" value={saved} onChangeText={setSaved} keyboardType="decimal-pad" placeholder="0" />
          </View>
        ) : null}
      </View>
      <DateField label="When do you want to buy it?" value={date} onChange={setDate} minimumDate={new Date()} />
      <Field label="Note or link (optional)" value={notes} onChangeText={setNotes} placeholder="Colour, store, link…" />
      <Button
        label={initial ? 'Save' : 'Start saving'}
        disabled={!ok}
        variant={ok ? 'primary' : 'subtle'}
        className="h-12"
        onPress={() =>
          void onSave({ title: title.trim(), price: parseAmount(price), target_date: date, saved: parseAmount(saved), notes: notes.trim() || null })
        }
      />
    </Sheet>
  );
}
