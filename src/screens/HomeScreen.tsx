import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { HomeAmbientBackground } from '../components/HomeAmbientBackground';
import { PomodoroHomeCard } from '../components/PomodoroHomeCard';
import { useDatabase } from '../context/DatabaseContext';
import { useTheme } from '../context/ThemeContext';
import { getTasks } from '../db/repos';
import type { TaskRow } from '../db/types';
import { formatTaskDueLine, pickTopHomeTasks } from '../utils/taskExpiry';
import {
  loadInspiration as fetchInspiration,
  type InspirationPayload,
} from '../services/inspiration';

import type { MainTabParamList, RootStackParamList } from '../navigation/RootNavigator';

type HomeNav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const recurrenceLabel: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  weekend: 'Weekend',
  monthly: 'Monthly',
  none: 'Once',
};

type FavoriteItem = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
};

/**
 * Home: next tasks strip + inspiration + quick links (non-tab screens) + FAB.
 */
export function HomeScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<HomeNav>();
  const { db, ready, revision } = useDatabase();
  const { isDark, preference, setPreference } = useTheme();
  const [data, setData] = useState<InspirationPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [weekFocus, setWeekFocus] = useState<TaskRow[]>([]);

  const loadInspirationData = useCallback(async () => {
    if (!db) return;
    setLoading(true);
    try {
      const payload = await fetchInspiration(db);
      setData(payload);
    } finally {
      setLoading(false);
    }
  }, [db]);

  const loadWeekTasks = useCallback(async () => {
    if (!db) return;
    const rows = await getTasks(db);
    setWeekFocus(pickTopHomeTasks(rows, 3));
  }, [db]);

  useEffect(() => {
    if (ready && db) void loadInspirationData();
  }, [ready, db, loadInspirationData]);

  useEffect(() => {
    if (ready && db) void loadWeekTasks();
  }, [ready, db, revision, loadWeekTasks]);

  const onRefresh = async () => {
    if (!db) return;
    setRefreshing(true);
    try {
      const payload = await fetchInspiration(db, true);
      setData(payload);
      await loadWeekTasks();
    } finally {
      setRefreshing(false);
    }
  };

  const openTask = (taskId: string) => {
    navigation.navigate('GoalsTasks', {
      screen: 'TaskDetail',
      params: { taskId },
    });
  };

  const openTasksList = () => {
    navigation.navigate('GoalsTasks', { screen: 'Focus' });
  };

  const openNewTask = () => {
    navigation.navigate('GoalsTasks', {
      screen: 'TaskEdit',
      params: {},
    });
  };

  const cycleTheme = () => {
    if (preference === 'system') setPreference('light');
    else if (preference === 'light') setPreference('dark');
    else setPreference('system');
  };

  /** Quick links to root-stack screens only (tabs: Home, Spiritual, Goals, Streaks, Notes — not duplicated here). */
  const favorites: FavoriteItem[] = [
    {
      key: 'money',
      label: 'Money',
      icon: 'wallet-outline',
      onPress: () => navigation.navigate('Money'),
    },
    {
      key: 'subscriptions',
      label: 'Subscriptions',
      icon: 'repeat-outline',
      onPress: () => navigation.navigate('Subscriptions'),
    },
    {
      key: 'fitness',
      label: 'Fitness',
      icon: 'barbell-outline',
      onPress: () => navigation.navigate('Fitness'),
    },
    {
      key: 'trackers',
      label: 'Trackers',
      icon: 'pulse-outline',
      onPress: () => navigation.navigate('Trackers'),
    },
  ];

  const fabBottom = Math.max(insets.bottom, 12) + 8;

  const gradFrom = isDark ? '#070A08' : '#EEF6F0';
  const gradMid = isDark ? '#0E100E' : '#F7F7F4';
  const accentLine = isDark ? '#2D6A4F' : '#1B4332';

  return (
    <LinearGradient colors={[gradFrom, gradMid, gradMid]} style={{ flex: 1, paddingTop: insets.top }}>
      <View style={{ flex: 1 }}>
        <HomeAmbientBackground isDark={isDark} />
        <ScrollView
          className="flex-1 px-4"
          contentContainerStyle={{
            paddingBottom: insets.bottom + 100,
          }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#2D6A4F" />
          }
        >
          {/* Header */}
          <View className="flex-row items-start justify-between border-b border-ink-faint/10 pb-3 pt-3 dark:border-dink-muted/15">
            <View className="min-w-0 flex-1 pr-2">
              <Text className="text-[10px] font-bold uppercase tracking-[3px] text-accent dark:text-accent-soft">
                ~/home
              </Text>
              <Text className="mt-1 text-xl font-semibold tracking-tight text-ink dark:text-dink">Dashboard</Text>
            </View>
            <Pressable
              onPress={cycleTheme}
              accessibilityLabel="Cycle theme: system, light, dark"
              className="h-10 w-10 items-center justify-center rounded-xl border border-ink-faint/15 bg-white/90 active:opacity-80 dark:border-dink-muted/25 dark:bg-dsurface-card"
            >
              <Ionicons
                name={preference === 'dark' ? 'moon' : preference === 'light' ? 'sunny' : 'phone-portrait-outline'}
                size={20}
                color={isDark ? '#F3F2EE' : '#1B4332'}
              />
            </Pressable>
          </View>

          {/* Next 3 — compact inline strip */}
          <View className="mt-4">
            <View className="mb-2 flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <View className="h-1 w-1 rounded-full bg-accent dark:bg-accent-soft" />
                <Text className="text-[11px] font-semibold uppercase tracking-widest text-ink-muted dark:text-dink-muted">
                  Next up
                </Text>
              </View>
              <Pressable
                onPress={openTasksList}
                hitSlop={8}
                accessibilityLabel="View all tasks"
                className="flex-row items-center rounded-full border border-accent/25 bg-white/80 px-3 py-1.5 active:opacity-90 dark:border-accent/35 dark:bg-dsurface-card/90"
              >
                <Text className="text-xs font-semibold text-accent-dark dark:text-accent-soft">View all</Text>
                <Ionicons name="chevron-forward" size={16} color={isDark ? '#52B788' : '#1B4332'} style={{ marginLeft: 2 }} />
              </Pressable>
            </View>

            {weekFocus.length === 0 ? (
              <Pressable
                onPress={openTasksList}
                className="flex-row items-center justify-center rounded-2xl border border-dashed border-ink-faint/30 bg-white/50 py-4 dark:border-dink-muted/35 dark:bg-dsurface-card/50"
              >
                <Ionicons name="list-outline" size={20} color={isDark ? '#52B788' : '#1B4332'} />
                <Text className="ml-2 text-sm font-medium text-ink-muted dark:text-dink-muted">
                  No tasks yet — add some in Goals
                </Text>
              </Pressable>
            ) : (
              <View className="flex-row gap-2 py-1">
                {weekFocus.slice(0, 3).map((task, index) => {
                  const dueLine = formatTaskDueLine(task);
                  return (
                    <Pressable
                      key={task.id}
                      onPress={() => openTask(task.id)}
                      className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-ink-faint/15 bg-white/95 active:opacity-92 dark:border-dink-muted/25 dark:bg-dsurface-card"
                      style={{
                        shadowColor: '#000',
                        shadowOffset: { width: 0, height: 4 },
                        shadowOpacity: isDark ? 0.35 : 0.08,
                        shadowRadius: 12,
                        elevation: 4,
                      }}
                    >
                      <View className="flex-row">
                        <View
                          className="w-[3px] self-stretch"
                          style={{ backgroundColor: isDark ? '#52B788' : '#2D6A4F' }}
                        />
                        <View className="min-w-0 flex-1 px-2 py-2.5">
                          <View className="flex-row items-start gap-1.5">
                            <View className="h-6 min-w-[22px] items-center justify-center rounded-lg bg-accent/14 dark:bg-accent/22">
                              <Text className="text-[10px] font-bold text-accent-dark dark:text-accent-soft">{index + 1}</Text>
                            </View>
                            <Text
                              className="min-w-0 flex-1 text-[11px] font-semibold leading-tight text-ink dark:text-dink"
                              numberOfLines={3}
                            >
                              {task.title}
                            </Text>
                          </View>
                          <View className="mt-1.5 flex-col gap-1">
                            <View className="self-start rounded-full bg-accent/10 px-1.5 py-0.5 dark:bg-accent/18">
                              <Text
                                className="text-[9px] font-semibold uppercase tracking-wide text-accent-dark dark:text-accent-soft"
                                numberOfLines={1}
                              >
                                {recurrenceLabel[task.recurrence] ?? task.recurrence}
                              </Text>
                            </View>
                            {dueLine ? (
                              <View className="flex-row items-center gap-0.5">
                                <Ionicons name="calendar-outline" size={9} color={isDark ? '#A39E97' : '#6B6560'} />
                                <Text
                                  className="min-w-0 flex-1 text-[9px] font-medium text-ink-muted dark:text-dink-muted"
                                  numberOfLines={2}
                                >
                                  {dueLine.replace(/^Due · /, '')}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          {/* Motivation + Quran */}
          {loading || !data ? (
            <View className="mt-6 flex-row items-center gap-3 rounded-2xl border border-ink-faint/10 bg-white/60 px-4 py-4 dark:border-dink-muted/15 dark:bg-dsurface-card/80">
              <ActivityIndicator color="#2D6A4F" />
              <Text className="text-sm text-ink-muted dark:text-dink-muted">Syncing inspiration…</Text>
            </View>
          ) : (
            <View className="mt-6 gap-3">
              <View
                className="overflow-hidden rounded-2xl border border-ink-faint/12 bg-white/95 dark:border-dink-muted/20 dark:bg-dsurface-card"
                style={{ borderLeftWidth: 3, borderLeftColor: accentLine }}
              >
                <View className="px-4 pb-4 pt-3">
                  <Text className="text-[10px] font-bold uppercase tracking-[2px] text-accent dark:text-accent-soft">
                    Daily motivation
                  </Text>
                  <Text className="mt-2 text-base leading-6 text-ink dark:text-dink">&ldquo;{data.quote.text}&rdquo;</Text>
                  <Text className="mt-2 text-xs text-ink-muted dark:text-dink-muted">— {data.quote.author}</Text>
                </View>
              </View>

              <View
                className="overflow-hidden rounded-2xl border border-accent/20 bg-white/90 dark:border-accent/25 dark:bg-dsurface-muted"
                style={{ borderLeftWidth: 3, borderLeftColor: isDark ? '#52B788' : '#2D6A4F' }}
              >
                <View className="px-4 pb-4 pt-3">
                  <Text className="text-[10px] font-bold uppercase tracking-[2px] text-accent-dark dark:text-accent-soft">
                    Quran
                  </Text>
                  <Text className="mt-2 text-base leading-7 text-ink dark:text-dink">{data.ayah.text}</Text>
                  <Text className="mt-2 text-xs text-ink-muted dark:text-dink-muted">
                    {data.ayah.surah} · Ayah {data.ayah.ayahInSurah}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* Quick links — stack screens not in the tab bar */}
          <View className="mt-6">
            <View className="mb-2 flex-row items-center gap-2 px-0.5">
              <Ionicons name="link-outline" size={16} color={isDark ? '#52B788' : '#1B4332'} />
              <Text className="text-[11px] font-semibold uppercase tracking-widest text-ink-muted dark:text-dink-muted">
                My favorites
              </Text>
            </View>
            <Text className="mb-2 px-0.5 text-[11px] leading-4 text-ink-muted dark:text-dink-muted">
              Money, subscriptions, fitness &amp; trackers — full screens outside the bottom tabs.
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingVertical: 4, paddingRight: 8 }}
            >
              {favorites.map((f) => (
                <Pressable
                  key={f.key}
                  onPress={f.onPress}
                  className="flex-row items-center gap-1.5 rounded-full border border-ink-faint/15 bg-white px-3 py-2 active:opacity-90 dark:border-dink-muted/25 dark:bg-dsurface-card"
                >
                  <Ionicons name={f.icon} size={16} color={isDark ? '#52B788' : '#1B4332'} />
                  <Text className="text-xs font-semibold text-ink dark:text-dink" numberOfLines={1}>
                    {f.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          <PomodoroHomeCard />
        </ScrollView>
      </View>

      <Pressable
        onPress={openNewTask}
        accessibilityLabel="Add task or reminder"
        accessibilityRole="button"
        className="absolute right-4 h-14 w-14 items-center justify-center rounded-2xl bg-accent shadow-lg shadow-black/30 active:opacity-90"
        style={{
          bottom: fabBottom,
          elevation: 8,
        }}
      >
        <Ionicons name="add" size={30} color="#FFFFFF" />
      </Pressable>
    </LinearGradient>
  );
}
