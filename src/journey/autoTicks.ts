import { addDays, parseISO } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getFardPrayersForDay } from '../db/prayerRepos';
import type { FardPrayerKey, FardPrayerLogRow } from '../db/types';
import { getAfterSalah, getDhikr, getDhikrList } from '../services/deenLocal';
import type { ItemNeed } from './types';

/**
 * Journey never asks for what the app already knows: prayers come from the salah log, tasbih from
 * After-salah and dhikr from the Deen tab counter. Each place is ticked once.
 */

export const ALL_PRAYERS: FardPrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export type DeenTonight = {
  logged: Partial<Record<FardPrayerKey, FardPrayerLogRow>>;
  required: FardPrayerKey[];
  /** Every required prayer logged (on time, if the camp asks for it). */
  prayersOk: boolean;
  /** Tasbih finished after every required prayer, from After-salah. */
  afterSalahOk: boolean;
  dhikr: { label: string; count: number; target: number } | null;
  /** All the auto parts of the line are done, so the "rest" tick can start on. */
  restAuto: boolean;
};

export async function deenTonight(db: SQLiteDatabase, day: string, need: ItemNeed): Promise<DeenTonight> {
  const [logged, after, dhikrState, list] = await Promise.all([
    getFardPrayersForDay(db, day),
    getAfterSalah(),
    getDhikr(),
    getDhikrList(),
  ]);
  const required = (need.prayers ?? []).filter((p): p is FardPrayerKey => (ALL_PRAYERS as string[]).includes(p));
  const prayed = (p: FardPrayerKey) => {
    const s = logged[p]?.status;
    return need.onTime ? s === 'on_time' : s === 'on_time' || s === 'late';
  };
  const prayersOk = required.every(prayed);
  const afterSalahOk = required.length > 0 && required.every((p) => after.done.includes(p));
  let dhikr: DeenTonight['dhikr'] = null;
  if (need.dhikr) {
    const wanted = need.dhikr.label.toLowerCase();
    const item = list.find((d) => d.label.toLowerCase() === wanted);
    dhikr = { label: need.dhikr.label, count: item ? dhikrState.byItem?.[item.id] ?? 0 : 0, target: need.dhikr.count };
  }
  return { logged, required, prayersOk, afterSalahOk, dhikr, restAuto: afterSalahOk && (!dhikr || dhikr.count >= dhikr.target) };
}

/** Learning sessions this week = days you worked in a course (module updates), Monday to Sunday. */
export async function courseSessionsInWeek(db: SQLiteDatabase, weekMonday: string): Promise<number> {
  const from = parseISO(weekMonday).getTime();
  const to = addDays(parseISO(weekMonday), 7).getTime();
  const rows = await db.getAllAsync<{ d: string }>(
    `SELECT DISTINCT date(updated_at / 1000, 'unixepoch', 'localtime') AS d FROM course_modules WHERE updated_at >= ? AND updated_at < ?`,
    [from, to],
  );
  return rows.length;
}
