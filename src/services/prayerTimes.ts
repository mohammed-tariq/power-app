import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { addDays, format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getCache, setCache } from '../db/repos';
import type { FardPrayerKey } from '../db/types';

/**
 * Prayer times from AlAdhan (method 16 = Dubai, 18.2° Fajr/Isha). Not IACAD-official, so
 * per-prayer minute offsets let the user line it up with Dulook DXB / Awqaf.
 * A whole month is cached in SQLite so times keep working offline.
 */

const ALADHAN = 'https://api.aladhan.com/v1/calendar';
const METHOD_DUBAI = 16;
const COORDS_KEY = '@power_app_prayer_coords';
const OFFSETS_KEY = '@power_app_prayer_offsets';
const GPS_FAILED_KEY = '@power_app_gps_failed_at';

export const DUBAI = { latitude: 25.2048, longitude: 55.2708, label: 'Dubai' };

export type Coords = { latitude: number; longitude: number; label: string };

export const FARD_ORDER: { key: FardPrayerKey; name: string; short: string }[] = [
  { key: 'fajr', name: 'Fajr', short: 'F' },
  { key: 'dhuhr', name: 'Dhuhr', short: 'D' },
  { key: 'asr', name: 'Asr', short: 'A' },
  { key: 'maghrib', name: 'Maghrib', short: 'M' },
  { key: 'isha', name: 'Isha', short: 'I' },
];

export type PrayerOffsets = Record<FardPrayerKey, number>;
const ZERO_OFFSETS: PrayerOffsets = { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };

export type HijriDate = { day: number; month: string; monthNumber: number; year: number };

export type PrayerDay = {
  /** YYYY-MM-DD */
  day: string;
  /** Local times (ms) per fard prayer, offsets applied. */
  times: Record<FardPrayerKey, number>;
  sunrise: number;
  hijri: HijriDate | null;
};

type AladhanDay = {
  timings: Record<string, string>;
  date: {
    gregorian: { date: string };
    hijri: { day: string; year: string; month: { en: string; number: number } };
  };
};

const TIMING_NAME: Record<FardPrayerKey, string> = {
  fajr: 'Fajr',
  dhuhr: 'Dhuhr',
  asr: 'Asr',
  maghrib: 'Maghrib',
  isha: 'Isha',
};

/** "05:24 (+04)" on day "2026-11-26" → local ms. */
function toMs(day: string, hhmm: string): number {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
  const [y, mo, d] = day.split('-').map(Number);
  return new Date(y!, mo! - 1, d!, h, m).getTime();
}

export async function getPrayerOffsets(): Promise<PrayerOffsets> {
  try {
    const raw = await AsyncStorage.getItem(OFFSETS_KEY);
    return raw ? { ...ZERO_OFFSETS, ...(JSON.parse(raw) as Partial<PrayerOffsets>) } : ZERO_OFFSETS;
  } catch {
    return ZERO_OFFSETS;
  }
}

export async function setPrayerOffsets(offsets: PrayerOffsets): Promise<void> {
  await AsyncStorage.setItem(OFFSETS_KEY, JSON.stringify(offsets));
}

async function readSavedCoords(): Promise<Coords | null> {
  try {
    const raw = await AsyncStorage.getItem(COORDS_KEY);
    return raw ? (JSON.parse(raw) as Coords) : null;
  } catch {
    return null;
  }
}

/** Re-check GPS at most this often; every screen calls resolveCoords. */
const GPS_REFRESH_MS = 6 * 3600_000;
let lastGpsCheck = 0;
let sessionCoords: Coords | null = null;

/**
 * GPS when permitted (asks once), else the last fix, else Dubai.
 * Rounded to ~1 km so the month cache isn't invalidated by GPS jitter.
 * A fresh fix is requested only when nothing is saved or the saved one is stale, because
 * each request can raise Android's "Location Accuracy" dialog.
 */
export async function resolveCoords(): Promise<Coords> {
  if (sessionCoords && Date.now() - lastGpsCheck < GPS_REFRESH_MS) return sessionCoords;
  const saved = await readSavedCoords();
  lastGpsCheck = Date.now();
  sessionCoords = saved ?? DUBAI;
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    let granted = perm.granted;
    if (!granted && perm.canAskAgain && !saved) {
      granted = (await Location.requestForegroundPermissionsAsync()).granted;
    }
    if (granted) {
      let pos = await Location.getLastKnownPositionAsync();
      if (!pos && !saved) {
        // A declined accuracy dialog makes this throw; don't ask again for a day.
        const failedAt = Number((await AsyncStorage.getItem(GPS_FAILED_KEY)) ?? 0);
        if (Date.now() - failedAt > 24 * 3600_000) {
          try {
            pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
          } catch {
            await AsyncStorage.setItem(GPS_FAILED_KEY, String(Date.now()));
          }
        }
      }
      if (pos) {
        let label = saved?.label ?? 'Current location';
        try {
          const [place] = await Location.reverseGeocodeAsync(pos.coords);
          label = place?.city ?? place?.subregion ?? place?.region ?? label;
        } catch {
          /* keep label */
        }
        const coords: Coords = {
          latitude: Math.round(pos.coords.latitude * 100) / 100,
          longitude: Math.round(pos.coords.longitude * 100) / 100,
          label,
        };
        await AsyncStorage.setItem(COORDS_KEY, JSON.stringify(coords));
        sessionCoords = coords;
        return coords;
      }
    }
  } catch {
    /* fall through */
  }
  return saved ?? DUBAI;
}

