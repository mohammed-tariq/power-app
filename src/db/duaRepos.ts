import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

// ── Dua journal ──────────────────────────────────────────────────────────

export type DuaRow = {
  id: string;
  text: string;
  /** Who or what it's for, e.g. "Mum's health", "Job". */
  about: string | null;
  note: string | null;
  answered_at: number | null;
  /** How it was answered, in the user's words. */
  answered_note: string | null;
  created_at: number;
  updated_at: number;
};

/** Open duas first (newest first), then answered ones (most recently answered first). */
export async function getDuas(db: SQLiteDatabase): Promise<DuaRow[]> {
  return db.getAllAsync<DuaRow>(
    'SELECT * FROM duas ORDER BY (answered_at IS NOT NULL) ASC, COALESCE(answered_at, created_at) DESC',
  );
}

export async function insertDua(db: SQLiteDatabase, input: { text: string; about?: string | null; note?: string | null }): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  await db.runAsync('INSERT INTO duas (id, text, about, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
    id,
    input.text,
    input.about ?? null,
    input.note ?? null,
    t,
    t,
  ]);
  return id;
}

export async function updateDua(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<DuaRow, 'text' | 'about' | 'note' | 'answered_at' | 'answered_note'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<DuaRow>('SELECT * FROM duas WHERE id = ?', [id]);
  if (!cur) return;
  const n = { ...cur, ...patch };
  await db.runAsync(
    'UPDATE duas SET text = ?, about = ?, note = ?, answered_at = ?, answered_note = ?, updated_at = ? WHERE id = ?',
    [n.text, n.about, n.note, n.answered_at, n.answered_note, Date.now(), id],
  );
}

export async function deleteDua(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM duas WHERE id = ?', [id]);
}

export async function getDuaCounts(db: SQLiteDatabase): Promise<{ total: number; answered: number }> {
  const r = await db.getFirstAsync<{ total: number; answered: number }>(
    'SELECT COUNT(*) AS total, COALESCE(SUM(answered_at IS NOT NULL), 0) AS answered FROM duas',
  );
  return { total: r?.total ?? 0, answered: r?.answered ?? 0 };
}
