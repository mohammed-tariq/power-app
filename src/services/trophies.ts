import { addDays, endOfMonth, format, parseISO, startOfMonth, subMonths } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { tierFor, type AwardTier, TIER_STYLE } from '../data/quitAwards';
import { getFardPrayersInRange } from '../db/prayerRepos';
import { getExpenseCategoryTargets, getExpenseTotalInRange, getHabitLogs, getHabitRelapses, getHabits } from '../db/repos';
import { earnedAwards, streakIntervals } from '../utils/quitStats';

/** Every milestone across the app, computed from existing data (nothing stored separately). */

export type TrophyArea = 'Deen' | 'Break a habit' | 'Habits' | 'Money';

export type Trophy = { area: TrophyArea; name: string; detail: string; tier: AwardTier; at: number };

export const PRAYER_MILESTONES = [3, 7, 14, 30, 60, 90, 180, 365];
export const HABIT_MILESTONES = [7, 14, 30, 60, 100, 365];

/** For a set of done days, when each milestone run length was first reached. */
function runMilestones(days: Set<string>, milestones: number[]): { days: number; at: number }[] {
  const sorted = [...days].sort();
  const out: { days: number; at: number }[] = [];
  let run = 0;
  let prev: string | null = null;
  const pending = [...milestones];
  for (const d of sorted) {
    run = prev && format(addDays(parseISO(prev), 1), 'yyyy-MM-dd') === d ? run + 1 : 1;
    prev = d;
    while (pending.length && run >= pending[0]!) {
      out.push({ days: pending.shift()!, at: parseISO(d).getTime() });
    }
  }
  return out;
}

export async function computeTrophies(db: SQLiteDatabase): Promise<Trophy[]> {
  const out: Trophy[] = [];
  const today = new Date();

  // Deen: consecutive days with all five prayers.
  const logs = await getFardPrayersInRange(db, format(addDays(today, -400), 'yyyy-MM-dd'), format(today, 'yyyy-MM-dd'));
  const perDay = new Map<string, number>();
  for (const l of logs) if (l.status === 'on_time' || l.status === 'late') perDay.set(l.day, (perDay.get(l.day) ?? 0) + 1);
  const fullDays = new Set([...perDay.entries()].filter(([, n]) => n >= 5).map(([d]) => d));
  for (const m of runMilestones(fullDays, PRAYER_MILESTONES)) {
    out.push({ area: 'Deen', name: `${m.days}-day prayer streak`, detail: 'All five prayers', tier: tierFor(m.days), at: m.at });
  }

  // Habits and break-a-habit.
  for (const habit of await getHabits(db)) {
    if (habit.mode === 'break_bad') {
      const relapses = await getHabitRelapses(db, habit.id);
      for (const { award, at } of earnedAwards(streakIntervals(habit, relapses))) {
        out.push({ area: 'Break a habit', name: award.name, detail: habit.title, tier: tierFor(award.days), at });
      }
    } else {
      const done = new Set((await getHabitLogs(db, habit.id)).filter((l) => l.completed).map((l) => l.day));
      for (const m of runMilestones(done, HABIT_MILESTONES)) {
        out.push({ area: 'Habits', name: `${m.days} days in a row`, detail: habit.title, tier: tierFor(m.days), at: m.at });
      }
    }
  }

  // Money: full months finished under the total budget (last 12).
  const targets = await getExpenseCategoryTargets(db);
  const budget = targets.reduce((s, t) => s + t.max_amount_aed, 0);
  if (budget > 0) {
    for (let k = 1; k <= 12; k += 1) {
      const m = subMonths(today, k);
      const spent = await getExpenseTotalInRange(db, startOfMonth(m).getTime(), endOfMonth(m).getTime());
      if (spent > 0 && spent <= budget) {
        out.push({ area: 'Money', name: 'Month under budget', detail: format(m, 'MMMM yyyy'), tier: 'Bronze', at: endOfMonth(m).getTime() });
      }
    }
  }

  return out.sort((a, b) => b.at - a.at);
}

export function levelFor(trophies: Trophy[]): { level: number; xp: number } {
  const xp = trophies.reduce((s, t) => s + TIER_STYLE[t.tier].xp, 0);
  return { level: Math.floor(Math.sqrt(xp / 20)) + 1, xp };
}
