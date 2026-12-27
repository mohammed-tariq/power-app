import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getFardPrayersForDay, upsertFardPrayer } from '../db/prayerRepos';
import type { FardPrayerKey } from '../db/types';

/** Prayers made up later (qadha), as "yyyy-MM-dd:asr". Synced. They save the day for the Journey gate. */
export const QADHA_KEY = '@power_app_qadha';

export async function getQadha(): Promise<Set<string>> {
  try {
    return new Set(JSON.parse((await AsyncStorage.getItem(QADHA_KEY)) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/**
 * Makes up a day's missing prayers: logs each as prayed late (so Deen counts it) and marks it qadha
 * (so the Journey strip shows ↺ and the day counts as kept).
 */
export async function makeUpDay(db: SQLiteDatabase, day: string, prayers: FardPrayerKey[]): Promise<number> {
  const logged = await getFardPrayersForDay(db, day);
  const q = await getQadha();
  let n = 0;
  for (const p of prayers) {
    // Only a real gap is made up; a prayer already logged as prayed stays as it is.
    const s = logged[p]?.status;
    if (s === 'on_time' || s === 'late') continue;
    await upsertFardPrayer(db, day, p, 'late');
    q.add(`${day}:${p}`);
    n++;
  }
  await AsyncStorage.setItem(QADHA_KEY, JSON.stringify([...q].slice(-1000)));
  return n;
}
