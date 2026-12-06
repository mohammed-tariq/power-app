import { format } from 'date-fns';

import { getDatabase } from '../db/connection';
import { getFardPrayersInRange, upsertFardPrayer } from '../db/prayerRepos';
import { getHabitLogs, getHabits, getTasks } from '../db/repos';
import { getReflections } from '../db/routineRepos';
import type { FardPrayerKey } from '../db/types';
import { getDhikr, getDhikrList, saveDhikr, type DhikrItem, type DhikrState } from '../services/deenLocal';
import { FARD_ORDER, duePrayers, findNextPrayer, formatCountdown, formatShortTime, formatTime, loadPrayerDays } from '../services/prayerTimes';
import { isTaskDoneToday, isTaskOpenOrDoneToday, pickTopHomeTasks } from '../utils/taskExpiry';

/**
 * Data for the home-screen widgets. Runs in the app or in Android's headless widget task,
 * so it opens the same SQLite file the app uses rather than relying on React context.
 */

// Same self-healing connection as the app (one handle when both run in the same process).
export const widgetDb = getDatabase;

const dayKey = (d = new Date()) => format(d, 'yyyy-MM-dd');
const isPrayed = (status?: string) => status === 'on_time' || status === 'late';

export type PrayerWidgetData = {
  next: { name: string; time: string; countdown: string; tomorrow: boolean } | null;
  /** Most recent prayer that's due and not logged yet: the widget's "Mark …" button. */
  pending: { key: FardPrayerKey; name: string } | null;
  /** `due`: its time has started, so the widget may mark it prayed. */
  prayers: { key: FardPrayerKey; short: string; time: string; prayed: boolean; isNext: boolean; due: boolean }[];
  prayedCount: number;
};

export async function getPrayerWidgetData(): Promise<PrayerWidgetData> {
  const db = await widgetDb();
  const today = dayKey();
  const [days, logs] = await Promise.all([loadPrayerDays(db).catch(() => null), getFardPrayersInRange(db, today, today)]);
  const status = new Map(logs.map((l) => [l.prayer, l.status]));
  const now = Date.now();
  const next = days ? findNextPrayer(days.today, days.tomorrow, now) : null;
  const due = days ? duePrayers(days.today, now) : [];
  const pendingKey = [...due].reverse().find((k) => !isPrayed(status.get(k)));
  return {
    next: next ? { name: next.name, time: formatTime(next.at), countdown: formatCountdown(next.at - now), tomorrow: next.tomorrow } : null,
    pending: pendingKey ? { key: pendingKey, name: FARD_ORDER.find((p) => p.key === pendingKey)!.name } : null,
    prayers: FARD_ORDER.map((p) => ({
      key: p.key,
      short: p.short,
      time: days ? formatShortTime(days.today.times[p.key]) : '--',
      prayed: isPrayed(status.get(p.key)),
      isNext: !!next && !next.tomorrow && next.key === p.key,
      due: due.includes(p.key),
    })),
    prayedCount: FARD_ORDER.filter((p) => isPrayed(status.get(p.key))).length,
  };
}

/** Marks a prayer on time, but only once its time has started (a stale widget can't log ahead). */
export async function markPrayedFromWidget(key: FardPrayerKey): Promise<void> {
  const db = await widgetDb();
  const days = await loadPrayerDays(db).catch(() => null);
  if (!days || !duePrayers(days.today, Date.now()).includes(key)) return;
  await upsertFardPrayer(db, dayKey(), key, 'on_time');
}

export type ScoreWidgetData = { score: number; prayers: number; habits: [number, number]; tasks: [number, number]; reflected: boolean };

/** Same formula as Today's daily score: prayers 40 · habits 30 · tasks 20 · reflection 10. */
export async function getScoreWidgetData(): Promise<ScoreWidgetData> {
  const db = await widgetDb();
  const today = dayKey();
  const [logs, taskRows, habitRows, refl] = await Promise.all([
    getFardPrayersInRange(db, today, today),
    getTasks(db),
    getHabits(db),
    getReflections(db, today, today),
  ]);
  const prayers = logs.filter((l) => isPrayed(l.status)).length;
  const tasks = pickTopHomeTasks(taskRows.filter(isTaskOpenOrDoneToday), 3);
  const tasksDone = tasks.filter(isTaskDoneToday).length;
  const streakHabits = habitRows.filter((h) => h.mode === 'streak');
  let habitsDone = 0;
  for (const h of streakHabits) {
    const hl = await getHabitLogs(db, h.id);
    if (hl.some((l) => l.day === today && l.completed)) habitsDone += 1;
  }
  const reflected = refl[0]?.mood != null;
  const score =
    prayers * 8 +
    (streakHabits.length ? Math.round((habitsDone / streakHabits.length) * 30) : 0) +
    (tasks.length ? Math.round((tasksDone / tasks.length) * 20) : 0) +
    (reflected ? 10 : 0);
  return { score, prayers, habits: [habitsDone, streakHabits.length], tasks: [tasksDone, tasks.length], reflected };
}

export type DhikrWidgetData = { state: DhikrState; item: DhikrItem; list: DhikrItem[] };

export async function getDhikrWidgetData(): Promise<DhikrWidgetData> {
  const [state, list] = await Promise.all([getDhikr(), getDhikrList()]);
  return { state, list, item: list.find((d) => d.id === state.selected) ?? list[0]! };
}

/** One tap on the widget's circle; wraps to 1 after the target like the in-app counter. */
export async function tapDhikrFromWidget(): Promise<void> {
  const { state, item } = await getDhikrWidgetData();
  const count = state.count >= item.target ? 1 : state.count + 1;
  await saveDhikr({ ...state, selected: item.id, count, todayTotal: state.todayTotal + 1 });
}

/** Switch to the next dhikr in the user's list. */
export async function nextDhikrFromWidget(): Promise<void> {
  const { state, list, item } = await getDhikrWidgetData();
  const i = list.findIndex((d) => d.id === item.id);
  await saveDhikr({ ...state, selected: list[(i + 1) % list.length]!.id, count: 0 });
}
