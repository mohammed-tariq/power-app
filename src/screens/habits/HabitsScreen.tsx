import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { format } from 'date-fns';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { RelapseCalendar } from '../../components/RelapseCalendar';
import { StreakMilestones } from '../../components/StreakMilestones';
import { pickMotivation } from '../../data/streakMotivation';
import { useTheme } from '../../context/ThemeContext';
import { useDatabase } from '../../context/DatabaseContext';
import {
  deleteHabit,
  getHabitRelapses,
  getHabits,
  insertHabit,
  recordHabitRelapse,
} from '../../db/repos';
import type { HabitMode, HabitRelapseRow, HabitRow } from '../../db/types';
import { showAlert } from '../../components/Dialog';

type Row = HabitRow & { relapses: HabitRelapseRow[] };

function pad2(n: number) {
  return n.toString().padStart(2, '0');
}

function splitElapsed(ms: number) {
  if (ms < 0) ms = 0;
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return { days, h, m, s };
}

function ElapsedBlocks({
  startMs,
  title,
  subtitle,
  variant,
}: {
  startMs: number | null;
  title: string;
  subtitle?: string;
  variant: 'primary' | 'secondary';
}) {
  const { isDark } = useTheme();
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!startMs) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [startMs]);

  if (startMs == null) {
    return (
      <Text className="mt-2 text-sm text-ink-muted dark:text-dink-muted">
        No start date — open the app once after updating to sync.
      </Text>
    );
  }

  const { days, h, m, s } = splitElapsed(Date.now() - startMs);
  const isPrimary = variant === 'primary';
  const box = isPrimary
    ? isDark
      ? 'border-emerald-500/40 bg-emerald-950/40'
      : 'border-emerald-200 bg-emerald-50'
    : isDark
      ? 'border-sky-500/30 bg-sky-950/30'
      : 'border-sky-200 bg-sky-50';
  const num = isPrimary
    ? `text-xl font-extrabold tabular-nums ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`
    : `text-lg font-bold tabular-nums ${isDark ? 'text-sky-200' : 'text-sky-900'}`;
  const lab = `mt-1 text-[9px] font-bold uppercase tracking-wider ${isDark ? 'text-white/50' : 'text-ink-muted'}`;

  const titleStyle =
    variant === 'primary'
      ? isDark
        ? 'text-emerald-200/90'
        : 'text-emerald-900'
      : isDark
        ? 'text-sky-200/90'
        : 'text-sky-900';

  return (
    <View className="mt-3">
      <Text className={`text-xs font-bold uppercase tracking-wide ${titleStyle}`}>{title}</Text>
      {subtitle ? (
        <Text className={`mt-0.5 text-[11px] leading-4 ${isDark ? 'text-dink-muted' : 'text-ink-muted'}`}>
          {subtitle}
        </Text>
      ) : null}
      <View className="mt-2 flex-row gap-1.5">
        <View className={`min-w-[52px] flex-1 items-center rounded-2xl border-2 px-1 py-2.5 ${box}`}>
          <Text className={num}>{days}</Text>
          <Text className={lab}>Days</Text>
        </View>
        <View className={`min-w-[52px] flex-1 items-center rounded-2xl border-2 px-1 py-2.5 ${box}`}>
          <Text className={num}>{pad2(h)}</Text>
          <Text className={lab}>Hrs</Text>
        </View>
        <View className={`min-w-[52px] flex-1 items-center rounded-2xl border-2 px-1 py-2.5 ${box}`}>
          <Text className={num}>{pad2(m)}</Text>
          <Text className={lab}>Min</Text>
        </View>
        <View className={`min-w-[52px] flex-1 items-center rounded-2xl border-2 px-1 py-2.5 ${box}`}>
          <Text className={num}>{pad2(s)}</Text>
          <Text className={lab}>Sec</Text>
        </View>
      </View>
    </View>
  );
}

