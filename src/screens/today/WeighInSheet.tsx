import React, { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';

import { Button, Muted } from '../../components/ui';
import { Field, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { updateFitnessGoal, upsertWeightEntry } from '../../db/repos';
import { dayKey } from '../../journey/engine';

const parseKg = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) && n >= 30 && n <= 300 ? Math.round(n * 10) / 10 : null;
};

/** Today's weight (one per day; logging again replaces it) and the goal it's measured against. */
export function WeighInSheet({
  visible,
  onClose,
  last,
  goal,
}: {
  visible: boolean;
  onClose: () => void;
  last: number | null;
  goal: number | null;
}) {
  const { db, bump } = useDatabase();
  const [weight, setWeight] = useState('');
  const [goalText, setGoalText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [goalOpen, setGoalOpen] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setWeight(last != null ? String(last) : '');
    setGoalText(goal != null ? String(goal) : '');
    setGoalOpen(goal == null);
    setError(null);
  }, [visible, last, goal]);

  const save = async () => {
    const kg = parseKg(weight);
    if (kg == null) return setError('Enter your weight in kg, like 84.5');
    const g = goalText.trim() ? parseKg(goalText) : null;
    if (goalText.trim() && g == null) return setError('Enter the goal in kg, or leave it empty');
    if (!db) return;
    await upsertWeightEntry(db, { day: dayKey(new Date()), weight: kg });
    if (g !== goal) await updateFitnessGoal(db, g);
    bump();
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-2xl text-ng-ink">Weigh in</Text>
      <Muted>Same time each day is best, like after Fajr. Logging again today replaces today's weight.</Muted>
      <Field label="Weight (kg)" value={weight} onChangeText={(t) => (setWeight(t), setError(null))} keyboardType="decimal-pad" placeholder="84.5" autoFocus />
      {goalOpen ? (
        <Field label="Goal (kg)" value={goalText} onChangeText={(t) => (setGoalText(t), setError(null))} keyboardType="decimal-pad" placeholder="Optional" />
      ) : (
        <Pressable accessibilityRole="button" onPress={() => setGoalOpen(true)} hitSlop={6}>
          <Text className="font-inter text-[13px] text-ng-muted">Goal {goal} kg · Change goal</Text>
        </Pressable>
      )}
      {error ? <Text className="font-inter text-[13px] text-ng-danger">{error}</Text> : null}
      <Button label="Save" onPress={() => void save()} />
    </Sheet>
  );
}
