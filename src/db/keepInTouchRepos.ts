import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { KeepInTouchLogRow, KeepInTouchRow, KitEvery, KitHow, KitRemind } from '../services/keepInTouch';

export type KeepInTouchData = { contacts: KeepInTouchRow[]; logs: KeepInTouchLogRow[] };
export type ContactInput = { name: string; how: KitHow; every: KitEvery; remind: KitRemind; note: string | null };

export async function getKeepInTouch(db: SQLiteDatabase): Promise<KeepInTouchData> {
  const [contacts, logs] = await Promise.all([
    db.getAllAsync<KeepInTouchRow>('SELECT * FROM keep_in_touch ORDER BY created_at'),
    db.getAllAsync<KeepInTouchLogRow>('SELECT * FROM keep_in_touch_logs ORDER BY day DESC'),
  ]);
  return { contacts, logs };
}

export async function addContact(db: SQLiteDatabase, input: ContactInput): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  await db.runAsync(
    'INSERT INTO keep_in_touch (id, name, how, every, remind, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, input.name, input.how, input.every, input.remind, input.note, t, t],
  );
  return id;
}

export async function updateContact(db: SQLiteDatabase, id: string, input: ContactInput): Promise<void> {
  await db.runAsync('UPDATE keep_in_touch SET name = ?, how = ?, every = ?, remind = ?, note = ?, updated_at = ? WHERE id = ?', [
    input.name,
    input.how,
    input.every,
    input.remind,
    input.note,
    Date.now(),
    id,
  ]);
}

export async function deleteContact(db: SQLiteDatabase, id: string): Promise<void> {
  // Plain statements, so sync carries both deletes.
  await db.runAsync('DELETE FROM keep_in_touch_logs WHERE contact_id = ?', [id]);
  await db.runAsync('DELETE FROM keep_in_touch WHERE id = ?', [id]);
}

/** Logs a call, message or visit on `day` (once per day). Returns the log's id, for undo. */
export async function logContact(db: SQLiteDatabase, contactId: string, day: string): Promise<string> {
  const had = await db.getFirstAsync<{ id: string }>('SELECT id FROM keep_in_touch_logs WHERE contact_id = ? AND day = ?', [contactId, day]);
  if (had) return had.id;
  const id = Crypto.randomUUID();
  await db.runAsync('INSERT INTO keep_in_touch_logs (id, contact_id, day, updated_at) VALUES (?, ?, ?, ?)', [id, contactId, day, Date.now()]);
  return id;
}

export async function removeContactLog(db: SQLiteDatabase, logId: string): Promise<void> {
  await db.runAsync('DELETE FROM keep_in_touch_logs WHERE id = ?', [logId]);
}
