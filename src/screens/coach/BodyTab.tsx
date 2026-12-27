import React, { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { FitbitCard } from '../../components/FitbitCard';
import { Button, Card, Muted } from '../../components/ui';
import { Field, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { addTargetTap, setMilestoneDone } from '../../db/journeyRepos';
import { getCoachProfile, goalWeight, logWeight, weights, type WeightPoint } from '../../coach/data';
import { needOf, targetTaps, weekKey, weekTargets } from '../../journey/engine';
import { useJourney } from '../../journey/useJourney';
import { Counter } from '../journey/LevelTodos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Coach › Body: the Fitbit, this week's Body targets from Journey, weight, and the Body to-dos. */
export function BodyTab() {
  const navigation = useNavigation<Nav>();
  const { db, bump } = useDatabase();
  const { journey } = useJourney();
  const [w, setW] = useState<WeightPoint[]>([]);
  const [goal, setGoal] = useState<number | null>(null);
  const [weighing, setWeighing] = useState(false);
  const [kg, setKg] = useState('');

  const loadWeight = useCallback(async () => {
    if (!db) return;
    setW(await weights(db, 90));
    setGoal(await goalWeight(db, await getCoachProfile()));
  }, [db]);
  useFocusEffect(
    useCallback(() => {
      void loadWeight();
    }, [loadWeight]),
  );

  const body = journey?.states.find((s) => s.area.area === 'body');
  const level = journey?.level.level ?? 1;
  const week = journey ? weekKey(journey.today) : '';
  const taps = targetTaps(journey?.data.weeks.find((x) => x.area === 'body' && x.week === week));
  const counters = body ? weekTargets(needOf(body.line)).map((t) => ({ t, n: taps[t.key] ?? 0 })) : [];
  const todos = journey ? journey.level.open.filter((m) => m.area === 'body') : [];

  const tap = async (key: string, delta: number) => {
    if (!db || !journey) return;
    await addTargetTap(db, 'body', week, key, delta, journey.today);
    bump();
  };
  const tick = async (id: string) => {
    if (!db) return;
    await setMilestoneDone(db, id, true);
    bump();
  };
  const saveWeight = async () => {
    const n = Number(kg.replace(',', '.'));
    if (!db || !(n > 25 && n < 300)) return;
    await logWeight(db, Math.round(n * 10) / 10);
    setWeighing(false);
    setKg('');
    bump();
    void loadWeight();
  };

  const last = w[w.length - 1];
  const monthAgo = w.find((p) => p.day >= format(new Date(Date.now() - 30 * 864e5), 'yyyy-MM-dd'));
  const change = last && monthAgo && monthAgo !== last ? Math.round((last.kg - monthAgo.kg) * 10) / 10 : null;

  return (
    <>
      <FitbitCard />

      {body ? (
        <Card style={{ gap: 4 }}>
          <View className="flex-row items-center justify-between">
            <Muted className="text-xs uppercase tracking-[1px]">Body · Level {level} this week</Muted>
            <Pressable accessibilityRole="button" onPress={() => navigation.navigate('JourneyArea', { area: 'body' })} hitSlop={8}>
              <Text className="font-inter-medium text-[13px] text-ng-emerald">Ladder ›</Text>
            </Pressable>
          </View>
          <Text className="font-inter text-[14px] text-ng-ink">{body.lineText}</Text>
          {counters.map((c, k) => (
            <Counter key={c.t.key || k} area="body" label={c.t.label || 'This week'} n={c.n} count={c.t.count} first={k === 0} onTap={(d) => void tap(c.t.key, d)} />
          ))}
          <Muted className="text-[11.5px]">Sleep, steps and workouts tick themselves from the Fitbit.</Muted>
        </Card>
      ) : null}

      <Card style={{ gap: 4 }}>
        <View className="flex-row items-center justify-between">
          <Muted className="text-xs uppercase tracking-[1px]">Weight</Muted>
          <Pressable accessibilityRole="button" onPress={() => setWeighing(true)} hitSlop={8}>
            <Text className="font-inter-medium text-[13px] text-ng-emerald">+ Log</Text>
          </Pressable>
        </View>
        <View className="flex-row items-baseline justify-between">
          <Text className="font-display text-[24px] text-ng-ink">{last ? `${last.kg} kg` : '—'}</Text>
          <Muted>
            {[goal ? `goal ${goal}` : null, change != null ? `${change > 0 ? '+' : ''}${change} this month` : null].filter(Boolean).join(' · ') || 'Log a weigh-in to start'}
          </Muted>
        </View>
        {last ? <Muted className="text-[11.5px]">Last weighed {format(parseISO(last.day), 'EEE d MMM')}</Muted> : null}
      </Card>

      {todos.length ? (
        <Card style={{ gap: 2 }}>
          <Muted className="text-xs uppercase tracking-[1px]">To do</Muted>
          {todos.map((m, k) => (
            <Pressable
              key={m.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: false }}
              onPress={() => void tick(m.id)}
              className="flex-row items-start gap-2.5 py-2"
              style={{ borderTopWidth: k ? 1 : 0, borderTopColor: ng.line }}
            >
              <Ionicons name="square-outline" size={20} color={ng.muted} />
              <Text className="min-w-0 flex-1 font-inter text-[14px] text-ng-ink">{m.text}</Text>
            </Pressable>
          ))}
        </Card>
      ) : null}

      <Sheet visible={weighing} onClose={() => setWeighing(false)}>
        <Text className="font-display text-[20px] text-ng-ink">Log weight</Text>
        <Field label="Kilograms" value={kg} onChangeText={setKg} keyboardType="decimal-pad" placeholder={last ? String(last.kg) : '78.0'} autoFocus />
        <Button label="Save" onPress={() => void saveWeight()} />
      </Sheet>
    </>
  );
}
