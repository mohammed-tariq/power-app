import { addDays, differenceInCalendarDays, endOfDay, format, parseISO, startOfDay } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { normalizeExpenseCategoryId, labelForCategoryId } from '../data/expenseCategories';
import { getFardPrayersInRange } from '../db/prayerRepos';
import { getExpenseCategoryTargets, getExpenses, getExpensesInRange, getHabitLogs, getHabits, getTasks } from '../db/repos';
import { getReflections } from '../db/routineRepos';
import type { FardPrayerKey } from '../db/types';
import { duePrayers, loadPrayerDays } from './prayerTimes';

/**
 * Daily score history (same weights as Today: prayers 40 · habits 30 · tasks 20 · reflection 10)
 * plus the numbers the review screens show. Everything is derived from existing tables.
 */

const PRAYERS: FardPrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const NAMES: Record<FardPrayerKey, string> = { fajr: 'Fajr', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };

export type DayStat = {
  day: string;
  score: number;
  prayed: number;
  fajrOnTime: boolean;
  habitsDone: number;
  habitsTotal: number;
  tasksDone: number;
  mood: number | null;
  spent: number;
  /** True for days that don't count: still to come, or before the user started. */
  future: boolean;
};

export type PeriodStats = {
  days: DayStat[];
  /** Over days that have started. */
  avgScore: number;
  prayed: number;
  prayersPossible: number;
  missed: Partial<Record<FardPrayerKey, number>>;
  habitsDone: number;
  habitsPossible: number;
  tasksDone: number;
  spent: number;
  topCategory: { label: string; share: number } | null;
  budget: number;
  /** First day anything was logged (first-week state; earlier days aren't counted). */
  firstActivity: string | null;
};

const key = (d: Date) => format(d, 'yyyy-MM-dd');

/**
 * `dueToday`: how many of today's prayers have reached their time (from prayer times). Today then counts only those,
 * so the week isn't marked down for Asr before Asr. Looked up from today's prayer times when not given.
 */
export async function computePeriod(db: SQLiteDatabase, from: Date, to: Date, due?: number): Promise<PeriodStats> {
  const today = key(new Date());
  const dueToday = due ?? (await loadPrayerDays(db).then((d) => (d ? duePrayers(d.today).length : 5)).catch(() => 5));
  const fromK = key(from);
  const toK = key(to);
  const [prayers, habits, tasks, reflections, expenses, targets, allPrayers, allReflections, allExpenses] = await Promise.all([
    getFardPrayersInRange(db, fromK, toK),
    getHabits(db),
    getTasks(db),
    getReflections(db, fromK, toK),
    getExpensesInRange(db, startOfDay(from).getTime(), endOfDay(to).getTime()),
    getExpenseCategoryTargets(db),
    getFardPrayersInRange(db, '0000-01-01', toK),
    getReflections(db, '0000-01-01', toK),
    getExpenses(db),
  ]);
  // First day anything was logged: earlier days aren't held against a new user.
  const firstCandidates = [
    ...allPrayers.map((p) => p.day),
    ...allReflections.map((r) => r.day),
    ...allExpenses.map((e) => key(new Date(e.spent_at ?? e.date))),
    ...tasks.map((t) => key(new Date(t.created_at))),
    ...habits.map((h) => key(new Date(h.created_at))),
  ].sort();
  const firstDay = firstCandidates[0] ?? null;
  const streakHabits = habits.filter((h) => h.mode === 'streak');
  const habitLogs = new Map<string, Set<string>>();
  for (const h of streakHabits) {
    habitLogs.set(h.id, new Set((await getHabitLogs(db, h.id)).filter((l) => l.completed).map((l) => l.day)));
  }
  const mood = new Map(reflections.map((r) => [r.day, r.mood]));

  const days: DayStat[] = [];
  const missed: Partial<Record<FardPrayerKey, number>> = {};
  for (let d = startOfDay(from); d <= to; d = addDays(d, 1)) {
    const k = key(d);
    // Not counted: still to come, or before the user started.
    const future = k > today || (firstDay != null && k < firstDay);
    const logs = prayers.filter((p) => p.day === k);
    // Today: only prayers whose time has come (they come in order, so the first `dueToday`); a tick ahead of time waits.
    const prayed = logs.filter(
      (p) => (p.status === 'on_time' || p.status === 'late') && (k !== today || PRAYERS.indexOf(p.prayer as FardPrayerKey) < dueToday),
    ).length;
    if (!future && k < today) {
      for (const p of PRAYERS) {
        const l = logs.find((x) => x.prayer === p);
        if (!l || l.status === 'missed') missed[p] = (missed[p] ?? 0) + 1;
      }
    }
    const habitsTotal = streakHabits.filter((h) => key(new Date(h.created_at)) <= k).length;
    const habitsDone = streakHabits.filter((h) => habitLogs.get(h.id)?.has(k)).length;
    const dayStart = startOfDay(d).getTime();
    const dayEnd = endOfDay(d).getTime();
    const tasksDone = tasks.filter((t) => t.completed_at != null && t.completed_at >= dayStart && t.completed_at <= dayEnd).length;
    const m = mood.get(k) ?? null;
    const spent = expenses.filter((e) => (e.spent_at ?? e.date) >= dayStart && (e.spent_at ?? e.date) <= dayEnd).reduce((s, e) => s + e.amount, 0);
    const score =
      prayed * 8 + (habitsTotal ? Math.round((habitsDone / habitsTotal) * 30) : 0) + Math.round((Math.min(tasksDone, 3) / 3) * 20) + (m != null ? 10 : 0);
    days.push({
      day: k,
      score,
      prayed,
      fajrOnTime: logs.some((p) => p.prayer === 'fajr' && p.status === 'on_time'),
      habitsDone,
      habitsTotal,
      tasksDone,
      mood: m,
      spent,
      future,
    });
  }

  const started = days.filter((d) => !d.future);
  const byCat = new Map<string, number>();
  for (const e of expenses) {
    const c = normalizeExpenseCategoryId(e.category);
    byCat.set(c, (byCat.get(c) ?? 0) + e.amount);
  }
  const spent = expenses.reduce((s, e) => s + e.amount, 0);
  const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];

  return {
    days,
    avgScore: started.length ? Math.round(started.reduce((s, d) => s + d.score, 0) / started.length) : 0,
    prayed: started.reduce((s, d) => s + d.prayed, 0),
    prayersPossible: started.reduce((s, d) => s + (d.day === today ? dueToday : 5), 0),
    missed,
    habitsDone: started.reduce((s, d) => s + d.habitsDone, 0),
    habitsPossible: started.reduce((s, d) => s + d.habitsTotal, 0),
    tasksDone: started.reduce((s, d) => s + d.tasksDone, 0),
    spent,
    topCategory: top && spent > 0 ? { label: labelForCategoryId(top[0]), share: top[1] / spent } : null,
    budget: targets.reduce((s, t) => s + t.max_amount_aed, 0),
    firstActivity: firstDay,
  };
}

