import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { addDays, format, subDays } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { areaState, dayKey, parseJson } from '../journey/engine';
import type {
  AreaKey,
  JourneyAreaRow,
  JourneyItemRow,
  JourneyLevelUpRow,
  JourneyNightRow,
  JourneyWeekRow,
  NightStatus,
  WeekStatus,
} from '../journey/types';

export type JourneyData = {
  areas: JourneyAreaRow[];
  items: JourneyItemRow[];
  nights: JourneyNightRow[];
  weeks: JourneyWeekRow[];
  /** Camps climbed that haven't been celebrated yet. */
  unseen: JourneyLevelUpRow[];
};

/** Areas taken out of Journey for good. Their rows stay in the database but never show. */
const REMOVED_AREAS: AreaKey[] = ['people', 'learning', 'selfcare'];

export async function getJourney(db: SQLiteDatabase, now = new Date()): Promise<JourneyData> {
  const since = format(subDays(now, 70), 'yyyy-MM-dd');
  const [allAreas, allItems, allNights, allWeeks, unseen] = await Promise.all([
    db.getAllAsync<JourneyAreaRow>('SELECT * FROM journey_areas ORDER BY sort_order'),
    db.getAllAsync<JourneyItemRow>('SELECT * FROM journey_items ORDER BY area, level, sort_order'),
    db.getAllAsync<JourneyNightRow>('SELECT * FROM journey_nights WHERE day >= ?', [since]),
    db.getAllAsync<JourneyWeekRow>('SELECT * FROM journey_weeks WHERE week >= ?', [since]),
    db.getAllAsync<JourneyLevelUpRow>('SELECT * FROM journey_levelups WHERE seen = 0 ORDER BY at'),
  ]);
  const shown = (x: { area: AreaKey }) => !REMOVED_AREAS.includes(x.area);
  return {
    areas: allAreas.filter(shown),
    items: allItems.filter(shown),
    nights: allNights.filter(shown),
    weeks: allWeeks.filter(shown),
    unseen,
  };
}

export async function upsertNight(
  db: SQLiteDatabase,
  area: AreaKey,
  day: string,
  status: NightStatus,
  answers: Record<string, unknown>,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO journey_nights (area, day, status, answers_json, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(area, day) DO UPDATE SET status = excluded.status, answers_json = excluded.answers_json, updated_at = excluded.updated_at`,
    [area, day, status, JSON.stringify(answers), Date.now()],
  );
}

/** One more (or one fewer) done this week for a weekly area. */
export async function addWeekTap(db: SQLiteDatabase, area: AreaKey, week: string, delta: number): Promise<void> {
  await db.runAsync(
    `INSERT INTO journey_weeks (area, week, taps, status, updated_at) VALUES (?, ?, MAX(0, ?), NULL, ?)
     ON CONFLICT(area, week) DO UPDATE SET taps = MAX(0, taps + ?), updated_at = excluded.updated_at`,
    [area, week, delta, Date.now(), delta],
  );
}

/** Taps that come from elsewhere in the app (e.g. course sessions), never lower than what was tapped by hand. */
export async function raiseWeekTaps(db: SQLiteDatabase, area: AreaKey, week: string, taps: number): Promise<void> {
  await db.runAsync(
    `INSERT INTO journey_weeks (area, week, taps, status, updated_at) VALUES (?, ?, ?, NULL, ?)
     ON CONFLICT(area, week) DO UPDATE SET taps = MAX(taps, excluded.taps), updated_at = excluded.updated_at
     WHERE excluded.taps > journey_weeks.taps`,
    [area, week, taps, Date.now()],
  );
}

async function writeTargetTaps(
  db: SQLiteDatabase,
  area: AreaKey,
  week: string,
  key: string,
  next: (current: number) => number,
): Promise<void> {
  const row = await db.getFirstAsync<{ target_taps: string | null }>('SELECT target_taps FROM journey_weeks WHERE area = ? AND week = ?', [area, week]);
  const taps = parseJson<Record<string, number>>(row?.target_taps) ?? {};
  const value = Math.max(0, next(taps[key] ?? 0));
  if (value === (taps[key] ?? 0) && row) return;
  taps[key] = value;
  await db.runAsync(
    `INSERT INTO journey_weeks (area, week, taps, status, target_taps, updated_at) VALUES (?, ?, 0, NULL, ?, ?)
     ON CONFLICT(area, week) DO UPDATE SET target_taps = excluded.target_taps, updated_at = excluded.updated_at`,
    [area, week, JSON.stringify(taps), Date.now()],
  );
}

/** One more (or one fewer) for one target of a weekly line ('' is the line's single counter), noted on `day` for the day strip. */
export async function addTargetTap(db: SQLiteDatabase, area: AreaKey, week: string, key: string, delta: number, day: string): Promise<void> {
  if (!key) await addWeekTap(db, area, week, delta);
  else await writeTargetTaps(db, area, week, key, (n) => n + delta);
  const row = await db.getFirstAsync<{ day_taps: string | null }>('SELECT day_taps FROM journey_weeks WHERE area = ? AND week = ?', [area, week]);
  const days = parseJson<Record<string, number>>(row?.day_taps) ?? {};
  days[day] = Math.max(0, (days[day] ?? 0) + delta);
  await db.runAsync('UPDATE journey_weeks SET day_taps = ?, updated_at = ? WHERE area = ? AND week = ?', [JSON.stringify(days), Date.now(), area, week]);
}

/** A target's taps from elsewhere in the app (Learning's course sessions), never lower than what was tapped by hand. */
export async function raiseTargetTaps(db: SQLiteDatabase, area: AreaKey, week: string, key: string, taps: number): Promise<void> {
  if (!key) return raiseWeekTaps(db, area, week, taps);
  await writeTargetTaps(db, area, week, key, (n) => Math.max(n, taps));
}

/** Exact taps for areas fed only by the night check-in (Self-care's routine nights). */
export async function setWeekTaps(db: SQLiteDatabase, area: AreaKey, week: string, taps: number): Promise<void> {
  await db.runAsync(
    `INSERT INTO journey_weeks (area, week, taps, status, updated_at) VALUES (?, ?, ?, NULL, ?)
     ON CONFLICT(area, week) DO UPDATE SET taps = excluded.taps, updated_at = excluded.updated_at`,
    [area, week, taps, Date.now()],
  );
}

export async function setWeekStatus(db: SQLiteDatabase, area: AreaKey, week: string, status: WeekStatus): Promise<void> {
  await db.runAsync(
    `INSERT INTO journey_weeks (area, week, taps, status, updated_at) VALUES (?, ?, 0, ?, ?)
     ON CONFLICT(area, week) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
    [area, week, status, Date.now()],
  );
}

