import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { showAlert, showToast } from '../../components/Dialog';
import { Button, Card, Chip, Eyebrow, IconButton, Muted, ProgressRing, Screen } from '../../components/ui';
import { Field, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import {
  addContribution,
  deletePurchaseGoal,
  getContributions,
  getPurchaseGoals,
  updatePurchaseGoal,
  type ContributionRow,
  type PurchaseGoalWithSaved,
} from '../../db/moneyRepos';
import { insertExpense } from '../../db/repos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { formatMoney, parseAmount } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { planFor, STATE_LABEL } from '../../utils/savings';
import { AddGoalSheet } from './SavingsGoalsScreen';

/** One savings goal: progress, monthly pace, deposits, cooling-off and "bought it". */
export function SavingsGoalScreen() {
  useMoneyDisplay();
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'SavingsGoal'>>();
  const { db, ready, revision, bump } = useDatabase();
  const [goal, setGoal] = useState<PurchaseGoalWithSaved | null>(null);
  const [history, setHistory] = useState<ContributionRow[]>([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');

  const load = useCallback(async () => {
    if (!db) return;
    const all = await getPurchaseGoals(db);
    setGoal(all.find((g) => g.id === params.id) ?? null);
    setHistory(await getContributions(db, params.id));
  }, [db, params.id]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  if (!goal) {
    return (
      <Screen withNav={false}>
        <StackHeader title="Savings goal" />
        <Muted>This goal no longer exists.</Muted>
      </Screen>
    );
  }

  const p = planFor(goal);
  const saving = goal.status === 'saving';
  const quick = [100, 250, 500, 1000].filter((n) => n <= Math.max(100, p.left));

  const deposit = async (n: number) => {
    if (!db || n <= 0) return;
    await addContribution(db, goal.id, n);
    bump();
    setAdding(false);
    setAmount('');
    showToast(`${formatMoney(n)} added`);
  };

  const bought = () =>
    showAlert(`Bought ${goal.title}?`, 'This also logs the purchase as a Shopping expense.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Mark bought',
        onPress: async () => {
          if (!db) return;
          await updatePurchaseGoal(db, goal.id, { status: 'bought' });
          const t = Date.now();
          await insertExpense(db, { title: goal.title, amount: goal.price, category: 'shopping', is_planned: true, date: t, spent_at: t, notes: 'From savings goal' });
          bump();
          showToast('Congratulations!');
        },
      },
    ]);

  const remove = () =>
    showAlert('Delete this goal?', 'Its deposits are deleted too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await deletePurchaseGoal(db, goal.id);
          bump();
          navigation.goBack();
        },
      },
    ]);

  return (
    <Screen withNav={false}>
      <StackHeader
        title={goal.title}
        subtitle={STATE_LABEL[p.state]}
        right={
          <IconButton accessibilityLabel="Edit goal" onPress={() => setEditing(true)}>
            <Ionicons name="create-outline" size={19} color={ng.ink} />
          </IconButton>
        }
      />

      <Card tone="prayer" style={{ alignItems: 'center' }}>
        <ProgressRing size={148} stroke={12} value={p.pct} color={p.state === 'behind' ? '#F08A5D' : ng.emerald}>
          <Text numberOfLines={1} adjustsFontSizeToFit className="px-3 font-display-bold text-[26px] text-ng-ink">
            {formatMoney(goal.saved, false)}
          </Text>
          <Muted className="text-xs">saved</Muted>
        </ProgressRing>
        <Text className="font-display text-xl text-ng-ink">
          {formatMoney(goal.saved)} <Text className="font-inter text-sm text-ng-muted">of {formatMoney(goal.price, false)}</Text>
        </Text>
        {saving ? (
          <Muted className="text-center leading-5">
            {p.left <= 0
              ? p.state === 'cooling'
                ? `Fully saved. Cooling off until ${format(parseISO(goal.cool_off_until!), 'EEE d MMM')}: still want it then? Go for it.`
                : 'Fully saved. Buy it when you’re ready.'
              : goal.target_date
                ? `${formatMoney(p.left)} to go · ${p.daysLeft! >= 0 ? `${p.daysLeft} days left` : `${-p.daysLeft!} days past target`}${
                    p.perMonth ? ` · ${formatMoney(Math.ceil(p.perMonth))} a month` : ''
                  }`
                : `${formatMoney(p.left)} to go. Add a target date to see your monthly amount.`}
          </Muted>
        ) : (
          <Muted>{goal.status === 'bought' ? `Bought ${goal.bought_at ? format(new Date(goal.bought_at), 'd MMM yyyy') : ''}` : 'Dropped'}</Muted>
        )}
      </Card>

      {p.state === 'behind' && saving ? (
        <Card className="border-[#5A3A28]">
          <Eyebrow className="text-[#F4A27E]">Behind plan</Eyebrow>
          <Text className="font-inter text-[14px] leading-5 text-ng-ink">
            You’d have {formatMoney(Math.round(p.behindBy))} more by now on a steady plan. Add it now, push the date back, or skip one
            takeaway a week.
          </Text>
          <View className="flex-row gap-2">
            <Button label={`Add ${formatMoney(Math.ceil(p.behindBy / 50) * 50)}`} size="sm" className="flex-1" onPress={() => void deposit(Math.ceil(p.behindBy / 50) * 50)} />
            <Button label="Change date" size="sm" variant="subtle" className="flex-1" onPress={() => setEditing(true)} />
          </View>
        </Card>
      ) : null}

      {saving ? (
        <View className="flex-row gap-2">
          <Button label="Add money" className="h-12 flex-1" onPress={() => setAdding(true)} />
          {p.left <= 0 ? <Button label="I bought it" variant="amber" className="h-12 flex-1" onPress={bought} /> : null}
        </View>
      ) : null}

      {goal.link || goal.notes ? (
        <Card>
          <Eyebrow className="text-ng-emerald">Notes</Eyebrow>
          {goal.notes ? <Text className="font-inter text-[14px] text-ng-ink">{goal.notes}</Text> : null}
          {goal.link ? <Button label="Open link" size="sm" variant="subtle" onPress={() => void Linking.openURL(goal.link!)} /> : null}
        </Card>
      ) : null}

      <Card>
        <Eyebrow className="text-ng-emerald">Deposits</Eyebrow>
        {history.length ? (
          history.map((h) => (
            <View key={h.id} className="flex-row items-center justify-between">
              <View>
                <Text className="font-inter-medium text-[14px] text-ng-ink">{formatMoney(h.amount)}</Text>
                {h.note ? <Muted className="text-xs">{h.note}</Muted> : null}
              </View>
              <Muted className="text-xs">{format(new Date(h.at), 'd MMM yyyy')}</Muted>
            </View>
          ))
        ) : (
          <Muted>No deposits yet.</Muted>
        )}
      </Card>

      <View className="flex-row gap-2">
        {saving ? (
          <Button
            label="Drop goal"
            variant="subtle"
            className="flex-1"
            onPress={async () => {
              if (!db) return;
              await updatePurchaseGoal(db, goal.id, { status: 'dropped' });
              bump();
              showToast('Goal dropped. Money saved stays yours.');
            }}
          />
        ) : (
          <Button
            label="Start saving again"
            variant="subtle"
            className="flex-1"
            onPress={async () => {
              if (!db) return;
              await updatePurchaseGoal(db, goal.id, { status: 'saving' });
              bump();
            }}
          />
        )}
        <Button label="Delete" variant="subtle" className="flex-1" onPress={remove} />
      </View>

      <Sheet visible={adding} onClose={() => setAdding(false)}>
        <Text className="font-display text-xl text-ng-ink">Add to {goal.title}</Text>
        <View className="flex-row flex-wrap gap-2">
          {quick.map((n) => (
            <Chip key={n} label={formatMoney(n)} onPress={() => void deposit(n)} />
          ))}
          {p.left > 0 ? <Chip label={`All ${formatMoney(p.left)}`} onPress={() => void deposit(p.left)} /> : null}
        </View>
        <Field label="Other amount (AED)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
        <Button label="Add" disabled={parseAmount(amount) <= 0} className="h-12" onPress={() => void deposit(parseAmount(amount))} />
      </Sheet>

      <AddGoalSheet
        visible={editing}
        initial={{ title: goal.title, price: goal.price, target_date: goal.target_date, notes: goal.notes }}
        onClose={() => setEditing(false)}
        onSave={async (v) => {
          if (!db) return;
          await updatePurchaseGoal(db, goal.id, { title: v.title, price: v.price, target_date: v.target_date, notes: v.notes });
          bump();
          setEditing(false);
        }}
      />
    </Screen>
  );
}
