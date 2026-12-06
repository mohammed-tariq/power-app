import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { supabase } from '../services/supabase';
import { SYNC_TABLES } from './syncTables';

/**
 * "Start fresh": deletes the user's tracking data everywhere while keeping the library (books, videos, their
 * analyses, flashcards and chats), courses and settings. Local deletes go through the sync triggers, so the
 * cloud copy and other phones are cleared on the next sync.
 */

const KEEP_TABLES = new Set(['library_items', 'flashcards', 'courses', 'course_modules']);
/** Not synced, but still personal data. */
const LOCAL_TABLES = ['inspiration_cache'];

/** Synced settings that hold progress rather than preferences; they're removed here and in the cloud. */
const RESET_SYNCED_KEYS = [
  '@power_app_khatm_juz',
  '@power_app_bedtime',
  '@power_app_dhikr_list',
  '@power_app_zakat_inputs',
  '@power_app_hadith_progress',
  '@power_app_streak_shield',
  '@power_app_week_focus',
  '@power_app_quit_celebrated',
];
/** Phone-only state (dhikr counts, Ask AI chats, cached AI review, today's mood). */
const RESET_LOCAL_KEYS = [
  '@power_app_dhikr',
  '@power_app_salawat',
  '@power_app_after_salah',
  '@power_app_mood_today',
  '@power_app_ai_weekly',
  '@power_app_ai_chats',
  '@power_app_ai_chat_current',
  '@power_app_ai_chat',
];

export async function resetData(db: SQLiteDatabase): Promise<void> {
  // Children before parents (SYNC_TABLES lists parents first), so every row gets its own delete trigger.
  const tables = [...SYNC_TABLES].reverse().filter((t) => !KEEP_TABLES.has(t.name));
  await db.withTransactionAsync(async () => {
    for (const t of tables) await db.runAsync(`DELETE FROM ${t.name}`);
    for (const t of LOCAL_TABLES) await db.runAsync(`DELETE FROM ${t}`);
  });

  await AsyncStorage.multiRemove([...RESET_SYNCED_KEYS, ...RESET_LOCAL_KEYS]);

  // Removed settings would otherwise come back to a phone that downloads everything; mark them deleted in the cloud.
  const { data } = (await supabase?.auth.getSession()) ?? { data: null };
  const userId = data?.session?.user.id;
  if (supabase && userId) {
    const rows = RESET_SYNCED_KEYS.map((k) => ({
      user_id: userId,
      tbl: 'kv',
      pk: k,
      data: null,
      deleted: true,
      client_changed_at: Date.now(),
    }));
    const { error } = await supabase.from('sync_rows').upsert(rows, { onConflict: 'user_id,tbl,pk' });
    if (error) throw new Error(error.message);
    const snapKey = '@power_app_sync_kv_snapshot';
    const snap = JSON.parse((await AsyncStorage.getItem(snapKey)) ?? '{}') as Record<string, string | null>;
    for (const k of RESET_SYNCED_KEYS) delete snap[k];
    await AsyncStorage.setItem(snapKey, JSON.stringify(snap));
  }
}
