import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { format } from 'date-fns';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import {
  getFitnessProfile,
  getLatestWeight,
  getWeightEntries,
  getWeightForDay,
  updateFitnessGoal,
  upsertWeightEntry,
} from '../../db/repos';
import type { WeightEntryRow } from '../../db/types';

export function FitnessScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { db, ready, revision, bump } = useDatabase();
  const { isDark } = useTheme();
  const [goal, setGoal] = useState('');
  const [todayInput, setTodayInput] = useState('');
  const [history, setHistory] = useState<WeightEntryRow[]>([]);
  const [latest, setLatest] = useState<WeightEntryRow | null>(null);

  const todayKey = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const refresh = useCallback(async () => {
    if (!db) return;
    const profile = await getFitnessProfile(db);
    setGoal(profile.goal_weight != null ? String(profile.goal_weight) : '');
    setHistory(await getWeightEntries(db, 60));
    setLatest(await getLatestWeight(db));
    const todayRow = await getWeightForDay(db, todayKey);
    setTodayInput(todayRow ? String(todayRow.weight) : '');
  }, [db, todayKey]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  const saveGoal = async () => {
    if (!db) return;
    const g = parseFloat(goal);
    await updateFitnessGoal(db, Number.isNaN(g) ? null : g);
    bump();
  };

  const saveToday = async () => {
    const w = parseFloat(todayInput);
    if (Number.isNaN(w)) return;
    if (!db) return;
    await upsertWeightEntry(db, { day: todayKey, weight: w });
    bump();
  };

  const goalNum = parseFloat(goal);
  const latestWeight = latest?.weight;
  const delta =
    !Number.isNaN(goalNum) && latestWeight != null ? latestWeight - goalNum : null;

  const ink = isDark ? 'text-dink' : 'text-ink';
  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const card = isDark ? 'border-dink-muted/30 bg-dsurface-card' : 'border-ink-faint/20 bg-white';
  const input = `${isDark ? 'border-dink-muted/40 bg-dsurface text-dink' : 'border-ink-faint/30 bg-white text-ink'} rounded-xl border px-3 py-2 text-base`;

  return (
    <View className={`flex-1 ${isDark ? 'bg-dsurface' : 'bg-surface'}`} style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center gap-2 px-2 pb-3">
        <Pressable onPress={() => navigation.goBack()} className="p-2" hitSlop={8}>
          <Ionicons name="chevron-back" size={28} color={isDark ? '#F3F2EE' : '#1C1B19'} />
        </Pressable>
        <Text className={`text-xl font-semibold ${ink}`}>Fitness</Text>
      </View>

      <FlatList
        data={history}
        keyExtractor={(h) => h.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32, gap: 12 }}
        ListHeaderComponent={
          <View className="gap-4 pb-2">
            <View className={`rounded-3xl border p-4 ${card}`}>
              <Text className={`text-xs font-semibold uppercase ${muted}`}>Progress vs goal</Text>
              <Text className={`mt-2 text-3xl font-bold ${ink}`}>
                {latestWeight != null ? `${latestWeight.toFixed(1)} kg` : '—'}
              </Text>
              {!Number.isNaN(goalNum) && latestWeight != null ? (
                <Text className={`mt-2 text-sm ${muted}`}>
                  Goal {goalNum.toFixed(1)} kg
                  {delta != null ? (
                    <Text>
                      {' '}
                      · {delta > 0 ? '+' : ''}
                      {delta.toFixed(1)} kg vs goal
                    </Text>
                  ) : null}
                </Text>
              ) : (
                <Text className={`mt-2 text-sm ${muted}`}>Log weight and set a goal below.</Text>
              )}
            </View>

            <View className={`rounded-3xl border p-4 ${card}`}>
              <Text className={`text-sm font-semibold ${ink}`}>Goal weight (kg)</Text>
              <TextInput
                className={`${input} mt-2`}
                placeholder="e.g. 72"
                placeholderTextColor={isDark ? '#6B6560' : '#A39E97'}
                keyboardType="decimal-pad"
                value={goal}
                onChangeText={setGoal}
                onEndEditing={() => void saveGoal()}
              />
              <Pressable
                onPress={() => void saveGoal()}
                className="mt-3 items-center rounded-2xl bg-accent py-2 active:opacity-90"
              >
                <Text className="font-semibold text-white">Save goal</Text>
              </Pressable>
            </View>

            <View className={`rounded-3xl border p-4 ${card}`}>
              <Text className={`text-sm font-semibold ${ink}`}>Today ({todayKey})</Text>
              <TextInput
                className={`${input} mt-2`}
                placeholder="Weight today"
                placeholderTextColor={isDark ? '#6B6560' : '#A39E97'}
                keyboardType="decimal-pad"
                value={todayInput}
                onChangeText={setTodayInput}
              />
              <Pressable
                onPress={() => void saveToday()}
                className="mt-3 items-center rounded-2xl bg-accent py-2 active:opacity-90"
              >
                <Text className="font-semibold text-white">Log today</Text>
              </Pressable>
            </View>

            <Text className={`text-sm font-semibold ${muted}`}>Recent entries</Text>
          </View>
        }
        ListEmptyComponent={
          <Text className={`${muted} text-center`}>No weight entries yet.</Text>
        }
        renderItem={({ item }) => (
          <View className={`flex-row items-center justify-between rounded-2xl border px-4 py-3 ${card}`}>
            <Text className={muted}>{item.day}</Text>
            <Text className={`text-base font-semibold ${ink}`}>{item.weight.toFixed(1)} kg</Text>
          </View>
        )}
      />
    </View>
  );
}
