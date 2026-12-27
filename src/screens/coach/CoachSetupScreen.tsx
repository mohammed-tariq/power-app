import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { format } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { FitbitCard } from '../../components/FitbitCard';
import { Button, Card, Muted, Screen } from '../../components/ui';
import { Field, StackHeader, ToggleRow } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { DEFAULT_PROFILE, getCoachProfile, goalWeight, logWeight, saveCoachProfile, targets, weights, type CoachProfile, type Targets } from '../../coach/data';

const numOrNull = (s: string) => {
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const hmOk = (s: string) => /^\d{1,2}:\d{2}$/.test(s.trim());

/** What the coach knows: body and goal, the usual day, what it may use, and the Fitbit. */
export function CoachSetupScreen() {
  const { db, bump } = useDatabase();
  const navigation = useNavigation();
  const [p, setP] = useState<CoachProfile>(DEFAULT_PROFILE);
  const [form, setForm] = useState<Record<string, string>>({});
  const [weight, setWeight] = useState('');
  const [t, setT] = useState<Targets | null>(null);

  useEffect(() => {
    void (async () => {
      const prof = await getCoachProfile();
      setP(prof);
      setForm({
        heightCm: prof.heightCm ? String(prof.heightCm) : '',
        birthYear: prof.birthYear ? String(prof.birthYear) : '',
        goalWeight: prof.goalWeight ? String(prof.goalWeight) : '',
        goalDate: prof.goalDate ?? '',
        kcalTarget: prof.kcalTarget ? String(prof.kcalTarget) : '',
        wake: prof.wake,
        workStart: prof.workStart,
        workEnd: prof.workEnd,
        bed: prof.bed,
        meals: prof.meals,
        exercise: prof.exercise,
        notes: prof.notes,
      });
      if (db) {
        const w = await weights(db, 60);
        if (w.length) setWeight(String(w[w.length - 1]!.kg));
        setT(await targets(db, prof));
        const g = await goalWeight(db, prof);
        if (g && !prof.goalWeight) setForm((x) => ({ ...x, goalWeight: String(g) }));
      }
    })();
  }, [db]);

  const f = (k: string) => ({ value: form[k] ?? '', onChangeText: (v: string) => setForm((x) => ({ ...x, [k]: v })) });

  const save = async () => {
    for (const k of ['wake', 'workStart', 'workEnd', 'bed']) {
      if (form[k] && !hmOk(form[k]!)) {
        showToast('Times as HH:MM, e.g. 23:00');
        return;
      }
    }
    if (form.goalDate && !/^\d{4}-\d{2}-\d{2}$/.test(form.goalDate)) {
      showToast('Goal date as YYYY-MM-DD, e.g. 2027-05-01');
      return;
    }
    const next: CoachProfile = {
      ...p,
      heightCm: numOrNull(form.heightCm ?? ''),
      birthYear: numOrNull(form.birthYear ?? ''),
      goalWeight: numOrNull(form.goalWeight ?? ''),
      goalDate: form.goalDate?.trim() || null,
      kcalTarget: numOrNull(form.kcalTarget ?? ''),
      wake: form.wake?.trim() || p.wake,
      workStart: form.workStart?.trim() || p.workStart,
      workEnd: form.workEnd?.trim() || p.workEnd,
      bed: form.bed?.trim() || p.bed,
      meals: form.meals ?? '',
      exercise: form.exercise ?? '',
      notes: form.notes ?? '',
    };
    await saveCoachProfile(next);
    const kg = numOrNull(weight);
    if (db && kg) {
      const w = await weights(db, 60);
      if (!w.length || w[w.length - 1]!.kg !== kg || w[w.length - 1]!.day !== format(new Date(), 'yyyy-MM-dd')) await logWeight(db, kg);
    }
    bump();
    showToast('Saved. The coach will use this from now on.');
    navigation.goBack();
  };

  const use = (k: keyof CoachProfile['use']) => ({ value: p.use[k], onChange: (v: boolean) => setP((x) => ({ ...x, use: { ...x.use, [k]: v } })) });

  return (
    <Screen withNav={false}>
      <StackHeader title="Coach settings" subtitle="What the coach knows" />

      <FitbitCard />

      <Card style={{ gap: 10 }}>
        <Text className="font-inter-semibold text-[15px] text-ng-ink">You and your goal</Text>
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Weight now (kg)" keyboardType="decimal-pad" value={weight} onChangeText={setWeight} />
          </View>
          <View className="flex-1">
            <Field label="Height (cm)" keyboardType="number-pad" {...f('heightCm')} />
          </View>
        </View>
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Born (year)" keyboardType="number-pad" {...f('birthYear')} />
          </View>
          <View className="flex-1">
            <Field label="Goal weight (kg)" keyboardType="decimal-pad" {...f('goalWeight')} />
          </View>
        </View>
        <Field label="Goal by (YYYY-MM-DD)" placeholder="2027-05-01" {...f('goalDate')} />
        <Field
          label="Daily calories"
          keyboardType="number-pad"
          placeholder={t?.kcal ? `Automatic: ${t.kcal}` : 'Automatic'}
          hint="Leave empty: about 400 under what your Fitbit says you burn, never below 1,600."
          {...f('kcalTarget')}
        />
      </Card>

      <Card style={{ gap: 10 }}>
        <Text className="font-inter-semibold text-[15px] text-ng-ink">Your usual day</Text>
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Wake up" placeholder="05:30" {...f('wake')} />
          </View>
          <View className="flex-1">
            <Field label="Bed" placeholder="23:00" {...f('bed')} />
          </View>
        </View>
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Field label="Work from" placeholder="10:00" {...f('workStart')} />
          </View>
          <View className="flex-1">
            <Field label="Work until" placeholder="19:00" {...f('workEnd')} />
          </View>
        </View>
        <Field label="Meals" placeholder="8:15, 1:15, 8:45" {...f('meals')} />
        <Field label="Exercise" placeholder="Walk, gym, badminton" {...f('exercise')} />
        <Field label="Anything the coach should know" placeholder="Spine and neck: no heavy lifting yet. Foods I like or avoid…" multiline {...f('notes')} />
      </Card>

      <Card style={{ gap: 4 }}>
        <Text className="font-inter-semibold text-[15px] text-ng-ink">What your coach may use</Text>
        <ToggleRow label="Prayers" hint="Fajr and the other prayers, prayed or missed" {...use('deen')} />
        <ToggleRow label="From your Fitbit" hint="Sleep, workouts, heart, steps, weight" {...use('fitbit')} />
        <ToggleRow label="Food" hint="Meals you send" {...use('food')} />
        <ToggleRow label="Body plan" hint="Your Journey Body level and this week's ticks" {...use('journey')} />
        <ToggleRow label="Spending" hint="Eating out and groceries" {...use('money')} />
        <Muted className="text-[11px]">Whatever you allow here is sent to the AI when it answers. Turn something off and it stops being sent.</Muted>
      </Card>

      <Button label="Save" onPress={() => void save()} />
    </Screen>
  );
}