export function HabitsScreen() {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const { db, ready, revision, bump } = useDatabase();
  const [rows, setRows] = useState<Row[]>([]);
  const [modal, setModal] = useState(false);
  const navigation = useNavigation();
  const [title, setTitle] = useState('');
  const [why, setWhy] = useState('');
  const [mode, setMode] = useState<HabitMode>('streak');

  const refresh = useCallback(async () => {
    if (!db) return;
    const habits = await getHabits(db);
    const enriched: Row[] = [];
    for (const h of habits) {
      const relapses = await getHabitRelapses(db, h.id);
      enriched.push({ ...h, relapses });
    }
    setRows(enriched);
  }, [db]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  const addHabit = async () => {
    if (!db || !title.trim()) {
      showAlert('Name your habit');
      return;
    }
    await insertHabit(db, { title: title.trim(), mode, description: why.trim() || null });
    setTitle('');
    setWhy('');
    setModal(false);
    bump();
  };

  const onRelapse = (item: Row) => {
    if (!db) return;
    showAlert(
      'Reset counter?',
      'Your streak goes back to day 1. Relapse history stays — calendar & total relapses update.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log relapse',
          style: 'destructive',
          onPress: async () => {
            await recordHabitRelapse(db, item.id);
            bump();
          },
        },
      ],
    );
  };

  const headerGrad = isDark
    ? (['#0f2918', '#1b4332', '#1a3d2e'] as const)
    : (['#1b4332', '#2d6a4f', '#40916c'] as const);

  return (
    <View className="flex-1 bg-surface dark:bg-dsurface" style={{ paddingTop: insets.top + 8 }}>
      <View className="px-5 pb-4">
        {navigation.canGoBack() ? (
          <Pressable
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Back"
            className="mb-3 h-11 w-11 items-center justify-center rounded-[14px] border border-ng-line bg-ng-card"
          >
            <Ionicons name="chevron-back" size={20} color="#ECF2EE" />
          </Pressable>
        ) : null}
        <Text className="text-3xl font-bold text-ink dark:text-dink">Streaks</Text>
        <Text className="mt-1 text-[15px] leading-5 text-ink-muted dark:text-dink-muted">
          Private counter on your phone. Reboot milestones (1 → 365), urges & resets — one day at a time.
        </Text>
      </View>

      <FlatList keyboardShouldPersistTaps="handled"
        data={rows}
        keyExtractor={(h) => h.id}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: insets.bottom + 100,
          gap: 20,
        }}
        ListEmptyComponent={
          <View className="mt-8 items-center px-4">
            <View className="mb-4 rounded-full p-5" style={{ backgroundColor: '#2d6a4f28' }}>
              <Ionicons name="flame" size={40} color="#3DD68C" />
            </View>
            <Text className="text-center text-base font-semibold text-ink dark:text-dink">
              Start your first streak
            </Text>
            <Text className="mt-2 text-center text-sm text-ink-muted dark:text-dink-muted">
              Name a habit, start the timer, log relapses — same flow as a classic reboot counter.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const first = item.first_started_at ?? item.created_at;
          const current = item.current_streak_started_at ?? item.created_at;
          const relapses = item.total_relapses ?? 0;
          const showHypo = relapses > 0 && first != null;
          const motivation = pickMotivation(item.id);

          return (
            <View
              className="overflow-hidden rounded-3xl shadow-lg shadow-black/10 dark:shadow-black/50"
              style={{
                elevation: 8,
              }}
            >
              <LinearGradient colors={headerGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
                <View className="flex-row items-start justify-between px-4 pb-4 pt-4">
                  <View className="min-w-0 flex-1 pr-2">
                    <Text
                      className="text-[22px] font-bold leading-7"
                      style={{ color: '#FFFFFF' }}
                      numberOfLines={3}
                    >
                      {item.title}
                    </Text>
                    <Text
                      className="mt-2 text-xs font-medium"
                      style={{ color: 'rgba(255, 255, 255, 0.95)' }}
                    >
                      {item.mode === 'streak' ? 'Streak mode' : 'Break mode'} · Since{' '}
                      {format(new Date(first), 'MMM d, yyyy')}
                    </Text>
                  </View>
                  <View className="rounded-2xl bg-white/20 p-2.5">
                    <Ionicons name="flame" size={28} color="#0D1311" />
                  </View>
                </View>
              </LinearGradient>

              <View className="bg-white px-4 pb-5 pt-4 dark:bg-dsurface-card">
                <LinearGradient
                  colors={isDark ? ['#1e3a2f', '#152820'] : ['#ecfdf5', '#d1fae5']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  className="rounded-2xl border border-emerald-200/60 p-3.5 dark:border-emerald-800/50"
                >
                  <View className="flex-row items-start gap-2">
                    <Ionicons name="sparkles" size={18} color={isDark ? '#6ee7b7' : '#047857'} />
                    <Text className="flex-1 text-[13px] leading-5 text-emerald-950 dark:text-emerald-100">
                      {motivation}
                    </Text>
                  </View>
                </LinearGradient>

                <ElapsedBlocks
                  startMs={current != null ? current : null}
                  title="Current streak"
                  subtitle="Since your last reset / relapse"
                  variant="primary"
                />

                {showHypo ? (
                  <ElapsedBlocks
                    startMs={first}
                    title="Hypothetical streak"
                    subtitle="Time since day one if you’d never reset"
                    variant="secondary"
                  />
                ) : null}

                {current != null ? (
                  <StreakMilestones streakStartMs={current} isDark={isDark} />
                ) : null}

                <View className="mt-4 flex-row items-center justify-between rounded-2xl bg-black/[0.04] px-4 py-3 dark:bg-white/5">
                  <View>
                    <Text className="text-[10px] font-bold uppercase tracking-wide text-ink-muted dark:text-dink-muted">
                      Relapses logged
                    </Text>
                    <Text className="text-2xl font-black text-amber-700 dark:text-amber-400">{relapses}</Text>
                  </View>
                  <Ionicons name="heart" size={22} color={isDark ? '#fbbf24' : '#d97706'} />
                </View>

                <Pressable
                  onPress={() => onRelapse(item)}
                  className="mt-4 overflow-hidden rounded-2xl active:opacity-90"
                >
                  <LinearGradient
                    colors={isDark ? ['#3f1218', '#2a0f14'] : ['#fef2f2', '#fee2e2']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      paddingVertical: 14,
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(127,29,29,0.5)' : 'rgba(254,202,202,0.9)',
                      borderRadius: 16,
                    }}
                  >
                    <Ionicons name="refresh-outline" size={22} color="#b91c1c" />
                    <Text className="text-[15px] font-bold text-red-800 dark:text-red-300">
                      Log a relapse
                    </Text>
                  </LinearGradient>
                </Pressable>

                <View className="mt-6">
                  <View className="mb-3 flex-row items-center gap-2">
                    <Ionicons name="calendar" size={20} color={isDark ? '#6ee7b7' : '#047857'} />
                    <Text className="text-base font-bold text-ink dark:text-dink">Relapse calendar</Text>
                  </View>
                  <RelapseCalendar relapses={item.relapses} isDark={isDark} />
                </View>

                <Pressable
                  onPress={() => {
                    if (!db) return;
                    showAlert('Delete this tracker?', undefined, [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: async () => {
                          await deleteHabit(db, item.id);
                          bump();
                        },
                      },
                    ]);
                  }}
                  className="mt-5 self-center rounded-full px-4 py-2 active:opacity-70"
                >
                  <Text className="text-xs font-semibold text-ink-muted underline dark:text-dink-muted">
                    Remove tracker
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        }}
      />

      <Pressable
        onPress={() => setModal(true)}
        className="absolute right-5 h-14 w-14 items-center justify-center rounded-full bg-accent shadow-lg"
        style={{
          bottom: Math.max(insets.bottom, 16) + 8,
          elevation: 10,
        }}
      >
        <Ionicons name="add" size={32} color="#0D1311" />
      </Pressable>

      {modal ? (
        // Plain overlay (not a Modal): with edge-to-edge Android the keyboard won't resize the
        // window, so pad it ourselves or the sheet hides behind the keyboard.
        <KeyboardAvoidingView behavior="padding" style={StyleSheet.absoluteFill}>
        <Pressable
          onPress={() => setModal(false)}
          className="flex-1 justify-end bg-black/50"
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            className="rounded-t-3xl bg-white px-5 pt-6 dark:bg-dsurface-card"
            style={{ paddingBottom: insets.bottom + 20 }}
          >
            <Text className="text-xl font-bold text-ink dark:text-dink">New streak</Text>
            <Text className="mt-1 text-sm text-ink-muted dark:text-dink-muted">
              Name what you&apos;re committed to tracking.
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Read 20 minutes"
              placeholderTextColor="#9AA8A1"
              className="mt-4 rounded-2xl border border-ink-faint/25 bg-surface px-4 py-3.5 text-base text-ink dark:border-dink-muted/40 dark:bg-dsurface dark:text-dink"
            />
            <TextInput
              value={why}
              onChangeText={setWhy}
              accessibilityLabel="Your why, optional"
              placeholder="Your why (optional), e.g. 12 books this year"
              placeholderTextColor="#9AA8A1"
              className="mt-3 rounded-2xl border border-ink-faint/25 bg-surface px-4 py-3.5 text-base text-ink dark:border-dink-muted/40 dark:bg-dsurface dark:text-dink"
            />
            <Text className="mb-2 mt-5 text-xs font-bold uppercase tracking-wide text-ink-muted dark:text-dink-muted">
              Mode
            </Text>
            <View className="flex-row gap-2">
              {(
                [
                  { k: 'streak' as const, label: 'Build streak' },
                  { k: 'break_bad' as const, label: 'Break habit' },
                ]
              ).map((m) => (
                <Pressable
                  key={m.k}
                  onPress={() => setMode(m.k)}
                  className={`flex-1 rounded-2xl py-3.5 ${
                    mode === m.k ? 'bg-accent' : 'border border-ink-faint/25 bg-white dark:border-dink-muted/40 dark:bg-dsurface'
                  }`}
                >
                  <Text
                    className={`text-center text-sm font-semibold ${
                      mode === m.k ? 'text-white' : 'text-ink-muted dark:text-dink-muted'
                    }`}
                  >
                    {m.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View className="mt-7 flex-row gap-3">
              <Pressable
                onPress={() => setModal(false)}
                className="flex-1 items-center rounded-2xl border border-ink-faint/25 py-4 dark:border-dink-muted/40"
              >
                <Text className="font-semibold text-ink-muted dark:text-dink-muted">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={addHabit}
                className="flex-1 items-center rounded-2xl bg-accent py-4 active:opacity-90"
              >
                <Text className="font-bold text-white">Start</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
        </KeyboardAvoidingView>
      ) : null}
    </View>
  );
}