export function missedLine(missed: PeriodStats['missed']): string {
  const parts = PRAYERS.filter((p) => missed[p]).map((p) => `${NAMES[p]} x${missed[p]}`);
  return parts.length ? `Missed: ${parts.join(', ')}` : 'None missed';
}

/** Rule-based observations (no AI): only ones the data actually supports. */
export function insights(s: PeriodStats): string[] {
  const out: string[] = [];
  const started = s.days.filter((d) => !d.future);
  const fajr = started.filter((d) => d.fajrOnTime);
  const noFajr = started.filter((d) => !d.fajrOnTime);
  const avg = (xs: DayStat[], f: (d: DayStat) => number) => xs.reduce((t, d) => t + f(d), 0) / xs.length;
  if (fajr.length >= 2 && noFajr.length >= 2) {
    const a = avg(fajr, (d) => d.tasksDone);
    const b = avg(noFajr, (d) => d.tasksDone);
    if (a >= b + 1) out.push(`On days you prayed Fajr on time you finished ${a.toFixed(1)} tasks on average, vs ${b.toFixed(1)} on other days.`);
  }
  const weekend = started.filter((d) => [0, 6].includes(parseISO(d.day).getDay()));
  const weekday = started.filter((d) => ![0, 6].includes(parseISO(d.day).getDay()));
  if (weekend.length && weekday.length) {
    const we = avg(weekend, (d) => d.spent);
    const wd = avg(weekday, (d) => d.spent);
    if (we > wd * 1.5 && we - wd > 30) out.push(`You spend about AED ${Math.round(we - wd)} more a day at weekends.`);
  }
  if (s.topCategory && s.topCategory.share >= 0.35) {
    out.push(`${s.topCategory.label} was ${Math.round(s.topCategory.share * 100)}% of your spending.`);
  }
  const moodDays = started.filter((d) => d.mood != null);
  if (moodDays.length >= 3) {
    const good = moodDays.filter((d) => d.mood! >= 4);
    const low = moodDays.filter((d) => d.mood! <= 2);
    if (good.length && low.length) {
      const g = avg(good, (d) => d.habitsDone);
      const l = avg(low, (d) => d.habitsDone);
      if (g > l) out.push(`Your better-mood days had more habits done (${g.toFixed(1)} vs ${l.toFixed(1)}).`);
    }
  }
  if (started.length >= 3) {
    const best = [...started].sort((a, b) => b.score - a.score)[0]!;
    out.push(`${format(parseISO(best.day), 'EEEE')} was your best day, with a score of ${best.score}.`);
  }
  return out.slice(0, 3);
}

export function daysSince(day: string | null): number {
  return day ? differenceInCalendarDays(new Date(), parseISO(day)) + 1 : 0;
}
