import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { format } from 'date-fns';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import { getGoal } from '../../db/repos';
import type { GoalHorizon } from '../../db/types';
import type { GoalsTasksStackParamList } from '../../navigation/RootNavigator';
import { GOAL_HORIZON_LABEL } from '../../utils/goalHorizon';

type Route = RouteProp<GoalsTasksStackParamList, 'GoalDetail'>;
type Nav = NativeStackNavigationProp<GoalsTasksStackParamList>;

export function GoalDetailScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { goalId } = route.params;
  const { db, revision } = useDatabase();
  const { isDark } = useTheme();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<GoalHorizon>('one_month');
  const [targetDate, setTargetDate] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const row = await getGoal(db, goalId);
    if (row) {
      setMissing(false);
      setTitle(row.title);
      setDescription(row.description);
      setHorizon(row.horizon as GoalHorizon);
      setTargetDate(row.target_date);
      setProgress(row.progress);
    } else {
      setMissing(true);
    }
    setLoaded(true);
  }, [db, goalId]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  const openEdit = () => {
    navigation.navigate('GoalEdit', { goalId });
  };

  const ink = isDark ? '#F3F2EE' : '#1C1B19';

  return (
    <View className={`flex-1 ${isDark ? 'bg-dsurface' : 'bg-surface'}`} style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-between border-b border-ink-faint/15 px-4 py-3 dark:border-dink-muted/20">
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} className="flex-row items-center gap-1">
          <Ionicons name="chevron-back" size={22} color={isDark ? '#F3F2EE' : '#1B4332'} />
          <Text className="text-base text-accent-dark dark:text-accent-soft">Back</Text>
        </Pressable>
        <Text className="text-lg font-semibold text-ink dark:text-dink">Goal</Text>
        {loaded && !missing ? (
          <Pressable onPress={openEdit} hitSlop={12} className="flex-row items-center gap-1">
            <Text className="text-base font-semibold text-accent-dark dark:text-accent-soft">Edit</Text>
            <Ionicons name="create-outline" size={18} color={isDark ? '#52B788' : '#1B4332'} />
          </Pressable>
        ) : (
          <View className="w-[72px]" />
        )}
      </View>

      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      >
        {!loaded ? (
          <Text className="mt-8 text-center text-ink-muted dark:text-dink-muted">Loading…</Text>
        ) : missing ? (
          <Text className="mt-8 text-center text-ink-muted dark:text-dink-muted">This goal was deleted or is unavailable.</Text>
        ) : (
          <>
            <Text style={{ color: ink }} className="mt-5 text-2xl font-semibold leading-8">
              {title || 'Untitled'}
            </Text>

            <Text className="mt-3 text-sm text-accent-dark dark:text-accent-soft">
              {GOAL_HORIZON_LABEL[horizon] ?? horizon}
              {targetDate != null ? ` · Complete by ${format(new Date(targetDate), 'MMM d, yyyy')}` : ''}
            </Text>

            <View className="mt-6">
              <View className="mb-2 flex-row items-center justify-between">
                <Text className="text-xs font-semibold uppercase text-ink-muted dark:text-dink-muted">Progress</Text>
                <Text className="text-sm font-semibold text-ink dark:text-dink">{progress}%</Text>
              </View>
              <View className="h-3 overflow-hidden rounded-full bg-surface-muted dark:bg-dsurface-muted">
                <View
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                />
              </View>
            </View>

            {description ? (
              <View className="mt-6">
                <Text className="mb-2 text-xs font-semibold uppercase text-ink-muted dark:text-dink-muted">
                  Description
                </Text>
                <Text style={{ color: ink }} className="text-base leading-6">
                  {description}
                </Text>
              </View>
            ) : (
              <Text className="mt-6 text-sm italic text-ink-muted dark:text-dink-muted">No description</Text>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
