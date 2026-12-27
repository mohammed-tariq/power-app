import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { aiErrorMessage } from '../../ai/client';
import { showAlert, showToast } from '../../components/Dialog';
import { Button, Card, IconButton, Muted, Screen } from '../../components/ui';
import { Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { deletePurchaseGoal, reorderPurchaseGoals, updatePurchaseGoal } from '../../db/moneyRepos';
import { insertExpense } from '../../db/repos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { checkPrice, riskIfToday } from '../../services/savingsAdvisor';
import { ng } from '../../theme/nightGarden';
import { formatMoney } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { ordinal, priceCheckOf, readyIfFirst, readyText } from '../../utils/savings';
import { buyHeadline, GoalSheet, IncomeSheet, Pill, useSavings, VERDICT } from './savingsKit';

/** One thing you're saving for: when the AI says to buy it, the price, and what gets it sooner. */
export function SavingsGoalScreen() {
  useMoneyDisplay();
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'SavingsGoal'>>();
  const { db, bump } = useDatabase();
  const s = useSavings();
  const [why, setWhy] = useState(false);
  const [sheet, setSheet] = useState<'menu' | 'edit' | 'income' | null>(null);
  const [pricing, setPricing] = useState(false);

  const goal = s.goals?.find((g) => g.id === params.id) ?? null;
  if (!s.goals || !s.plan) return <Screen withNav={false}>{null}</Screen>;
  if (!goal) {
    return (
      <Screen withNav={false}>
        <TopBar onBack={() => navigation.goBack()} />
        <Muted>This item no longer exists.</Muted>
      </Screen>
    );
  }

  const plan = s.plan;
  const q = plan.queue.find((x) => x.goal.id === goal.id) ?? null;
  const a = s.adviceFor(goal.id);
  const pc = priceCheckOf(goal);
  const hours = s.advice?.hourly ? Math.round(goal.price / s.advice.hourly) : null;
  const first = q && q.place > 1 ? readyIfFirst(plan, goal.id) : null;

  const update = async (patch: Parameters<typeof updatePurchaseGoal>[2]) => {
    if (!db) return;
    await updatePurchaseGoal(db, goal.id, patch);
    bump();
  };

  const findPrice = async () => {
    setPricing(true);
    try {
      const c = await checkPrice(goal.title);
      await update({ price_check: JSON.stringify(c) });
      showToast(c.best ? `Lowest ${formatMoney(c.best)} at ${c.stores[0]!.store}` : 'No UAE price found');
    } catch (e) {
      showToast(aiErrorMessage(e));
    } finally {
      setPricing(false);
    }
  };

  const afford = () => (s.income ? void s.ask() : setSheet('income'));

  const toTop = async () => {
    if (!db || !q) return;
    await reorderPurchaseGoals(db, [goal.id, ...plan.queue.filter((x) => x.goal.id !== goal.id).map((x) => x.goal.id)]);
    bump();
    showToast(`${goal.title} is first in line`);
  };

  const bought = () =>
    showAlert(`Bought ${goal.title}?`, 'It comes out of your savings and is logged as a Shopping expense.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Mark bought',
        onPress: async () => {
          if (!db) return;
          await updatePurchaseGoal(db, goal.id, { status: 'bought' });
          const t = Date.now();
          await insertExpense(db, { title: goal.title, amount: goal.price, category: 'shopping', is_planned: true, date: t, spent_at: t, notes: 'From Saving for' });
          bump();
          showToast('Enjoy it!');
        },
      },
    ]);

  const remove = () =>
    showAlert(`Delete ${goal.title}?`, 'Money you saved stays in your savings.', [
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

  const verdict = a ? VERDICT[a.verdict] : null;

  return (
    <Screen withNav={false}>
      <TopBar onBack={() => navigation.goBack()} onMenu={() => setSheet('menu')} />

      <View className="gap-1">
        <Text className="font-display-bold text-[26px] leading-8 text-ng-ink">{goal.title}</Text>
        <View className="flex-row flex-wrap items-baseline gap-x-2">
          <Text className="font-inter-medium text-[16px] text-ng-ink">{goal.price > 0 ? formatMoney(goal.price) : 'No price yet'}</Text>
          {hours && goal.price > 0 ? <Muted className="text-[12.5px]">≈ {hours} hours of your work</Muted> : null}
        </View>
        {q ? (
          <Muted className="text-[12.5px]">
            {ordinal(q.place)} in line{goal.need != null ? ` · ${goal.need ? 'need' : 'want'}` : ''}
            {goal.timing === 'date' && goal.target_date ? ` · wanted by ${format(parseISO(goal.target_date), 'MMM yyyy')}` : ''}
          </Muted>
        ) : null}
      </View>

      {q ? (
        <Card style={{ gap: 6, borderColor: verdict?.warm ? ng.amberLine : ng.emeraldLine }}>
          <View className="flex-row items-center justify-between">
            <Text className="font-inter-semibold text-[12px] text-ng-emerald">✦ AI says</Text>
            {s.thinking ? <ActivityIndicator size="small" color={ng.emerald} /> : verdict ? <Pill text={verdict.label} warm={verdict.warm} /> : null}
          </View>
          <Text className="font-display-bold text-[24px] text-ng-ink">{buyHeadline(q, a)}</Text>
          {a?.headline ? <Text className="font-inter text-[14px] leading-5 text-ng-ink">{a.headline}</Text> : null}
          {!a && !s.thinking ? <Muted className="text-[13px]">Tap “Can I afford it?” for the AI's view.</Muted> : null}
          {s.advice && s.advice.liquid > 0 && goal.price > 0 ? <Meter value={riskIfToday(goal.price, s.advice.liquid, s.advice.cushion)} /> : null}
          {a?.reasons.length ? (
            <Pressable accessibilityRole="button" onPress={() => setWhy(!why)} hitSlop={6} className="pt-1">
              <Text className="font-inter-semibold text-[12.5px] text-ng-emerald">{why ? 'Hide why' : 'See why'}</Text>
            </Pressable>
          ) : null}
          {why && a ? (
            <View className="gap-1.5">
              {a.reasons.map((r) => (
                <Text key={r} className="font-inter text-[13px] leading-[19px] text-ng-muted">
                  • {r}
                </Text>
              ))}
              {a.tip ? <Text className="font-inter text-[13px] leading-[19px] text-ng-emerald">{a.tip}</Text> : null}
            </View>
          ) : null}
        </Card>
      ) : null}

      {goal.status === 'saving' ? (
        <View className="flex-row gap-2.5">
          <Action
            title="Check price"
            sub={pricing ? 'Searching…' : pc?.best ? `Lowest ${formatMoney(pc.best, false)} · ${format(pc.at, 'd MMM')}` : 'Best UAE price'}
            busy={pricing}
            onPress={() => void findPrice()}
          />
          <Action title="Can I afford it?" sub={s.thinking ? 'Thinking…' : 'Check with AI'} busy={s.thinking} onPress={afford} />
        </View>
      ) : null}

      {pc?.stores.length ? (
        <View className="gap-1.5">
          {pc.stores.slice(0, 3).map((st, k) => (
            <View key={st.store} className="flex-row justify-between">
              <Text className="font-inter text-[13.5px]" style={{ color: k === 0 ? ng.ink : ng.muted }}>
                {st.store}
              </Text>
              <Text className="font-inter-medium text-[13.5px]" style={{ color: k === 0 ? ng.emerald : ng.muted }}>
                {formatMoney(st.price, false)}
              </Text>
            </View>
          ))}
          {pc.best && pc.best < goal.price ? (
            <Pressable accessibilityRole="button" onPress={() => void update({ price: pc.best! })} hitSlop={6}>
              <Text className="font-inter-semibold text-[13px] text-ng-emerald">Use {formatMoney(pc.best)}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {q && (a?.tradeIn || first) ? (
        <Card style={{ gap: 10 }}>
          <Muted className="text-xs">Get it sooner</Muted>
          {a?.tradeIn ? (
            <View className="flex-row justify-between">
              <Text className="flex-1 font-inter text-[14px] text-ng-ink">Trade in {a.tradeIn.what}</Text>
              <Text className="font-inter-medium text-[13.5px] text-ng-emerald">≈ {formatMoney(a.tradeIn.aed, false)}</Text>
            </View>
          ) : null}
          {first && first !== q.ready ? (
            <Pressable accessibilityRole="button" onPress={() => void toTop()} className="flex-row justify-between active:opacity-70">
              <Text className="font-inter text-[14px] text-ng-ink">Move to the top</Text>
              <Text className="font-inter-medium text-[13.5px] text-ng-emerald">{readyText(first)} →</Text>
            </Pressable>
          ) : null}
        </Card>
      ) : null}


      {goal.status === 'saving' && q ? <Button label="I bought it" className="h-12" onPress={bought} /> : null}
      {goal.status === 'saving' && !q ? <Button label="Add to the plan" className="h-12" onPress={() => setSheet('edit')} /> : null}
      {goal.status !== 'saving' ? (
        <Card>
          <Text className="font-inter text-[14px] text-ng-ink">
            {goal.status === 'bought' ? `Bought${goal.bought_at ? ` on ${format(goal.bought_at, 'd MMM yyyy')}` : ''}` : 'Dropped'}
          </Text>
          {goal.status === 'dropped' ? <Button label="Start saving again" variant="subtle" onPress={() => void update({ status: 'saving' })} /> : null}
        </Card>
      ) : null}

      <Sheet visible={sheet === 'menu'} onClose={() => setSheet(null)}>
        <MenuRow icon="create-outline" label="Edit" onPress={() => setSheet('edit')} />
        {goal.status === 'saving' ? (
          <MenuRow
            icon={goal.timing === 'someday' ? 'play-outline' : 'pause-outline'}
            label={goal.timing === 'someday' ? 'Back into the plan' : 'Move to someday'}
            onPress={() => {
              setSheet(null);
              void update({ timing: goal.timing === 'someday' ? 'asap' : 'someday' });
            }}
          />
        ) : null}
        {goal.status === 'saving' ? (
          <MenuRow
            icon="close-circle-outline"
            label="Drop it"
            onPress={() => {
              setSheet(null);
              void update({ status: 'dropped' });
            }}
          />
        ) : null}
        <MenuRow
          icon="trash-outline"
          label="Delete"
          danger
          onPress={() => {
            setSheet(null);
            remove();
          }}
        />
      </Sheet>
      <GoalSheet
        visible={sheet === 'edit'}
        onClose={() => setSheet(null)}
        plan={plan}
        initial={{
          title: goal.title,
          price: goal.price,
          timing: goal.timing,
          target_date: goal.target_date,
          need: goal.need == null ? null : !!goal.need,
          notes: goal.notes,
          price_check: pc,
        }}
        onSave={async (d) => {
          await update({
            title: d.title,
            price: d.price,
            timing: d.timing,
            target_date: d.target_date,
            need: d.need == null ? null : d.need ? 1 : 0,
            notes: d.notes,
            price_check: d.price_check ? JSON.stringify(d.price_check) : goal.price_check,
          });
          setSheet(null);
        }}
      />
      <IncomeSheet visible={sheet === 'income'} onClose={() => setSheet(null)} onSaved={() => void s.reload()} />
    </Screen>
  );
}

function TopBar({ onBack, onMenu }: { onBack: () => void; onMenu?: () => void }) {
  return (
    <View className="flex-row items-center justify-between">
      <IconButton accessibilityLabel="Back" onPress={onBack}>
        <Ionicons name="chevron-back" size={20} color={ng.ink} />
      </IconButton>
      {onMenu ? (
        <IconButton accessibilityLabel="More options" onPress={onMenu}>
          <Ionicons name="ellipsis-horizontal" size={20} color={ng.ink} />
        </IconButton>
      ) : null}
    </View>
  );
}

/** "If you bought it today": easy, tight (into the 3-month cushion) or risky. */
function Meter({ value }: { value: number }) {
  return (
    <View className="gap-1 pt-2">
      <Muted className="text-[11.5px]">If you bought it today</Muted>
      <View className="h-[6px] flex-row overflow-hidden rounded-full">
        <View style={{ flex: 55, backgroundColor: ng.emerald }} />
        <View style={{ flex: 25, backgroundColor: ng.amber }} />
        <View style={{ flex: 20, backgroundColor: ng.danger }} />
      </View>
      <View style={{ marginLeft: `${Math.round(value * 100)}%`, marginTop: -10 }} className="h-[14px] w-[3px] -translate-x-[1px] rounded-full bg-ng-ink" />
      <View className="flex-row justify-between">
        <Muted className="text-[10.5px]">Easy</Muted>
        <Muted className="text-[10.5px]">Tight</Muted>
        <Muted className="text-[10.5px]">Risky</Muted>
      </View>
    </View>
  );
}

function Action({ title, sub, busy, onPress }: { title: string; sub: string; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={busy}
      className="flex-1 gap-0.5 rounded-2xl border border-ng-emerald-line bg-ng-card px-3.5 py-3 active:opacity-70"
    >
      <Text className="font-inter-semibold text-[14px] text-ng-emerald">{title}</Text>
      <Text className="font-inter text-[11.5px] text-ng-muted" numberOfLines={1}>
        {sub}
      </Text>
    </Pressable>
  );
}

function MenuRow({ icon, label, onPress, danger }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="flex-row items-center gap-3 py-3 active:opacity-70">
      <Ionicons name={icon} size={20} color={danger ? ng.danger : ng.ink} />
      <Text className="font-inter text-[15px]" style={{ color: danger ? ng.danger : ng.ink }}>
        {label}
      </Text>
    </Pressable>
  );
}
