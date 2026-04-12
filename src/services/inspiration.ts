import type { SQLiteDatabase } from 'expo-sqlite';
import { getCache, setCache } from '../db/repos';

export type InspirationPayload = {
  quote: { text: string; author: string };
  ayah: { text: string; surah: string; ayahInSurah: number };
  fetchedAt: number;
};

const CACHE_KEY = 'home_inspiration';
const CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours — balances freshness vs offline use

const FALLBACK_QUOTE = {
  text: 'Small steps every day are better than a perfect plan you never start.',
  author: 'Power App',
};

const FALLBACK_AYAH = {
  text: 'Indeed, Allah is with those who are patient.',
  surah: "Al-Baqarah",
  ayahInSurah: 153,
};

async function fetchQuote(): Promise<{ text: string; author: string }> {
  try {
    const res = await fetch(`https://zenquotes.io/api/random?cb=${Date.now()}`, {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    });
    if (!res.ok) throw new Error('quote http');
    const data = (await res.json()) as { q: string; a: string }[];
    const row = data[0];
    if (!row?.q) throw new Error('quote shape');
    return { text: row.q.replace(/"/g, '"'), author: row.a || 'Unknown' };
  } catch {
    return FALLBACK_QUOTE;
  }
}

type AyahEditionRow = {
  text: string;
  surah: { englishName: string; name: string };
  numberInSurah: number;
};

async function fetchAyah(): Promise<{ text: string; surah: string; ayahInSurah: number }> {
  try {
    // RN fetch may cache GET responses; random ayah would repeat until cache expires.
    // Cache-bust + no-cache headers so each pull-to-refresh hits the network.
    const url = `https://api.alquran.cloud/v1/ayah/random/editions/en.asad?cb=${Date.now()}`;
    const res = await fetch(url, {
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) throw new Error('ayah http');
    const json = (await res.json()) as {
      data?: AyahEditionRow | AyahEditionRow[];
    };
    // API returns `data` as an array of editions for this endpoint — use first translation row.
    const raw = json.data;
    const d = Array.isArray(raw) ? raw[0] : raw;
    if (!d?.text) throw new Error('ayah shape');
    return {
      text: d.text,
      surah: d.surah.englishName || d.surah.name,
      ayahInSurah: d.numberInSurah,
    };
  } catch {
    return FALLBACK_AYAH;
  }
}

/** Loads quote + ayah; uses SQLite cache when fresh so the home screen stays fast offline. */
export async function loadInspiration(
  db: SQLiteDatabase | null,
  forceRefresh = false,
): Promise<InspirationPayload> {
  const now = Date.now();
  if (!forceRefresh && db) {
    const raw = await getCache(db, CACHE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as InspirationPayload;
        if (now - parsed.fetchedAt < CACHE_TTL_MS) return parsed;
      } catch {
        /* ignore */
      }
    }
  }

  const [quote, ayah] = await Promise.all([fetchQuote(), fetchAyah()]);
  const payload: InspirationPayload = { quote, ayah, fetchedAt: now };
  if (db) {
    await setCache(db, CACHE_KEY, JSON.stringify(payload));
  }
  return payload;
}
