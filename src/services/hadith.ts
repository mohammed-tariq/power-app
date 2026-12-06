import * as FileSystem from 'expo-file-system/legacy';
import type { SQLiteDatabase } from 'expo-sqlite';

import { HADITH_SECTIONS } from '../data/hadithSections';
import { getCache, setCache } from '../db/repos';

/**
 * fawazahmed0/hadith-api (jsDelivr). Sections are cached in SQLite once read; whole English
 * collections can be downloaded to disk for offline keyword search.
 */

const CDN = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1';

export type CollectionId =
  | 'bukhari'
  | 'muslim'
  | 'abudawud'
  | 'tirmidhi'
  | 'nasai'
  | 'ibnmajah'
  | 'malik'
  | 'nawawi'
  | 'qudsi';

export const COLLECTIONS: { id: CollectionId; name: string; urdu: boolean }[] = [
  { id: 'bukhari', name: 'Sahih al-Bukhari', urdu: true },
  { id: 'muslim', name: 'Sahih Muslim', urdu: true },
  { id: 'abudawud', name: 'Sunan Abu Dawud', urdu: true },
  { id: 'tirmidhi', name: "Jami' at-Tirmidhi", urdu: true },
  { id: 'nasai', name: "Sunan an-Nasa'i", urdu: true },
  { id: 'ibnmajah', name: 'Sunan Ibn Majah', urdu: true },
  { id: 'malik', name: "Muwatta Malik", urdu: true },
  { id: 'nawawi', name: '40 Hadith of Nawawi', urdu: false },
  { id: 'qudsi', name: '40 Hadith Qudsi', urdu: false },
];

export const collectionName = (id: string) => COLLECTIONS.find((c) => c.id === id)?.name ?? id;

export type HadithLang = 'eng' | 'urd';

export type Hadith = {
  collection: CollectionId;
  number: number;
  text: string;
  arabic: string | null;
  grade: string | null;
  /** Book (section) number within the collection, when known. */
  book: number | null;
};

type RawHadith = {
  hadithnumber: number;
  text: string;
  grades?: { name: string; grade: string }[];
  reference?: { book: number; hadith: number };
};

type SectionJson = {
  metadata: { name: string; section: Record<string, string> };
  hadiths: RawHadith[];
};

export type SectionInfo = { number: number; title: string; first: number; last: number };

/** Bukhari and Muslim are sahih by consensus; others carry graders' verdicts (prefer Al-Albani). */
export function gradeOf(collection: string, grades?: { name: string; grade: string }[]): string | null {
  if (collection === 'bukhari' || collection === 'muslim') return 'Sahih';
  if (!grades?.length) return null;
  const g = grades.find((x) => x.name.includes('Albani')) ?? grades[0]!;
  return g.grade.trim();
}

export const isSahihGrade = (g: string | null) => !!g && /sahih/i.test(g) && !/da.?if/i.test(g);

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** jsDelivr sometimes 403s one variant (package-size limit), so try `.min.json` then `.json`. */
async function fetchEdition<T>(path: string): Promise<T | null> {
  return (await fetchJson<T>(`${CDN}/editions/${path}.min.json`)) ?? fetchJson<T>(`${CDN}/editions/${path}.json`);
}

async function cached<T>(db: SQLiteDatabase | null, key: string, load: () => Promise<T | null>): Promise<T | null> {
  if (db) {
    const raw = await getCache(db, key);
    if (raw) {
      try {
        return JSON.parse(raw) as T;
      } catch {
        /* refetch */
      }
    }
  }
  const v = await load();
  if (v && db) await setCache(db, key, JSON.stringify(v));
  return v;
}

/** Books of a collection (titles + hadith number range). Static, so it works offline. */
export function loadSections(collection: CollectionId): SectionInfo[] {
  return (HADITH_SECTIONS[collection] ?? []).map(([number, title, first, last]) => ({ number, title, first, last }));
}

/** Book containing a hadith number, for "continue reading" and detail links. */
export function sectionFor(collection: CollectionId, number: number): SectionInfo | null {
  return loadSections(collection).find((s) => number >= s.first && number <= s.last) ?? null;
}

