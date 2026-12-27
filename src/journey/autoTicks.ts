import { addDays, format, parseISO, subDays } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getFardPrayersForDay, getFardPrayersInRange } from '../db/prayerRepos';
import type { FardPrayerKey, FardPrayerLogRow } from '../db/types';
import { getAfterSalah, getDhikr, getDhikrList } from '../services/deenLocal';
import { dayKey, gateFor } from './engine';
import { getQadha } from './qadha';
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

export type PrayerGate = {
  required: FardPrayerKey[];
  onTime: boolean;
  /** Days with every required prayer logged, in the window since the level began. */
  kept: number;
  need: number;
  window: number;
  met: boolean;
  /** Every day of the window, oldest first: kept, missed, today (not kept yet) or still to come.
   * `qadha`: kept by making the prayers up later. `twice`: missed right after another missed day. */
  days: { day: string; state: 'kept' | 'missed' | 'today' | 'later'; qadha?: boolean; twice?: boolean }[];
  /** Extra days needed for missing two (or more) days in a row; already added to `need`. */
  penalty: number;
};

/**
 * Deen is the one thing you can't carry forward: moving up needs this level's prayers (from Deen's
 * line) on `need` of the last `window` days, counted from the day the level began. It reads the salah
 * log straight, so a day counts even if Journey wasn't opened that night.
 */
export async function prayerGate(db: SQLiteDatabase, level: number, levelStart: string, today: string, need: ItemNeed): Promise<PrayerGate> {
  const { window, need: needed } = gateFor(level, 'night');
  const required = (need.prayers ?? []).filter((p): p is FardPrayerKey => (ALL_PRAYERS as string[]).includes(p));
  const back = dayKey(subDays(parseISO(today), window - 1));
  const from = levelStart > back ? levelStart : back;
  const rows = from <= today ? await getFardPrayersInRange(db, from, today) : [];
  const ok = (s: string) => (need.onTime ? s === 'on_time' : s === 'on_time' || s === 'late');
  const qadha = await getQadha();
  const byDay = new Map<string, Set<string>>();
  for (const r of rows) if (ok(r.status) || qadha.has(`${r.day}:${r.prayer}`)) byDay.set(r.day, (byDay.get(r.day) ?? new Set()).add(r.prayer));
  const keptOn = (day: string) => required.every((p) => byDay.get(day)?.has(p));
  const madeUp = (day: string) => required.some((p) => qadha.has(`${day}:${p}`));
  const days: PrayerGate['days'] = [];
  for (let k = 0; k < window; k++) {
    const day = dayKey(addDays(parseISO(from), k));
    const state = day > today ? 'later' : keptOn(day) ? 'kept' : day === today ? 'today' : 'missed';
    // Never miss twice: a miss right after a miss is marked, and each one asks for one more day.
    const twice = state === 'missed' && days[k - 1]?.state === 'missed';
    days.push({ day, state, qadha: state === 'kept' && madeUp(day), twice });
  }
  const penalty = days.filter((d) => d.twice).length;
  const required2 = Math.min(window, needed + penalty);
  const kept = required.length ? days.filter((d) => d.state === 'kept').length : required2;
  return { required, onTime: !!need.onTime, kept, need: required2, window, met: kept >= required2, days, penalty };
}

/** "Dhuhr + Asr", "All 5 prayers on time": the prayers a gate asks for, in words. */
export function prayersText(g: Pick<PrayerGate, 'required' | 'onTime'>): string {
  const names = g.required.length === 5 ? 'All 5 prayers' : g.required.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' + ');
  return g.onTime ? `${names} on time` : names;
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

/**
 * Body targets the Fitbit already knows (through Health Connect), for the week starting `week`:
 * leg or cardio workouts, gym sessions, runs, nights asleep by 1 AM and 5,000-step days.
 * Raised only, never lowered below what was tapped by hand. Also ticks "Fitbit shares steps and sleep".
 */
export async function fitbitBodyTicks(db: SQLiteDatabase, week: string): Promise<void> {
  const { healthDays, asleepBy1, cardioDay, gymDay, workoutsOf } = await import('../services/health');
  const end = format(addDays(parseISO(week), 6), 'yyyy-MM-dd');
  const days = await healthDays(db, week, end);
  if (!days.length) return;
  const count = (f: (d: (typeof days)[number]) => boolean) => days.filter(f).length;
  const ticks: Record<string, number> = {
    legs: count(cardioDay),
    gym: count(gymDay),
    run: count((d) => workoutsOf(d).some((w) => w.minutes >= 10 && /running|jog/.test(w.type))),
    sleep: count(asleepBy1),
    steps: count((d) => (d.steps ?? 0) >= 5000),
  };
  const { raiseTargetTaps } = await import('../db/journeyRepos');
  for (const [key, n] of Object.entries(ticks)) if (n > 0) await raiseTargetTaps(db, 'body', week, key, n);
  const fitbit = await db.getFirstAsync<{ done_at: number | null }>("SELECT done_at FROM journey_items WHERE id = 'bo6'");
  if (fitbit && !fitbit.done_at && days.some((d) => d.steps) && days.some((d) => d.sleep_min)) {
    const t = Date.now();
    await db.runAsync("UPDATE journey_items SET done_at = ?, updated_at = ? WHERE id = 'bo6'", [t, t]);
  }
}
