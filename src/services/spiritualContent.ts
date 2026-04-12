import { format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getCache, setCache } from '../db/repos';
import type { MoodId } from '../data/spiritualMoods';
import {
  MOOD_FALLBACK_POOLS,
  MOOD_REF_POOLS,
  type MoodSpiritualRef,
} from '../data/spiritualMoods';

const HADITH_CDN = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions';

export type DailyHadithPayload = {
  text: string;
  source: string;
  hadithNumber: number;
  fetchedAt: number;
};

type HadithJson = {
  metadata?: { name?: string };
  hadiths?: { hadithnumber: number; text: string }[];
};

type AyahJson = {
  data?: Array<{
    text: string;
    surah: { englishName: string };
    numberInSurah: number;
  }>;
};

function hashDateKey(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h;
}

/** Deterministic hadith number per local calendar day (Sahih al-Bukhari). */
function dailyBukhariNumber(): number {
  const key = format(new Date(), 'yyyy-MM-dd');
  const h = hashDateKey(key);
  return (h % 6000) + 1;
}

export async function fetchHadithFromApi(
  edition: string,
  num: number,
): Promise<{ text: string; source: string } | null> {
  const primary = `${HADITH_CDN}/${edition}/${num}.json`;
  const fallback = `${HADITH_CDN}/${edition}/${num}.min.json`;
  for (const url of [primary, fallback]) {
    try {
      const res = await fetch(url, {
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      });
      if (!res.ok) continue;
      const json = (await res.json()) as HadithJson;
      const row = json.hadiths?.[0];
      if (!row?.text) continue;
      const book = json.metadata?.name ?? edition;
      return { text: row.text, source: `${book} · Hadith ${row.hadithnumber}` };
    } catch {
      /* try next */
    }
  }
  return null;
}

export async function fetchDailyHadithFresh(): Promise<DailyHadithPayload> {
  let n = dailyBukhariNumber();
  const edition = 'eng-bukhari';
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const got = await fetchHadithFromApi(edition, n);
    if (got) {
      return {
        text: got.text,
        source: got.source,
        hadithNumber: n,
        fetchedAt: Date.now(),
      };
    }
    n = (n % 6000) + 1;
  }
  const fallback = await fetchHadithFromApi(edition, 1);
  if (fallback) {
    return {
      text: fallback.text,
      source: fallback.source,
      hadithNumber: 1,
      fetchedAt: Date.now(),
    };
  }
  return {
    text:
      'The deeds are considered by the intentions, and every person will get the reward according to what he has intended.',
    source: 'Sahih al-Bukhari (offline fallback)',
    hadithNumber: 1,
    fetchedAt: Date.now(),
  };
}

const DAILY_CACHE_PREFIX = 'spiritual_daily_hadith_';

export async function loadDailyHadith(
  db: SQLiteDatabase | null,
  forceRefresh = false,
): Promise<DailyHadithPayload> {
  const dateKey = format(new Date(), 'yyyy-MM-dd');
  const cacheKey = `${DAILY_CACHE_PREFIX}${dateKey}`;

  if (!forceRefresh && db) {
    const raw = await getCache(db, cacheKey);
    if (raw) {
      try {
        return JSON.parse(raw) as DailyHadithPayload;
      } catch {
        /* fetch */
      }
    }
  }

  const payload = await fetchDailyHadithFresh();
  if (db) {
    await setCache(db, cacheKey, JSON.stringify(payload));
  }
  return payload;
}

export async function fetchAyahEnAsad(ref: string): Promise<{
  text: string;
  surah: string;
  ayahInSurah: number;
} | null> {
  const parts = ref.trim().split(':');
  if (parts.length !== 2) return null;
  const surah = Number(parts[0]);
  const ayah = Number(parts[1]);
  if (!Number.isFinite(surah) || !Number.isFinite(ayah)) return null;
  const url = `https://api.alquran.cloud/v1/ayah/${surah}:${ayah}/editions/en.asad?cb=${Date.now()}`;
  try {
    const res = await fetch(url, {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as AyahJson;
    const row = json.data?.[0];
    if (!row?.text) return null;
    return {
      text: row.text,
      surah: row.surah.englishName,
      ayahInSurah: row.numberInSurah,
    };
  } catch {
    return null;
  }
}

function pickRandomRef(mood: MoodId): MoodSpiritualRef {
  const pool = MOOD_REF_POOLS[mood];
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx]!;
}

function pickRandomFallback(mood: MoodId) {
  const pool = MOOD_FALLBACK_POOLS[mood];
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx]!;
}

export type MoodContentPayload = {
  mood: MoodId;
  ayah: { text: string; surah: string; ayahInSurah: number; ref: string };
  hadith: { text: string; source: string };
  usedFallback: boolean;
};

export async function loadMoodContent(mood: MoodId): Promise<MoodContentPayload> {
  const refs = pickRandomRef(mood);
  const fb = pickRandomFallback(mood);

  const [ayahApi, hadithApi] = await Promise.all([
    fetchAyahEnAsad(refs.quranRef),
    fetchHadithFromApi(refs.hadith.edition, refs.hadith.num),
  ]);

  const usedFallback = !ayahApi || !hadithApi;

  return {
    mood,
    ayah: ayahApi
      ? {
          text: ayahApi.text,
          surah: ayahApi.surah,
          ayahInSurah: ayahApi.ayahInSurah,
          ref: refs.quranRef,
        }
      : {
          text: fb.ayah,
          surah: fb.ayahLabel,
          ayahInSurah: 0,
          ref: refs.quranRef,
        },
    hadith: hadithApi
      ? { text: hadithApi.text, source: hadithApi.source }
      : { text: fb.hadith, source: fb.hadithLabel },
    usedFallback,
  };
}