/** One book with translation + Arabic merged by hadith number. */
export async function loadSection(
  db: SQLiteDatabase | null,
  collection: CollectionId,
  section: number,
  lang: HadithLang = 'eng',
): Promise<Hadith[]> {
  const [tr, ar] = await Promise.all([
    cached(db, `hadith_sec_${lang}_${collection}_${section}`, () =>
      fetchEdition<SectionJson>(`${lang}-${collection}/sections/${section}`),
    ),
    cached(db, `hadith_sec_ara_${collection}_${section}`, () =>
      fetchEdition<SectionJson>(`ara-${collection}/sections/${section}`),
    ),
  ]);
  if (!tr) return [];
  const arabic = new Map((ar?.hadiths ?? []).map((h) => [h.hadithnumber, h.text]));
  return tr.hadiths
    .filter((h) => h.text?.trim())
    .map((h) => ({
      collection,
      number: h.hadithnumber,
      text: h.text,
      arabic: arabic.get(h.hadithnumber) ?? null,
      grade: gradeOf(collection, h.grades),
      book: h.reference?.book ?? section,
    }));
}

type SingleJson = { hadiths?: RawHadith[] };

/** A single hadith (translation + Arabic). */
export async function loadHadith(db: SQLiteDatabase | null, collection: CollectionId, number: number): Promise<Hadith | null> {
  const key = `hadith_one_v2_${collection}_${number}`;
  if (db) {
    const raw = await getCache(db, key);
    if (raw) {
      try {
        return JSON.parse(raw) as Hadith;
      } catch {
        /* refetch */
      }
    }
  }
  const [en, ar] = await Promise.all([
    fetchEdition<SingleJson>(`eng-${collection}/${number}`),
    fetchEdition<SingleJson>(`ara-${collection}/${number}`),
  ]);
  const h = en?.hadiths?.[0];
  if (!h?.text) return null;
  const out: Hadith = {
    collection,
    number,
    text: h.text,
    arabic: ar?.hadiths?.[0]?.text ?? null,
    grade: gradeOf(collection, h.grades),
    book: h.reference?.book ?? null,
  };
  // Only cache complete results so a failed Arabic fetch is retried next time.
  if (db && out.arabic) await setCache(db, key, JSON.stringify(out));
  return out;
}

// ── Offline search ───────────────────────────────────────────────────────

const dir = `${FileSystem.documentDirectory}hadith/`;
const fileFor = (c: CollectionId) => `${dir}eng-${c}.json`;

export async function isDownloaded(c: CollectionId): Promise<boolean> {
  return (await FileSystem.getInfoAsync(fileFor(c))).exists;
}

export async function downloadCollection(c: CollectionId): Promise<boolean> {
  try {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    for (const ext of ['.min.json', '.json']) {
      const res = await FileSystem.downloadAsync(`${CDN}/editions/eng-${c}${ext}`, fileFor(c));
      if (res.status === 200) return true;
    }
    await FileSystem.deleteAsync(fileFor(c), { idempotent: true });
    return false;
  } catch {
    return false;
  }
}

const memo = new Map<CollectionId, RawHadith[]>();

async function readCollection(c: CollectionId): Promise<RawHadith[]> {
  const hit = memo.get(c);
  if (hit) return hit;
  try {
    const json = JSON.parse(await FileSystem.readAsStringAsync(fileFor(c))) as SectionJson;
    const list = json.hadiths.filter((h) => h.text?.trim());
    memo.set(c, list);
    return list;
  } catch {
    return [];
  }
}

export type SearchFilters = { sahihOnly: boolean; short: boolean };

/** Every query word must appear (case-insensitive). Results capped for rendering. */
export async function searchHadith(
  query: string,
  collections: CollectionId[],
  filters: SearchFilters,
  limit = 60,
): Promise<{ results: Hadith[]; total: number }> {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return { results: [], total: 0 };
  const results: Hadith[] = [];
  let total = 0;
  for (const c of collections) {
    for (const h of await readCollection(c)) {
      const t = h.text.toLowerCase();
      if (!words.every((w) => t.includes(w))) continue;
      const grade = gradeOf(c, h.grades);
      if (filters.sahihOnly && !isSahihGrade(grade)) continue;
      if (filters.short && h.text.length > 280) continue;
      total += 1;
      if (results.length < limit) results.push({ collection: c, number: h.hadithnumber, text: h.text, arabic: null, grade, book: h.reference?.book ?? null });
    }
  }
  return { results, total };
}
