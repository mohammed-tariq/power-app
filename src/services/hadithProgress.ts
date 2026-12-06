import AsyncStorage from '@react-native-async-storage/async-storage';

import type { CollectionId } from './hadith';

/** Last hadith reached per collection ("Continue" and "N of M" in the reader). */
const KEY = '@power_app_hadith_progress';

export type ReadingPosition = { section: number; number: number };

export async function getReadingProgress(): Promise<Partial<Record<CollectionId, ReadingPosition>>> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<CollectionId, ReadingPosition>>) : {};
  } catch {
    return {};
  }
}

/** Only moves forward, so scrolling back to re-read doesn't lose your place. */
export async function setReadingProgress(c: CollectionId, pos: ReadingPosition): Promise<void> {
  const all = await getReadingProgress();
  const cur = all[c];
  if (cur && cur.number >= pos.number) return;
  await AsyncStorage.setItem(KEY, JSON.stringify({ ...all, [c]: pos }));
}
