import { differenceInCalendarDays } from 'date-fns';

import { QUIT_AWARDS, type QuitAward } from '../data/quitAwards';
import type { HabitRelapseRow, HabitRow } from '../db/types';

const DAY = 86_400_000;

export type StreakInterval = { start: number; end: number; days: number };

/** Clean stretches between relapses; the last one runs to now. */
export function streakIntervals(habit: HabitRow, relapses: HabitRelapseRow[], now = Date.now()): StreakInterval[] {
  const marks = relapses.map((r) => r.relapsed_at).sort((a, b) => a - b);
  const starts = [habit.first_started_at ?? habit.created_at, ...marks];
  return starts.map((start, i) => {
    const end = starts[i + 1] ?? now;
    return { start, end, days: Math.floor((end - start) / DAY) };
  });
}

/** Earned awards survive slips: an award counts if any streak ever reached it. */
export function earnedAwards(intervals: StreakInterval[]): { award: QuitAward; at: number }[] {
  const out: { award: QuitAward; at: number }[] = [];
  for (const award of QUIT_AWARDS) {
    const first = intervals.find((iv) => iv.days >= award.days);
    if (first) out.push({ award, at: first.start + award.days * DAY });
  }
  return out;
}

export function currentStreak(habit: HabitRow, now = Date.now()): { days: number; hours: number } {
  const start = habit.current_streak_started_at ?? habit.created_at;
  const ms = Math.max(0, now - start);
  return { days: Math.floor(ms / DAY), hours: Math.floor((ms % DAY) / 3_600_000) };
}

/** Clean days in the last 30, or since starting if that's sooner (days without a relapse). */
export function cleanDaysLast30(
  habit: HabitRow,
  relapses: HabitRelapseRow[],
  now = new Date(),
): { clean: number; window: number } {
  const started = new Date(habit.first_started_at ?? habit.created_at);
  const window = Math.min(30, differenceInCalendarDays(now, started) + 1);
  const slipDays = new Set(
    relapses
      .map((r) => differenceInCalendarDays(now, new Date(r.relapsed_at)))
      .filter((d) => d >= 0 && d < window),
  );
  return { clean: window - slipDays.size, window };
}
