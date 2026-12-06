import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

export type RoutineKind = 'person' | 'thing';

export type RoutineRow = {
  id: string;
  title: string;
  kind: RoutineKind;
  /** Due window: nudge from min_days after the last time, overdue after max_days. */
  min_days: number;
  max_days: number;
  nudge: string | null;
  phone: string | null;
  created_at: number;
};

export type RoutineLogRow = { id: string; routine_id: string; at: number; note: string | null };

export async function getRoutines(db: SQLiteDatabase): Promise<RoutineRow[]> {
  return db.getAllAsync<RoutineRow>('SELECT * FROM routines ORDER BY created_at ASC');
}

export async function insertRoutine(
  db: SQLiteDatabase,
  input: Omit<RoutineRow, 'id' | 'created_at'>,
  lastDoneAt: number | null,
): Promise<string> {
  const id = Crypto.randomUUID();
  await db.runAsync(
    'INSERT INTO routines (id, title, kind, min_days, max_days, nudge, phone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, input.title, input.kind, input.min_days, input.max_days, input.nudge, input.phone, Date.now()],
  );
  if (lastDoneAt != null) await logRoutine(db, id, null, lastDoneAt);
  return id;
}

export async function deleteRoutine(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM routines WHERE id = ?', [id]);
}

export async function logRoutine(db: SQLiteDatabase, routineId: string, note: string | null, at = Date.now()): Promise<string> {
  const id = Crypto.randomUUID();
  await db.runAsync('INSERT INTO routine_logs (id, routine_id, at, note) VALUES (?, ?, ?, ?)', [id, routineId, at, note]);
  return id;
}

export async function setRoutineLogNote(db: SQLiteDatabase, logId: string, note: string | null): Promise<void> {
  await db.runAsync('UPDATE routine_logs SET note = ? WHERE id = ?', [note, logId]);
}

export async function getRoutineLogs(db: SQLiteDatabase, routineId?: string): Promise<RoutineLogRow[]> {
  return routineId
    ? db.getAllAsync<RoutineLogRow>('SELECT * FROM routine_logs WHERE routine_id = ? ORDER BY at DESC', [routineId])
    : db.getAllAsync<RoutineLogRow>('SELECT * FROM routine_logs ORDER BY at DESC');
}

// ── Daily reflection ─────────────────────────────────────────────────────

export type ReflectionRow = { day: string; mood: number; note: string | null; updated_at: number };

export async function upsertReflection(db: SQLiteDatabase, day: string, mood: number, note: string | null = null): Promise<void> {
  await db.runAsync(
    `INSERT INTO daily_reflections (day, mood, note, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET mood = excluded.mood, note = COALESCE(excluded.note, daily_reflections.note), updated_at = excluded.updated_at`,
    [day, mood, note, Date.now()],
  );
}

export async function getReflections(db: SQLiteDatabase, fromDay: string, toDay: string): Promise<ReflectionRow[]> {
  return db.getAllAsync<ReflectionRow>('SELECT * FROM daily_reflections WHERE day >= ? AND day <= ? ORDER BY day ASC', [fromDay, toDay]);
}
