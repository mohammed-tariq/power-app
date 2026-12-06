import { addDays, differenceInCalendarDays, format } from 'date-fns';

import type { FardPrayerLogRow, HabitLogRow, HabitRow } from '../db/types';

const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');

/**
 * Consecutive days (ending today, or yesterday if today isn't done yet) for which `isDone`
 * holds. Today being unfinished never breaks the streak.
 */
export function consecutiveDays(isDone: (day: string) => boolean, now = new Date()): number {
  let cursor = isDone(dayKey(now)) ? now : addDays(now, -1);
  let n = 0;
  while (isDone(dayKey(cursor))) {
    n += 1;
    cursor = addDays(cursor, -1);
  }
  return n;
}

export function fajrOnTimeStreak(logs: FardPrayerLogRow[], now = new Date()): number {
  const onTime = new Set(logs.filter((l) => l.prayer === 'fajr' && l.status === 'on_time').map((l) => l.day));
  return consecutiveDays((d) => onTime.has(d), now);
}

/** Break-bad: clean days since the last relapse. Streak: consecutive logged days. */
export function habitStreakDays(habit: HabitRow, logs: HabitLogRow[], now = new Date()): number {
  if (habit.mode === 'break_bad') {
    const start = habit.current_streak_started_at ?? habit.created_at;
    return Math.max(0, differenceInCalendarDays(now, new Date(start)));
  }
  const done = new Set(logs.filter((l) => l.completed).map((l) => l.day));
  return consecutiveDays((d) => done.has(d), now);
}
