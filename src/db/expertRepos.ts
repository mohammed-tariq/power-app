import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * How an expert behaves: an advisor gives advice from its profile; a writer rewrites whatever you paste in better English;
 * an applications expert answers job-application questions from your CVs; a deen expert answers questions of faith
 * from the Quran and Sunnah, with references.
 */
export type ExpertKind = 'advisor' | 'writer' | 'applications' | 'deen' | 'coach';

/** A mini AI advisor for one part of life (hair, skin, career…). `profile` is markdown: what it knows about the user. */
export type ExpertRow = {
  id: string;
  name: string;
  emoji: string;
  kind: ExpertKind;
  /** One line on what it helps with; shapes its instructions. */
  focus: string | null;
  profile: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

const SEEDED_KEY = '@power_app_experts_seeded';

/** Starter experts. Fixed ids, so two phones seeding at once can't make duplicates. */
const STARTERS: Pick<ExpertRow, 'id' | 'name' | 'emoji' | 'focus'>[] = [
  { id: 'expert_hair', name: 'Hair', emoji: '💇', focus: 'Hair care, hair loss and scalp health, products and routines' },
  { id: 'expert_skin', name: 'Skin', emoji: '🧴', focus: 'Skincare, acne and skin concerns, products and routines' },
];

export async function seedStarterExperts(db: SQLiteDatabase): Promise<void> {
  if (await AsyncStorage.getItem(SEEDED_KEY)) return;
  const t = Date.now();
  for (const [i, e] of STARTERS.entries()) {
    await db.runAsync(
      'INSERT OR IGNORE INTO experts (id, name, emoji, focus, profile, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
      [e.id, e.name, e.emoji, e.focus, i, t, t],
    );
  }
  await AsyncStorage.setItem(SEEDED_KEY, '1');
}

export const COACH_ID = 'expert_coach';

/** The health and routine coach: one fixed expert, made the first time it's opened. */
export async function ensureCoachExpert(db: SQLiteDatabase): Promise<void> {
  const t = Date.now();
  await db.runAsync(
    "INSERT OR IGNORE INTO experts (id, name, emoji, kind, focus, profile, sort_order, created_at, updated_at) VALUES (?, 'Coach', '💪', 'coach', 'Sleep, food, movement and routine, from your Fitbit and plan', NULL, -1, ?, ?)",
    [COACH_ID, t, t],
  );
}

export async function getExperts(db: SQLiteDatabase): Promise<ExpertRow[]> {
  return db.getAllAsync<ExpertRow>('SELECT * FROM experts ORDER BY sort_order, created_at');
}

export async function getExpert(db: SQLiteDatabase, id: string): Promise<ExpertRow | null> {
  return db.getFirstAsync<ExpertRow>('SELECT * FROM experts WHERE id = ?', [id]);
}

export async function insertExpert(db: SQLiteDatabase, input: Pick<ExpertRow, 'name' | 'emoji' | 'focus'> & { kind?: ExpertKind }): Promise<string> {
  const id = Crypto.randomUUID();
  const t = Date.now();
  const n = await db.getFirstAsync<{ m: number }>('SELECT COALESCE(MAX(sort_order), -1) + 1 AS m FROM experts');
  await db.runAsync(
    'INSERT INTO experts (id, name, emoji, kind, focus, profile, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)',
    [id, input.name, input.emoji, input.kind ?? 'advisor', input.focus, n?.m ?? 0, t, t],
  );
  return id;
}

export async function updateExpert(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<ExpertRow, 'name' | 'emoji' | 'kind' | 'focus' | 'profile'>>,
): Promise<void> {
  const cur = await getExpert(db, id);
  if (!cur) return;
  const n = { ...cur, ...patch };
  await db.runAsync('UPDATE experts SET name = ?, emoji = ?, kind = ?, focus = ?, profile = ?, updated_at = ? WHERE id = ?', [
    n.name,
    n.emoji,
    n.kind,
    n.focus,
    n.profile,
    Date.now(),
    id,
  ]);
}

export async function deleteExpert(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM experts WHERE id = ?', [id]);
}

/** Facts in a profile: its bullet lines. */
/** One-tap follow-ups under an expert's latest reply. "Copy" copies the reply; the rest are sent as a message. */
export const QUICK_REPLIES: Record<ExpertKind, string[]> = {
  advisor: ['Copy', 'More detail'],
  writer: ['Copy', 'Shorter', 'More formal', 'Friendlier', 'Funny', 'Bullet points', 'Grammar only'],
  applications: ['Copy', 'Shorter', 'More detail', 'More formal', 'Frontend role', 'Full stack role', 'FDE role'],
  deen: ['Copy', 'More evidence', 'Madhab views', 'Simpler'],
  coach: ['Copy', 'Make it easier', 'Why?'],
};

export const profileFacts = (profile: string | null) => (profile ?? '').split('\n').filter((l) => /^\s*[-*•]\s+\S/.test(l)).length;

/** Adds one bullet under a heading in the profile, creating the heading if needed. */
export function addToProfile(profile: string | null, fact: string, section = 'Notes'): string {
  const lines = (profile ?? '').trim() ? (profile ?? '').trim().split('\n') : [];
  const head = lines.findIndex((l) => l.replace(/^#+\s*/, '').trim().toLowerCase() === section.trim().toLowerCase() && /^#+\s/.test(l));
  const bullet = `- ${fact.trim()}`;
  if (head < 0) return [...lines, ...(lines.length ? [''] : []), `## ${section}`, bullet].join('\n');
  let end = head + 1;
  while (end < lines.length && !/^#+\s/.test(lines[end]!)) end++;
  while (end > head + 1 && !lines[end - 1]!.trim()) end--;
  return [...lines.slice(0, end), bullet, ...lines.slice(end)].join('\n');
}