export async function setMilestoneDone(db: SQLiteDatabase, id: string, done: boolean): Promise<void> {
  const t = Date.now();
  await db.runAsync('UPDATE journey_items SET done_at = ?, updated_at = ? WHERE id = ?', [done ? t : null, t, id]);
}

const JOURNEY_START_KEY = '@power_app_journey_start';
/** Day 1 of the journey (synced setting); before it's set, the earliest camp start. */
export async function getJourneyStart(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(JOURNEY_START_KEY);
  } catch {
    return null;
  }
}

/** Starts the journey: every area still on camp 1 begins counting from `day`. */
export async function startJourney(db: SQLiteDatabase, day: string): Promise<void> {
  await db.runAsync('UPDATE journey_areas SET camp_started = ?, updated_at = ? WHERE camp = 1', [day, Date.now()]);
  await AsyncStorage.setItem(JOURNEY_START_KEY, day);
}

/**
 * Starts the journey over from `day`: every area back to camp 1, and all nights, weeks, taps, ticked
 * tasks and level-ups cleared. The ladders and the salah log stay. Plain deletes, so sync carries them.
 */
export async function resetJourney(db: SQLiteDatabase, day: string): Promise<void> {
  const t = Date.now();
  await db.runAsync('DELETE FROM journey_nights');
  await db.runAsync('DELETE FROM journey_weeks');
  await db.runAsync('DELETE FROM journey_levelups');
  await db.runAsync("UPDATE journey_items SET done_at = NULL, skipped_at = NULL, updated_at = ? WHERE kind = 'milestone' AND (done_at IS NOT NULL OR skipped_at IS NOT NULL)", [t]);
  await db.runAsync('UPDATE journey_areas SET camp = 1, camp_started = ?, updated_at = ?', [day, t]);
  await AsyncStorage.setItem(JOURNEY_START_KEY, day);
}

/**
 * Climbs every area whose camp is complete, one camp at a time (the next camp starts counting tomorrow).
 * Returns the new level-ups so the screen can celebrate them.
 */
export async function evaluateJourney(db: SQLiteDatabase, data: JourneyData, now = new Date()): Promise<JourneyLevelUpRow[]> {
  const today = dayKey(now);
  // The night that finishes a camp belongs to it; the next camp counts from tomorrow.
  const nextStart = dayKey(addDays(now, 1));
  const ups: JourneyLevelUpRow[] = [];
  for (const area of data.areas) {
    if (area.camp_started > today) continue;
    const st = areaState(area, data.items, data.nights, data.weeks, today);
    if (!st.canClimb) continue;
    const up: JourneyLevelUpRow = { id: Crypto.randomUUID(), area: area.area, from_camp: area.camp, to_camp: area.camp + 1, at: now.getTime(), seen: 0 };
    // Plain statements, not a transaction: sync may hold one open, and a stray level-up record is harmless.
    await db.runAsync('UPDATE journey_areas SET camp = ?, camp_started = ?, updated_at = ? WHERE area = ? AND camp = ?', [
      up.to_camp,
      nextStart,
      up.at,
      area.area,
      up.from_camp,
    ]);
    await db.runAsync('INSERT INTO journey_levelups (id, area, from_camp, to_camp, at, seen) VALUES (?, ?, ?, ?, ?, 0)', [
      up.id,
      up.area,
      up.from_camp,
      up.to_camp,
      up.at,
    ]);
    ups.push(up);
  }
  return ups;
}

export async function markLevelUpsSeen(db: SQLiteDatabase, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db.runAsync(`UPDATE journey_levelups SET seen = 1 WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
}
