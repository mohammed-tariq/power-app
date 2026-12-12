import AsyncStorage from '@react-native-async-storage/async-storage';
import { format } from 'date-fns';

/**
 * Small per-device Deen state (dhikr counts, khatm progress, bedtime checklist).
 * Kept in AsyncStorage rather than SQLite: it's tiny, single-row, and needs no queries.
 */

const DHIKR_KEY = '@power_app_dhikr';
/** The user's dhikr list (presets plus their own). Synced; the daily counts are not. */
export const DHIKR_LIST_KEY = '@power_app_dhikr_list';
const KHATM_KEY = '@power_app_khatm_juz';
const BEDTIME_KEY = '@power_app_bedtime';

const todayKey = () => format(new Date(), 'yyyy-MM-dd');

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const writeJson = (key: string, v: unknown) => AsyncStorage.setItem(key, JSON.stringify(v));

// ── Dhikr ────────────────────────────────────────────────────────────────

export type DhikrItem = { id: string; label: string; arabic: string; target: number };

export const DHIKR_PRESETS: DhikrItem[] = [
  { id: 'subhanallah', label: 'SubhanAllah', arabic: 'سُبْحَانَ اللَّهِ', target: 33 },
  { id: 'alhamdulillah', label: 'Alhamdulillah', arabic: 'الْحَمْدُ لِلَّهِ', target: 33 },
  { id: 'allahuakbar', label: 'Allahu Akbar', arabic: 'اللَّهُ أَكْبَرُ', target: 34 },
  { id: 'astaghfirullah', label: 'Astaghfirullah', arabic: 'أَسْتَغْفِرُ اللَّهَ', target: 100 },
];

/** Quick picks offered when adding a dhikr. */
export const DHIKR_SUGGESTIONS: Omit<DhikrItem, 'id'>[] = [
  { label: 'La ilaha illallah', arabic: 'لَا إِلَٰهَ إِلَّا اللَّهُ', target: 100 },
  { label: 'SubhanAllahi wa bihamdihi', arabic: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ', target: 100 },
  { label: 'Salawat', arabic: 'اللَّهُمَّ صَلِّ عَلَىٰ مُحَمَّدٍ', target: 100 },
  { label: 'La hawla wa la quwwata illa billah', arabic: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ', target: 33 },
  { label: 'Hasbunallahu wa ni‘mal wakil', arabic: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ', target: 33 },
  { label: 'SubhanAllahi al-‘Azim', arabic: 'سُبْحَانَ اللَّهِ الْعَظِيمِ', target: 33 },
];

export async function getDhikrList(): Promise<DhikrItem[]> {
  const list = await readJson<DhikrItem[]>(DHIKR_LIST_KEY, DHIKR_PRESETS);
  return Array.isArray(list) && list.length ? list : DHIKR_PRESETS;
}

export const saveDhikrList = (list: DhikrItem[]) => writeJson(DHIKR_LIST_KEY, list);

/** `selected` is a DhikrItem id; `preset` is the old index-based field, read once for migration. */
/** `byItem` counts today's taps per dhikr id, so Journey can read "100× SubhanAllahi wa bihamdihi". */
export type DhikrState = {
  day: string;
  selected: string;
  count: number;
  todayTotal: number;
  byItem?: Record<string, number>;
  preset?: number;
};

export async function getDhikr(): Promise<DhikrState> {
  const s = await readJson<DhikrState>(DHIKR_KEY, { day: todayKey(), selected: DHIKR_PRESETS[0]!.id, count: 0, todayTotal: 0 });
  const selected = s.selected ?? DHIKR_PRESETS[s.preset ?? 0]?.id ?? DHIKR_PRESETS[0]!.id;
  // New day: keep the chosen dhikr, clear the counts.
  return s.day === todayKey() ? { ...s, selected } : { day: todayKey(), selected, count: 0, todayTotal: 0, byItem: {} };
}

/** One counted tap on dhikr `id`: today's total and that dhikr's own count go up. */
export const withTap = (s: DhikrState, id: string, count: number): DhikrState => ({
  ...s,
  selected: id,
  count,
  todayTotal: s.todayTotal + 1,
  byItem: { ...(s.byItem ?? {}), [id]: (s.byItem?.[id] ?? 0) + 1 },
});

export const saveDhikr = ({ preset: _old, ...s }: DhikrState) => writeJson(DHIKR_KEY, s);

// ── Khatm ────────────────────────────────────────────────────────────────

/** Juz completed so far (0–30). */
export const getKhatmJuz = () => readJson<number>(KHATM_KEY, 0);
export const saveKhatmJuz = (juz: number) => writeJson(KHATM_KEY, Math.max(0, Math.min(30, juz)));

// ── Before sleep ─────────────────────────────────────────────────────────

export type BedtimeItem = { id: string; text: string; note: string };
type BedtimeState = { items: BedtimeItem[]; day: string; done: string[] };

const DEFAULT_BEDTIME: BedtimeItem[] = [
  { id: 'witr', text: 'Witr', note: 'after Isha' },
  { id: 'mulk', text: 'Surah Al-Mulk', note: '3 min' },
  { id: 'adhkar', text: 'Evening adhkar', note: '5 min' },
  { id: 'wudu', text: 'Wudu before bed', note: '' },
  { id: 'phone', text: 'Phone away, Fajr alarm set', note: '' },
];

export async function getBedtime(): Promise<{ items: BedtimeItem[]; done: Set<string> }> {
  const s = await readJson<BedtimeState>(BEDTIME_KEY, { items: DEFAULT_BEDTIME, day: todayKey(), done: [] });
  return { items: s.items, done: new Set(s.day === todayKey() ? s.done : []) };
}

export async function saveBedtime(items: BedtimeItem[], done: Set<string>): Promise<void> {
  await writeJson(BEDTIME_KEY, { items, day: todayKey(), done: [...done] });
}

// ── After-salah tasbeeh ──────────────────────────────────────────────────

const AFTER_SALAH_KEY = '@power_app_after_salah';

/** Today's 33/33/34 after each prayer: which prayers are finished (or skipped) and where the current run is. */
export type AfterSalahState = { day: string; done: string[]; run: { prayer: string; step: number; count: number } | null };

export async function getAfterSalah(): Promise<AfterSalahState> {
  const s = await readJson<AfterSalahState>(AFTER_SALAH_KEY, { day: todayKey(), done: [], run: null });
  return s.day === todayKey() ? s : { day: todayKey(), done: [], run: null };
}

export const saveAfterSalah = (s: AfterSalahState) => writeJson(AFTER_SALAH_KEY, s);

// ── Friday salawat ───────────────────────────────────────────────────────

const SALAWAT_KEY = '@power_app_salawat';

/** Salawat sent for the Jumu'ah on `friday` (YYYY-MM-DD). */
export type SalawatState = { friday: string; count: number; goal: number };

export async function getSalawat(friday: string): Promise<SalawatState> {
  const s = await readJson<SalawatState | null>(SALAWAT_KEY, null);
  return s?.friday === friday ? s : { friday, count: 0, goal: s?.goal ?? 1000 };
}

export const saveSalawat = (s: SalawatState) => writeJson(SALAWAT_KEY, s);
