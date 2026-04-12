import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { differenceInCalendarDays, startOfDay } from 'date-fns';

import {
  getNextMilestone,
  STREAK_MILESTONES,
  type StreakMilestone,
} from '../data/streakMilestones';

function tierTextClass(tier: StreakMilestone['tier'], isDark: boolean): string {
  switch (tier) {
    case 'Bronze':
      return isDark ? 'text-amber-500' : 'text-amber-700';
    case 'Silver':
      return isDark ? 'text-slate-300' : 'text-slate-600';
    case 'Gold':
      return isDark ? 'text-yellow-300' : 'text-yellow-700';
    case 'Mythic':
      return isDark ? 'text-violet-400' : 'text-violet-700';
  }
}

type Props = {
  /** Start of current streak (ms). */
  streakStartMs: number;
  isDark: boolean;
};

const PREVIEW_COUNT = 8;

/**
 * Calendar-day streak length from start → today (inclusive), e.g. same calendar day = day 1.
 */
export function streakCalendarDays(streakStartMs: number): number {
  const start = startOfDay(new Date(streakStartMs));
  const today = startOfDay(new Date());
  const diff = differenceInCalendarDays(today, start) + 1;
  return Math.max(1, diff);
}

export function StreakMilestones({ streakStartMs, isDark }: Props) {
  const [showAll, setShowAll] = useState(false);

  const streakDays = useMemo(() => streakCalendarDays(streakStartMs), [streakStartMs]);
  const unlockedCount = useMemo(
    () => STREAK_MILESTONES.filter((m) => streakDays >= m.days).length,
    [streakDays],
  );
  const next = useMemo(() => getNextMilestone(streakDays), [streakDays]);

  const visible = useMemo(
    () => (showAll ? STREAK_MILESTONES : STREAK_MILESTONES.slice(0, PREVIEW_COUNT)),
    [showAll],
  );

  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const main = isDark ? 'text-dink' : 'text-ink';

  return (
    <View className="mt-4">
      <View className="mb-2">
        <Text className={`text-base font-bold ${main}`}>Reboot milestones</Text>
        <Text className={`mt-0.5 text-[12px] leading-4 ${muted}`}>
          Day <Text className="font-bold text-accent dark:text-emerald-400">{streakDays}</Text> PMO-free
          ·{' '}
          <Text className="font-semibold text-emerald-700 dark:text-emerald-400">
            {unlockedCount}/{STREAK_MILESTONES.length}
          </Text>{' '}
          badges
        </Text>
      </View>

      {next ? (
        <View
          className={`mb-3 rounded-2xl border px-3 py-2.5 ${
            isDark ? 'border-emerald-700/50 bg-emerald-950/40' : 'border-emerald-200 bg-emerald-50'
          }`}
        >
          <Text className={`text-[10px] font-bold uppercase tracking-wide ${muted}`}>Next unlock</Text>
          <Text className={`mt-0.5 text-sm font-bold ${isDark ? 'text-emerald-300' : 'text-emerald-800'}`}>
            {next.badge} · day {next.days}
          </Text>
          <Text className="mt-0.5 text-[11px] font-semibold">
            <Text className={tierTextClass(next.tier, isDark)}>{next.tier}</Text>
            <Text className={muted}> · {next.phase}</Text>
          </Text>
          <Text className={`mt-1 text-xs ${muted}`}>
            {next.days - streakDays} calendar day{next.days - streakDays === 1 ? '' : 's'} to go
          </Text>
        </View>
      ) : (
        <View
          className={`mb-3 rounded-2xl border px-3 py-2.5 ${
            isDark ? 'border-amber-600/40 bg-amber-950/30' : 'border-amber-200 bg-amber-50'
          }`}
        >
          <Text className={`text-sm font-bold ${isDark ? 'text-amber-200' : 'text-amber-900'}`}>
            Every milestone here is unlocked — protect the reboot one day at a time.
          </Text>
        </View>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 10, paddingVertical: 4 }}
      >
        {visible.map((m) => {
          const isUnlocked = streakDays >= m.days;
          const isNext = next?.days === m.days;
          return (
            <View
              key={m.days}
              className={`w-[150px] rounded-2xl border-2 px-3 py-2.5 ${
                isUnlocked
                  ? isDark
                    ? 'border-emerald-500/70 bg-emerald-950/50'
                    : 'border-emerald-400 bg-emerald-50'
                  : isDark
                    ? 'border-dink-muted/25 bg-dsurface-muted/80 opacity-80'
                    : 'border-ink-faint/20 bg-surface-muted opacity-90'
              } ${isNext && !isUnlocked ? (isDark ? 'border-amber-500/60' : 'border-amber-300') : ''}`}
            >
              <Text className={`text-[9px] font-bold uppercase leading-3`} numberOfLines={2}>
                <Text className={tierTextClass(m.tier, isDark)}>{m.tier}</Text>
                <Text className={muted}> · {m.phase}</Text>
              </Text>
              <Text className={`mt-1 text-[10px] font-bold uppercase ${muted}`} numberOfLines={1}>
                Day {m.days}
              </Text>
              <Text
                className={`mt-0.5 text-[13px] font-extrabold leading-4 ${
                  isUnlocked ? (isDark ? 'text-emerald-300' : 'text-emerald-900') : main
                }`}
                numberOfLines={2}
              >
                {m.badge}
              </Text>
              <Text className={`mt-1 text-[10px] leading-3 ${muted}`} numberOfLines={3}>
                {m.line}
              </Text>
              <Text
                className={`mt-2 text-[10px] font-bold ${
                  isUnlocked ? 'text-emerald-600 dark:text-emerald-400' : muted
                }`}
              >
                {isUnlocked ? 'Unlocked' : 'Locked'}
              </Text>
            </View>
          );
        })}
      </ScrollView>

      {STREAK_MILESTONES.length > PREVIEW_COUNT ? (
        <Pressable onPress={() => setShowAll((s) => !s)} className="mt-2 self-center py-2">
          <Text className="text-xs font-bold text-accent dark:text-emerald-400">
            {showAll ? 'Show fewer' : `See all ${STREAK_MILESTONES.length} milestones`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
