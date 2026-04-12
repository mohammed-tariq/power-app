import type { SQLiteDatabase } from 'expo-sqlite';
import * as Crypto from 'expo-crypto';

import type { SpiritualRoutineMode, SpiritualRoutineRow } from './types';

function now() {
  return Date.now();
}

export type SpiritualRoutineWithToday = SpiritualRoutineRow & {
  today_done: number;
};

export async function getSpiritualRoutinesWithToday(
  db: SQLiteDatabase,
  day: string,
): Promise<SpiritualRoutineWithToday[]> {
  const rows = await db.getAllAsync<SpiritualRoutineRow & { today_done: number }>(
    `SELECT r.*, COALESCE(p.count_done, 0) AS today_done
     FROM spiritual_routines r
     LEFT JOIN spiritual_daily_progress p ON p.routine_id = r.id AND p.day = ?
     ORDER BY r.sort_order ASC, r.created_at ASC`,
    [day],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    mode: r.mode as SpiritualRoutineMode,
    target_per_day: r.target_per_day,
    sort_order: r.sort_order,
    created_at: r.created_at,
    updated_at: r.updated_at,
    today_done: Number(r.today_done ?? 0),
  }));
}

export async function insertSpiritualRoutine(
  db: SQLiteDatabase,
  input: {
    title: string;
    mode: SpiritualRoutineMode;
    target_per_day: number;
  },
): Promise<SpiritualRoutineRow> {
  const id = Crypto.randomUUID();
  const t = now();
  const target = input.mode === 'once' ? 1 : Math.max(2, Math.min(999, Math.floor(input.target_per_day)));
  const sort = await db.getFirstAsync<{ m: number }>(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS m FROM spiritual_routines',
  );
  const sort_order = sort?.m ?? 0;
  await db.runAsync(
    `INSERT INTO spiritual_routines (id, title, mode, target_per_day, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, input.title.trim(), input.mode, target, sort_order, t, t],
  );
  const row = await db.getFirstAsync<SpiritualRoutineRow>('SELECT * FROM spiritual_routines WHERE id = ?', [id]);
  if (!row) throw new Error('insertSpiritualRoutine failed');
  return { ...row, mode: row.mode as SpiritualRoutineMode };
}

export async function updateSpiritualRoutine(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<SpiritualRoutineRow, 'title' | 'mode' | 'target_per_day'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<SpiritualRoutineRow>('SELECT * FROM spiritual_routines WHERE id = ?', [id]);
  if (!cur) return;
  const t = now();
  const mode = (patch.mode ?? cur.mode) as SpiritualRoutineMode;
  let target = patch.target_per_day ?? cur.target_per_day;
  if (mode === 'once') {
    target = 1;
  } else {
    target = Math.max(2, Math.min(999, Math.floor(target)));
  }
  const title = patch.title != null ? patch.title.trim() : cur.title;
  await db.runAsync(
    `UPDATE spiritual_routines SET title = ?, mode = ?, target_per_day = ?, updated_at = ? WHERE id = ?`,
    [title, mode, target, t, id],
  );
}

export async function deleteSpiritualRoutine(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM spiritual_routines WHERE id = ?', [id]);
}

/** Set today's count (clamped 0..target). */
export async function setSpiritualDayProgress(
  db: SQLiteDatabase,
  routineId: string,
  day: string,
  countDone: number,
  target: number,
): Promise<void> {
  const n = Math.max(0, Math.min(target, Math.floor(countDone)));
  const t = now();
  const existing = await db.getFirstAsync<{ routine_id: string }>(
    'SELECT routine_id FROM spiritual_daily_progress WHERE routine_id = ? AND day = ?',
    [routineId, day],
  );
  if (existing) {
    await db.runAsync(
      'UPDATE spiritual_daily_progress SET count_done = ?, updated_at = ? WHERE routine_id = ? AND day = ?',
      [n, t, routineId, day],
    );
  } else {
    await db.runAsync(
      'INSERT INTO spiritual_daily_progress (routine_id, day, count_done, updated_at) VALUES (?, ?, ?, ?)',
      [routineId, day, n, t],
    );
  }
}

/** Toggle once-per-day: 0 <-> 1 */
export async function toggleSpiritualOnce(
  db: SQLiteDatabase,
  routineId: string,
  day: string,
): Promise<void> {
  const cur = await db.getFirstAsync<{ count_done: number }>(
    'SELECT count_done FROM spiritual_daily_progress WHERE routine_id = ? AND day = ?',
    [routineId, day],
  );
  const done = Number(cur?.count_done ?? 0);
  const next = done >= 1 ? 0 : 1;
  await setSpiritualDayProgress(db, routineId, day, next, 1);
}

export async function adjustSpiritualCount(
  db: SQLiteDatabase,
  routineId: string,
  day: string,
  delta: number,
  target: number,
): Promise<void> {
  const cur = await db.getFirstAsync<{ count_done: number }>(
    'SELECT count_done FROM spiritual_daily_progress WHERE routine_id = ? AND day = ?',
    [routineId, day],
  );
  const base = Number(cur?.count_done ?? 0);
  await setSpiritualDayProgress(db, routineId, day, base + delta, target);
}
