import AsyncStorage from '@react-native-async-storage/async-storage';
import { format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getCache, setCache } from '../db/repos';
import { MOOD_REF_POOLS, MOODS, type MoodId } from '../data/spiritualMoods';

/** Arabic + English (Asad) ayah for the Today card, picked for today's mood when one is set. */

const MOOD_KEY = '@power_app_mood_today';
const TOTAL_AYAHS = 6236;

export type DailyVerse = {
  arabic: string;
  english: string;
  /** "Ash-Sharh 94:6" */
  ref: string;
  mood: MoodId | null;
};

const FALLBACK: DailyVerse = {
  arabic: 'إِنَّ مَعَ الْعُسْرِ يُسْرًا',
  english: 'Indeed, with hardship comes ease.',
  ref: 'Ash-Sharh 94:6',
  mood: null,
};

function hash(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h;
}

const todayKey = () => format(new Date(), 'yyyy-MM-dd');

/** Mood picked today on the Deen screen (cleared automatically the next day). */
export async function getTodayMood(): Promise<MoodId | null> {
  try {
    const raw = await AsyncStorage.getItem(MOOD_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { day: string; mood: MoodId };
    return v.day === todayKey() ? v.mood : null;
  } catch {
    return null;
  }
}

export async function setTodayMood(mood: MoodId): Promise<void> {
  await AsyncStorage.setItem(MOOD_KEY, JSON.stringify({ day: todayKey(), mood }));
}

export function moodLabel(mood: MoodId): string {
  return MOODS.find((m) => m.id === mood)?.label ?? mood;
}

type EditionRow = { text: string; numberInSurah: number; surah: { englishName: string; number: number } };

export async function loadDailyVerse(db: SQLiteDatabase | null, mood: MoodId | null): Promise<DailyVerse> {
  const day = todayKey();
  const cacheKey = `daily_verse_${day}_${mood ?? 'none'}`;
  if (db) {
    const raw = await getCache(db, cacheKey);
    if (raw) {
      try {
        return JSON.parse(raw) as DailyVerse;
      } catch {
        /* refetch */
      }
    }
  }

  // Same verse all day: seeded by date (+ mood).
  const ref = mood
    ? MOOD_REF_POOLS[mood][hash(day + mood) % MOOD_REF_POOLS[mood].length]!.quranRef
    : String((hash(day) % TOTAL_AYAHS) + 1);

  try {
    const res = await fetch(`https://api.alquran.cloud/v1/ayah/${ref}/editions/quran-uthmani,en.asad`);
    if (!res.ok) throw new Error('ayah http');
    const json = (await res.json()) as { data?: EditionRow[] };
    const [ar, en] = json.data ?? [];
    if (!ar?.text || !en?.text) throw new Error('ayah shape');
    const verse: DailyVerse = {
      arabic: ar.text,
      english: en.text,
      ref: `${en.surah.englishName} ${en.surah.number}:${en.numberInSurah}`,
      mood,
    };
    if (db) await setCache(db, cacheKey, JSON.stringify(verse));
    return verse;
  } catch {
    return { ...FALLBACK, mood };
  }
}
