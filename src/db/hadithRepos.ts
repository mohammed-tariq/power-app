import type { SQLiteDatabase } from 'expo-sqlite';

export type HadithBookmarkRow = {
  key: string;
  collection: string;
  number: number;
  text_en: string;
  text_ar: string | null;
  grade: string | null;
  note: string | null;
  saved_at: number;
};

export const hadithKey = (collection: string, number: number) => `${collection}:${number}`;

export async function getHadithBookmarks(db: SQLiteDatabase): Promise<HadithBookmarkRow[]> {
  return db.getAllAsync<HadithBookmarkRow>('SELECT * FROM hadith_bookmarks ORDER BY saved_at DESC');
}

export async function getHadithBookmark(db: SQLiteDatabase, key: string): Promise<HadithBookmarkRow | null> {
  return db.getFirstAsync<HadithBookmarkRow>('SELECT * FROM hadith_bookmarks WHERE key = ?', [key]);
}

export async function saveHadithBookmark(
  db: SQLiteDatabase,
  input: Omit<HadithBookmarkRow, 'key' | 'saved_at' | 'note'> & { note?: string | null },
): Promise<void> {
  const key = hadithKey(input.collection, input.number);
  await db.runAsync(
    `INSERT INTO hadith_bookmarks (key, collection, number, text_en, text_ar, grade, note, saved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET note = COALESCE(excluded.note, hadith_bookmarks.note)`,
    [key, input.collection, input.number, input.text_en, input.text_ar, input.grade, input.note ?? null, Date.now()],
  );
}

export async function setHadithNote(db: SQLiteDatabase, key: string, note: string | null): Promise<void> {
  await db.runAsync('UPDATE hadith_bookmarks SET note = ? WHERE key = ?', [note, key]);
}

export async function deleteHadithBookmark(db: SQLiteDatabase, key: string): Promise<void> {
  await db.runAsync('DELETE FROM hadith_bookmarks WHERE key = ?', [key]);
}
