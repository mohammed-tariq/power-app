import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { format } from 'date-fns';

import { useDatabase } from '../../context/DatabaseContext';
import { getGoals } from '../../db/repos';
import type { GoalRow } from '../../db/types';
import { GOAL_HORIZON_LABEL } from '../../utils/goalHorizon';
import type { GoalsTasksStackParamList } from '../../navigation/RootNavigator';

type Nav = NativeStackNavigationProp<GoalsTasksStackParamList>;

export function GoalsScreen({ embedded = false }: { embedded?: boolean }) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const { db, ready, revision } = useDatabase();
  const [goals, setGoals] = useState<GoalRow[]>([]);

  const refresh = useCallback(async () => {
    if (!db) return;
    setGoals(await getGoals(db));
  }, [db]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  const openNewGoal = () => navigation.navigate('GoalEdit', {});

  return (
    <View
      className="flex-1 bg-surface dark:bg-dsurface"
      style={{ paddingTop: embedded ? 0 : insets.top + 8 }}
    >
      {embedded ? (
        <View className="px-5 pb-2">
          <Text className="text-xs leading-5 text-ink-muted dark:text-dink-muted">
            Tap a goal for details · use the button below to add one
          </Text>
        </View>
      ) : (
        <View className="px-5 pb-3">
          <Text className="text-2xl font-semibold text-ink dark:text-dink">Goals</Text>
          <Text className="mt-1 text-sm text-ink-muted dark:text-dink-muted">
            Complete by 1, 3, 6, or 12 months from start
          </Text>
        </View>
      )}

      <FlatList
        data={goals}
        keyExtractor={(g) => g.id}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: 12,
          paddingTop: 4,
          gap: 10,
          flexGrow: 1,
        }}
        ListEmptyComponent={
          <Text className="mt-10 px-2 text-center text-ink-muted dark:text-dink-muted">
            No goals yet — use &ldquo;New goal&rdquo; below.
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => navigation.navigate('GoalDetail', { goalId: item.id })}
            className="rounded-2xl border border-ink-faint/20 bg-white p-4 active:bg-surface-muted dark:border-dink-muted/30 dark:bg-dsurface-card dark:active:bg-dsurface-muted"
          >
            <View className="flex-row items-start justify-between">
              <View className="min-w-0 flex-1 pr-2">
                <Text className="text-base font-semibold text-ink dark:text-dink">{item.title}</Text>
                <Text className="mt-1 text-xs text-accent-dark dark:text-accent-soft">
                  {GOAL_HORIZON_LABEL[item.horizon] ?? item.horizon}
                  {item.target_date != null
                    ? ` · Complete by ${format(new Date(item.target_date), 'MMM d, yyyy')}`
                    : ''}
                </Text>
                {item.description ? (
                  <Text className="mt-2 text-sm text-ink-muted" numberOfLines={2}>
                    {item.description}
                  </Text>
                ) : null}
              </View>
              <Text className="text-sm font-medium text-ink">{item.progress}%</Text>
            </View>
            <View className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted">
              <View
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.min(100, Math.max(0, item.progress))}%` }}
              />
            </View>
          </Pressable>
        )}
      />

      <View
        className="border-t border-ink-faint/15 bg-surface pt-3 dark:border-dink-muted/20 dark:bg-dsurface"
        style={{
          paddingBottom: Math.max(insets.bottom, 16),
          paddingHorizontal: 20,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.06,
          shadowRadius: 8,
          elevation: 8,
        }}
      >
        <Pressable
          onPress={openNewGoal}
          accessibilityRole="button"
          accessibilityLabel="Add new goal"
          className="flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 active:opacity-90"
        >
          <Ionicons name="add-circle-outline" size={22} color="#fff" />
          <Text className="text-base font-semibold text-white">New goal</Text>
        </Pressable>
      </View>
    </View>
  );
}
