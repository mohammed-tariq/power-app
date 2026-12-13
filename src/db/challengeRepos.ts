import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { ChallengeKind, ChallengeRow } from '../journey/challenges';

export type ChallengeData = { challenges: ChallengeRow[]; days: Record<string, string[]> };

export async function getChallenges(db: SQLiteDatabase): Promise<ChallengeData> {
  const [challenges, dayRows] = await Promise.all([
    db.getAllAsync<ChallengeRow>('SELECT * FROM challenges ORDER BY month DESC, created_at DESC'),
    db.getAllAsync<{ challenge_id: string; day: string }>('SELECT challenge_id, day FROM challenge_days'),
  ]);
  const days: Record<string, string[]> = {};
  for (const r of dayRows) (days[r.challenge_id] ??= []).push(r.day);
  return { challenges, days };
}

/** Starts a month's challenge, replacing any other for that month (with its ticks). */
export async function startChallenge(
  db: SQLiteDatabase,
  input: { month: string; title: string; detail: string | null; kind: ChallengeKind; start_day: string; end_day: string },
): Promise<void> {
  const old = await db.getAllAsync<{ id: string }>('SELECT id FROM challenges WHERE month = ?', [input.month]);
  for (const o of old) await deleteChallenge(db, o.id);
  const t = Date.now();
  await db.runAsync(
    `INSERT INTO challenges (id, month, title, detail, kind, start_day, end_day, done_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    [Crypto.randomUUID(), input.month, input.title, input.detail, input.kind, input.start_day, input.end_day, t, t],
  );
}

export async function deleteChallenge(db: SQLiteDatabase, id: string): Promise<void> {
  // Plain statements, so sync carries both deletes.
  await db.runAsync('DELETE FROM challenge_days WHERE challenge_id = ?', [id]);
  await db.runAsync('DELETE FROM challenges WHERE id = ?', [id]);
}

export async function setChallengeDay(db: SQLiteDatabase, id: string, day: string, done: boolean): Promise<void> {
  if (done) {
    await db.runAsync('INSERT OR IGNORE INTO challenge_days (challenge_id, day, updated_at) VALUES (?, ?, ?)', [id, day, Date.now()]);
  } else {
    await db.runAsync('DELETE FROM challenge_days WHERE challenge_id = ? AND day = ?', [id, day]);
  }
}

export async function setChallengeDone(db: SQLiteDatabase, id: string, done: boolean): Promise<void> {
  const t = Date.now();
  await db.runAsync('UPDATE challenges SET done_at = ?, updated_at = ? WHERE id = ?', [done ? t : null, t, id]);
}
