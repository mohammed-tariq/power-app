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
