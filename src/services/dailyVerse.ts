import AsyncStorage from '@react-native-async-storage/async-storage';
import { format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getCache, setCache } from '../db/repos';
import { MOOD_REF_POOLS, MOODS, type MoodId } from '../data/spiritualMoods';

/** Arabic + English (Asad) ayah for the Today card, picked for today's mood when one is set. */

const MOOD_KEY = '@power_app_mood_today';
/** Without a mood: the hand-picked verses from every mood, not any of the 6,236 (some are hard without context). */
const ALL_REFS = [...new Set(Object.values(MOOD_REF_POOLS).flatMap((p) => p.map((r) => r.quranRef)))];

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

/** Today's verse; `fresh` picks another at random and keeps it for the rest of the day. */
export async function loadDailyVerse(db: SQLiteDatabase | null, mood: MoodId | null, fresh = false): Promise<DailyVerse> {
  const day = todayKey();
  const cacheKey = `daily_verse_${day}_${mood ?? 'none'}`;
  if (db && !fresh) {
    const raw = await getCache(db, cacheKey);
    if (raw) {
      try {
        return JSON.parse(raw) as DailyVerse;
      } catch {
        /* refetch */
      }
    }
  }

  // Same verse all day: seeded by date (+ mood), unless asked for a fresh one.
  const seed = fresh ? Math.floor(Math.random() * 1e9) : hash(day + (mood ?? ''));
  const pool = mood ? MOOD_REF_POOLS[mood].map((r) => r.quranRef) : ALL_REFS;
  const ref = pool[seed % pool.length]!;

  try {
    const res = await fetch(`https://api.alquran.cloud/v1/ayah/${ref}/editions/quran-uthmani,en.asad`);
    if (!res.ok) throw new Error('ayah http');
    const json = (await res.json()) as { data?: EditionRow[] };
    const [ar, en] = json.data ?? [];
    if (!ar?.text || !en?.text) throw new Error('ayah shape');
    const verse: DailyVerse = {
      arabic: ar.text,
      // Asad's translation can open mid-sentence with a dash.
      english: en.text.replace(/^[\s\-–—]+/, ''),
      ref: `${en.surah.englishName} ${en.surah.number}:${en.numberInSurah}`,
      mood,
    };
    if (db) await setCache(db, cacheKey, JSON.stringify(verse));
    return verse;
  } catch {
    return { ...FALLBACK, mood };
  }
}
