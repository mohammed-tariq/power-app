import type { SQLiteDatabase } from 'expo-sqlite';

import { setWeekTaps, upsertNight } from '../db/journeyRepos';
import { parseJson, weekKey } from './engine';
import type { AreaKey, JourneyNightRow, NightStatus } from './types';

/**
 * Tonight's answers and how they count, shared by the night check-in sheet and the area cards on
 * Journey home, so ticking in either place gives the same night.
 */
export type NightAnswers = { rest: boolean; cigs: number; pmo: boolean | null; routine: boolean; hard: boolean };

/** Deen: the camp's prayers, then the rest of the line (or just the prayers on a hard day). */
export function deenStatus(prayersOk: boolean, a: Pick<NightAnswers, 'rest' | 'hard'>): NightStatus {
  if (!prayersOk) return 'miss';
  if (a.rest) return 'full';
  return a.hard ? 'hard' : 'miss';
}

/** Habits: within the cigarette limit and PMO-free (unanswered doesn't count yet). */
export function habitStatus(a: Pick<NightAnswers, 'cigs' | 'pmo' | 'hard'>, maxCigs: number): NightStatus {
  if (a.cigs > maxCigs || a.pmo !== true) return 'miss';
  return a.hard ? 'hard' : 'full';
}

/**
 * Habits on a night as it counts: anything not logged is no cigarettes and PMO-free (unlogged is a
 * yes), so only a slip you log brings a number down.
 */
export function habitsOn(nights: JourneyNightRow[], day: string): { cigs: number; pmo: boolean; hard: boolean; logged: boolean } {
  const n = nights.find((x) => x.area === 'habits' && x.day === day);
  const a = parseJson<Partial<NightAnswers>>(n?.answers_json) ?? {};
  return { cigs: a.cigs ?? 0, pmo: a.pmo ?? true, hard: a.hard ?? false, logged: !!n };
}

export const habitsKept = (h: { cigs: number; pmo: boolean }, maxCigs: number) => h.cigs <= maxCigs && h.pmo;

/** Saves a night's cigarettes and PMO answer (tonight or an earlier night you're fixing). */
export async function saveHabitsNight(
  db: SQLiteDatabase,
  day: string,
  next: { cigs: number; pmo: boolean; hard: boolean },
  maxCigs: number,
): Promise<void> {
  await upsertNight(db, 'habits', day, habitStatus(next, maxCigs), next);
}

/** What was already answered tonight for an area. */
export function savedAnswers(nights: JourneyNightRow[], area: AreaKey, day: string): Partial<NightAnswers> {
  return parseJson<Partial<NightAnswers>>(nights.find((n) => n.area === area && n.day === day)?.answers_json) ?? {};
}

/** Self-care's night routine: the night itself, and the week's count it feeds. */
export async function saveRoutine(db: SQLiteDatabase, day: string, routine: boolean, nights: JourneyNightRow[]): Promise<void> {
  await upsertNight(db, 'selfcare', day, routine ? 'full' : 'miss', { routine });
  const week = weekKey(day);
  const others = nights.filter((n) => n.area === 'selfcare' && n.day >= week && n.day !== day && n.status !== 'miss').length;
  await setWeekTaps(db, 'selfcare', week, others + (routine ? 1 : 0));
}
