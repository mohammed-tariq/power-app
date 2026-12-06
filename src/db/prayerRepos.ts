import * as Crypto from 'expo-crypto';
import { endOfMonth, format, parseISO } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { FardPrayerKey, FardPrayerStatus, FardPrayerLogRow, TahajjudMonthRow, TahajjudSlotRow } from './types';

function now() {
  return Date.now();
}

export async function upsertFardPrayer(
  db: SQLiteDatabase,
  day: string,
  prayer: FardPrayerKey,
  status: FardPrayerStatus,
): Promise<void> {
  const t = now();
  await db.runAsync(
    `INSERT INTO fard_prayer_log (day, prayer, status, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(day, prayer) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
    [day, prayer, status, t],
  );
}

export async function clearFardPrayer(db: SQLiteDatabase, day: string, prayer: FardPrayerKey): Promise<void> {
  await db.runAsync('DELETE FROM fard_prayer_log WHERE day = ? AND prayer = ?', [day, prayer]);
}

/** Logs from `fromDay` to `toDay` inclusive (YYYY-MM-DD). */
export async function getFardPrayersInRange(
  db: SQLiteDatabase,
  fromDay: string,
  toDay: string,
): Promise<FardPrayerLogRow[]> {
  return db.getAllAsync<FardPrayerLogRow>(
    'SELECT * FROM fard_prayer_log WHERE day >= ? AND day <= ? ORDER BY day ASC',
    [fromDay, toDay],
  );
}

export async function getFardPrayersForDay(
  db: SQLiteDatabase,
  day: string,
): Promise<Partial<Record<FardPrayerKey, FardPrayerLogRow>>> {
  const rows = await db.getAllAsync<FardPrayerLogRow>(
    'SELECT * FROM fard_prayer_log WHERE day = ?',
    [day],
  );
  const map: Partial<Record<FardPrayerKey, FardPrayerLogRow>> = {};
  for (const r of rows) {
    map[r.prayer as FardPrayerKey] = r;
  }
  return map;
}

export async function getTahajjudMonth(
  db: SQLiteDatabase,
  month: string,
): Promise<TahajjudMonthRow | null> {
  return db.getFirstAsync<TahajjudMonthRow>('SELECT * FROM tahajjud_month WHERE month = ?', [month]);
}

/** Ensure DB rows for slots 0..target-1; trim if target shrinks. */
export async function setTahajjudMonthTarget(
  db: SQLiteDatabase,
  month: string,
  targetCount: number,
): Promise<void> {
  const t = now();
  const existing = await getTahajjudMonth(db, month);
  if (existing) {
    await db.runAsync(
      'UPDATE tahajjud_month SET target_count = ?, updated_at = ? WHERE month = ?',
      [targetCount, t, month],
    );
  } else {
    await db.runAsync(
      'INSERT INTO tahajjud_month (month, target_count, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [month, targetCount, t, t],
    );
  }

  const slots = await db.getAllAsync<{ slot_index: number }>(
    'SELECT slot_index FROM tahajjud_slot WHERE month = ? ORDER BY slot_index',
    [month],
  );
  const have = new Set(slots.map((s) => s.slot_index));
  for (let i = 0; i < targetCount; i += 1) {
    if (!have.has(i)) {
      const id = Crypto.randomUUID();
      await db.runAsync(
        'INSERT INTO tahajjud_slot (id, month, slot_index, completed_at) VALUES (?, ?, ?, NULL)',
        [id, month, i],
      );
    }
  }
  await db.runAsync('DELETE FROM tahajjud_slot WHERE month = ? AND slot_index >= ?', [
    month,
    targetCount,
  ]);
}

export async function getTahajjudSlotsForMonth(
  db: SQLiteDatabase,
  month: string,
): Promise<TahajjudSlotRow[]> {
  return db.getAllAsync<TahajjudSlotRow>(
    'SELECT * FROM tahajjud_slot WHERE month = ? ORDER BY slot_index ASC',
    [month],
  );
}

export async function toggleTahajjudSlot(
  db: SQLiteDatabase,
  slotId: string,
): Promise<void> {
  const row = await db.getFirstAsync<{ completed_at: number | null }>(
    'SELECT completed_at FROM tahajjud_slot WHERE id = ?',
    [slotId],
  );
  if (!row) return;
  const next = row.completed_at == null ? now() : null;
  await db.runAsync('UPDATE tahajjud_slot SET completed_at = ? WHERE id = ?', [next, slotId]);
}

/** Per-fard counts for `month` (yyyy-MM). */
export type FardMonthlyStatRow = {
  prayer: FardPrayerKey;
  on_time: number;
  late: number;
  missed: number;
};

const FARD_ORDER: FardPrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export async function getFardMonthlyStats(
  db: SQLiteDatabase,
  monthKey: string,
): Promise<FardMonthlyStatRow[]> {
  const start = `${monthKey}-01`;
  const end = format(endOfMonth(parseISO(`${monthKey}-01T12:00:00`)), 'yyyy-MM-dd');
  const rows = await db.getAllAsync<{ prayer: string; status: string; cnt: number }>(
    `SELECT prayer, status, COUNT(*) AS cnt FROM fard_prayer_log
     WHERE day >= ? AND day <= ?
     GROUP BY prayer, status`,
    [start, end],
  );
  const map = new Map<string, { on_time: number; late: number; missed: number }>();
  for (const k of FARD_ORDER) {
    map.set(k, { on_time: 0, late: 0, missed: 0 });
  }
  for (const r of rows) {
    const m = map.get(r.prayer);
    if (!m) continue;
    const cnt = Number(r.cnt);
    if (r.status === 'on_time') m.on_time = cnt;
    else if (r.status === 'late') m.late = cnt;
    else if (r.status === 'missed') m.missed = cnt;
  }
  return FARD_ORDER.map((prayer) => {
    const s = map.get(prayer)!;
    return { prayer, ...s };
  });
}

/** Count of calendar days in the month that have at least one fard log. */
export async function getFardMonthlyDaysWithLogs(
  db: SQLiteDatabase,
  monthKey: string,
): Promise<number> {
  const start = `${monthKey}-01`;
  const end = format(endOfMonth(parseISO(`${monthKey}-01T12:00:00`)), 'yyyy-MM-dd');
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(DISTINCT day) AS n FROM fard_prayer_log WHERE day >= ? AND day <= ?`,
    [start, end],
  );
  return rowsNumber(row?.n);
}

function rowsNumber(v: unknown): number {
  if (v == null) return 0;
  return Number(v);
}

/** Tahajjud slots completed vs total for the month (if no month row, total is 0). */
export async function getTahajjudMonthlyCompletion(
  db: SQLiteDatabase,
  month: string,
): Promise<{ completed: number; total: number }> {
  const slots = await getTahajjudSlotsForMonth(db, month);
  const completed = slots.filter((s) => s.completed_at != null).length;
  return { completed, total: slots.length };
}
