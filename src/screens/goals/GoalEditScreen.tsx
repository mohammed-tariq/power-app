import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDatabase } from '../../context/DatabaseContext';
import { deleteGoal, getGoal, insertGoal, updateGoal } from '../../db/repos';
import type { GoalHorizon } from '../../db/types';
import { GOAL_HORIZON_LABEL } from '../../utils/goalHorizon';
import type { GoalsTasksStackParamList } from '../../navigation/RootNavigator';
import { showAlert } from '../../components/Dialog';

type Route = RouteProp<GoalsTasksStackParamList, 'GoalEdit'>;

const horizons: { key: GoalHorizon; label: string }[] = [
  { key: 'one_month', label: GOAL_HORIZON_LABEL.one_month },
  { key: 'three_month', label: GOAL_HORIZON_LABEL.three_month },
  { key: 'six_month', label: GOAL_HORIZON_LABEL.six_month },
  { key: 'one_year', label: GOAL_HORIZON_LABEL.one_year },
];

export function GoalEditScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<Route>();
  const { db, bump } = useDatabase();
  const goalId = route.params?.goalId;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [horizon, setHorizon] = useState<GoalHorizon>('one_month');
  const [progress, setProgress] = useState('0');

  const load = useCallback(async () => {
    if (!db || !goalId) return;
    const row = await getGoal(db, goalId);
    if (row) {
      setTitle(row.title);
      setDescription(row.description ?? '');
      setHorizon(row.horizon as GoalHorizon);
      setProgress(String(row.progress));
    }
  }, [db, goalId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!db || !title.trim()) {
      showAlert('Missing title', 'Please enter a goal title.');
      return;
    }
    const p = Math.min(100, Math.max(0, parseInt(progress, 10) || 0));
    if (goalId) {
      await updateGoal(db, goalId, {
        title: title.trim(),
        description: description.trim() || null,
        horizon,
        progress: p,
      });
    } else {
      await insertGoal(db, {
        title: title.trim(),
        description: description.trim() || null,
        horizon,
        progress: p,
      });
    }
    bump();
    navigation.goBack();
  };

  const remove = () => {
    if (!db || !goalId) return;
    showAlert('Delete goal?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteGoal(db, goalId);
          bump();
          navigation.goBack();
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-between border-b border-ink-faint/15 px-4 py-3">
        <Pressable onPress={() => navigation.goBack()} hitSlop={12}>
          <Text className="text-base text-accent-dark">Cancel</Text>
        </Pressable>
        <Text className="text-lg font-semibold text-ink">
          {goalId ? 'Edit goal' : 'New goal'}
        </Text>
        <Pressable onPress={save} hitSlop={12}>
          <Text className="text-base font-semibold text-accent-dark">Save</Text>
        </Pressable>
      </View>

      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text className="mb-2 mt-4 text-xs font-semibold uppercase text-ink-muted">Title</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="Goal headline"
          placeholderTextColor="#9AA8A1"
          className="rounded-2xl border border-ink-faint/25 bg-white px-4 py-3 text-base text-ink"
        />

        <Text className="mb-2 mt-5 text-xs font-semibold uppercase text-ink-muted">
          Complete by
        </Text>
        <Text className="mb-2 text-[13px] leading-5 text-ink-muted">
          From the day you create this goal — end of that period.
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {horizons.map((h) => (
            <Pressable
              key={h.key}
              onPress={() => setHorizon(h.key)}
              className={`rounded-full px-4 py-2 ${
                horizon === h.key ? 'bg-accent' : 'border border-ink-faint/25 bg-white'
              }`}
            >
              <Text
                className={`text-sm font-medium ${
                  horizon === h.key ? 'text-white' : 'text-ink-muted'
                }`}
              >
                {h.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text className="mb-2 mt-5 text-xs font-semibold uppercase text-ink-muted">
          Description
        </Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder="Why this matters, success criteria…"
          placeholderTextColor="#9AA8A1"
          multiline
          className="min-h-[120px] rounded-2xl border border-ink-faint/25 bg-white px-4 py-3 text-base text-ink"
          textAlignVertical="top"
        />

        <Text className="mb-2 mt-5 text-xs font-semibold uppercase text-ink-muted">
          Progress (0–100)
        </Text>
        <TextInput
          value={progress}
          onChangeText={setProgress}
          keyboardType="number-pad"
          placeholder="0"
          placeholderTextColor="#9AA8A1"
          className="rounded-2xl border border-ink-faint/25 bg-white px-4 py-3 text-base text-ink"
        />

        {goalId ? (
          <Pressable
            onPress={remove}
            className="mt-10 items-center rounded-2xl border border-danger-soft bg-danger-soft py-4 active:opacity-80"
          >
            <Text className="font-semibold text-danger">Delete goal</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}