async function loadMonth(
  db: SQLiteDatabase | null,
  coords: Coords,
  year: number,
  month: number,
): Promise<AladhanDay[] | null> {
  const key = `prayer_month_${year}_${month}_${coords.latitude}_${coords.longitude}`;
  if (db) {
    const raw = await getCache(db, key);
    if (raw) {
      try {
        return JSON.parse(raw) as AladhanDay[];
      } catch {
        /* refetch */
      }
    }
  }
  try {
    const url = `${ALADHAN}/${year}/${month}?latitude=${coords.latitude}&longitude=${coords.longitude}&method=${METHOD_DUBAI}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: AladhanDay[] };
    if (!json.data?.length) return null;
    if (db) await setCache(db, key, JSON.stringify(json.data));
    return json.data;
  } catch {
    return null;
  }
}

function toPrayerDay(raw: AladhanDay, offsets: PrayerOffsets): PrayerDay {
  // gregorian.date is DD-MM-YYYY
  const [d, m, y] = raw.date.gregorian.date.split('-');
  const day = `${y}-${m}-${d}`;
  const times = {} as Record<FardPrayerKey, number>;
  for (const { key } of FARD_ORDER) {
    times[key] = toMs(day, raw.timings[TIMING_NAME[key]]!) + offsets[key] * 60_000;
  }
  return {
    day,
    times,
    sunrise: toMs(day, raw.timings.Sunrise!),
    hijri: {
      day: Number(raw.date.hijri.day),
      month: raw.date.hijri.month.en,
      monthNumber: Number(raw.date.hijri.month.number),
      year: Number(raw.date.hijri.year),
    },
  };
}

/** Today and tomorrow (tomorrow is needed for the after-Isha countdown to Fajr). */
export async function loadPrayerDays(
  db: SQLiteDatabase | null,
): Promise<{ today: PrayerDay; tomorrow: PrayerDay; coords: Coords } | null> {
  const coords = await resolveCoords();
  const offsets = await getPrayerOffsets();
  const now = new Date();
  const next = addDays(now, 1);

  const months = new Map<string, AladhanDay[] | null>();
  const dayFor = async (d: Date): Promise<PrayerDay | null> => {
    const mk = `${d.getFullYear()}-${d.getMonth() + 1}`;
    if (!months.has(mk)) months.set(mk, await loadMonth(db, coords, d.getFullYear(), d.getMonth() + 1));
    const rows = months.get(mk);
    const raw = rows?.[d.getDate() - 1];
    return raw ? toPrayerDay(raw, offsets) : null;
  };

  const today = await dayFor(now);
  const tomorrow = await dayFor(next);
  if (!today || !tomorrow) return null;
  return { today, tomorrow, coords };
}

/** Prayer days from today for `count` days (for scheduling notifications). Missing days are skipped. */
export async function loadPrayerRange(db: SQLiteDatabase | null, count: number): Promise<PrayerDay[]> {
  const coords = await resolveCoords();
  const offsets = await getPrayerOffsets();
  const months = new Map<string, AladhanDay[] | null>();
  const out: PrayerDay[] = [];
  for (let i = 0; i < count; i++) {
    const d = addDays(new Date(), i);
    const mk = `${d.getFullYear()}-${d.getMonth() + 1}`;
    if (!months.has(mk)) months.set(mk, await loadMonth(db, coords, d.getFullYear(), d.getMonth() + 1));
    const raw = months.get(mk)?.[d.getDate() - 1];
    if (raw) out.push(toPrayerDay(raw, offsets));
  }
  return out;
}

export type NextPrayer = { key: FardPrayerKey; name: string; at: number; tomorrow: boolean };

export function findNextPrayer(today: PrayerDay, tomorrow: PrayerDay, now = Date.now()): NextPrayer {
  for (const p of FARD_ORDER) {
    if (today.times[p.key] > now) return { key: p.key, name: p.name, at: today.times[p.key], tomorrow: false };
  }
  return { key: 'fajr', name: 'Fajr', at: tomorrow.times.fajr, tomorrow: true };
}

/** When a prayer's window closes: Fajr at sunrise, others at the next prayer, Isha at tomorrow's Fajr. */
export function prayerWindowEnd(key: FardPrayerKey, today: PrayerDay, tomorrow: PrayerDay): number {
  if (key === 'fajr') return today.sunrise;
  if (key === 'isha') return tomorrow.times.fajr;
  const i = FARD_ORDER.findIndex((p) => p.key === key);
  return today.times[FARD_ORDER[i + 1]!.key];
}

/** Prayers whose time has started today, in order. */
export function duePrayers(today: PrayerDay, now = Date.now()): FardPrayerKey[] {
  return FARD_ORDER.filter((p) => today.times[p.key] <= now).map((p) => p.key);
}

export function formatCountdown(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

export function formatTime(ms: number): string {
  return format(new Date(ms), 'h:mm a');
}

/** Compact time for the five-prayer row ("5:24"). */
export function formatShortTime(ms: number): string {
  return format(new Date(ms), 'h:mm');
}

export function formatHijri(h: HijriDate | null): string | null {
  return h ? `${h.day} ${h.month} ${h.year}` : null;
}
