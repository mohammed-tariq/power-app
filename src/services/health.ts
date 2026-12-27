import AsyncStorage from '@react-native-async-storage/async-storage';
import { addDays, format, startOfDay } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

/**
 * Health Connect (where the Fitbit app shares its data): read-only.
 * Each day becomes one `health_days` row: steps, calories, sleep, workouts, heart and weight.
 * Charts stay in Google Health; Sabr keeps the numbers for Journey ticks and the coach.
 */

const ON_KEY = '@power_app_health_on';
const LAST_KEY = '@power_app_health_last_sync';

/** Everything Sabr reads (must match the health permissions in app.json / AndroidManifest). */
const READ = [
  'Steps',
  'SleepSession',
  'ExerciseSession',
  'HeartRate',
  'RestingHeartRate',
  'HeartRateVariabilityRmssd',
  'TotalCaloriesBurned',
  'Distance',
  'Weight',
  'OxygenSaturation',
  'RespiratoryRate',
  'Vo2Max',
] as const;

export type Workout = { type: string; title: string | null; start: string; minutes: number };

export type HealthDay = {
  day: string;
  steps: number | null;
  kcal: number | null;
  distance_m: number | null;
  /** ISO times of the night's main sleep that ended this morning. */
  sleep_start: string | null;
  sleep_end: string | null;
  /** Minutes asleep (awake and out-of-bed stages left out). */
  sleep_min: number | null;
  rest_hr: number | null;
  hrv: number | null;
  spo2: number | null;
  breath: number | null;
  weight: number | null;
  workouts_json: string | null;
  updated_at: number;
};

// Loaded lazily so a build without the native module (or iOS) never crashes.
type HC = typeof import('react-native-health-connect');
let hc: HC | null | undefined;
function lib(): HC | null {
  if (hc !== undefined) return hc;
  try {
    hc = Platform.OS === 'android' ? (require('react-native-health-connect') as HC) : null;
  } catch {
    hc = null;
  }
  return hc;
}

export type HealthStatus = 'unavailable' | 'needs_update' | 'off' | 'on';

export async function healthStatus(): Promise<HealthStatus> {
  const h = lib();
  if (!h) return 'unavailable';
  try {
    const sdk = await h.getSdkStatus();
    if (sdk === h.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'needs_update';
    if (sdk !== h.SdkAvailabilityStatus.SDK_AVAILABLE) return 'unavailable';
    if ((await AsyncStorage.getItem(ON_KEY)) !== '1') return 'off';
    await h.initialize();
    const granted = await h.getGrantedPermissions();
    return granted.some((p) => p.recordType === 'Steps' || p.recordType === 'SleepSession') ? 'on' : 'off';
  } catch {
    return 'unavailable';
  }
}

/** Shows Health Connect's own permission screen. Returns how many kinds of data were allowed. */
export async function connectHealth(): Promise<number> {
  const h = lib();
  if (!h) return 0;
  await h.initialize();
  const reads = READ.map((recordType) => ({ accessType: 'read' as const, recordType }));
  let granted: { recordType: string }[];
  try {
    granted = await h.requestPermission([...reads, { accessType: 'read', recordType: 'ReadHealthDataHistory' }, { accessType: 'read', recordType: 'BackgroundAccessPermission' }]);
  } catch {
    // Older Health Connect without history/background access: ask for the data alone.
    granted = await h.requestPermission(reads);
  }
  const n = granted.filter((p) => (READ as readonly string[]).includes(p.recordType)).length;
  await AsyncStorage.setItem(ON_KEY, n > 0 ? '1' : '0');
  if (n > 0) await AsyncStorage.removeItem(LAST_KEY);
  return n;
}

export async function disconnectHealth(): Promise<void> {
  await AsyncStorage.setItem(ON_KEY, '0');
  try {
    await lib()?.revokeAllPermissions();
  } catch {
    /* already off */
  }
}

export function openHealthSettings(): void {
  try {
    lib()?.openHealthConnectSettings();
  } catch {
    /* no Health Connect */
  }
}

const EXERCISE_NAMES: Record<number, string> = {};
function exerciseName(type: number): string {
  const h = lib();
  if (!h) return 'workout';
  if (!Object.keys(EXERCISE_NAMES).length) {
    for (const [k, v] of Object.entries(h.ExerciseType)) EXERCISE_NAMES[v as number] = k.toLowerCase().replace(/_/g, ' ');
  }
  return EXERCISE_NAMES[type] ?? 'workout';
}

type Range = { operator: 'between'; startTime: string; endTime: string };

async function readAll<T>(h: HC, type: (typeof READ)[number], range: Range): Promise<T[]> {
  const out: T[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = (await h.readRecords(type, { timeRangeFilter: range, pageSize: 1000, pageToken })) as unknown as { records: T[]; pageToken?: string };
    out.push(...r.records);
    if (!r.pageToken) break;
    pageToken = r.pageToken;
  }
  return out;
}

const minutes = (a: string, b: string) => Math.max(0, (Date.parse(b) - Date.parse(a)) / 60000);
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((t, x) => t + x, 0) / xs.length) * 10) / 10 : null);
const safe = async <T,>(p: Promise<T>): Promise<T | null> => {
  try {
    return await p;
  } catch {
    return null;
  }
};

/** Reads one local day, plus the night before it (the sleep that ended this morning). */
async function readDay(h: HC, day: Date): Promise<HealthDay> {
  const start = startOfDay(day);
  const end = addDays(start, 1);
  const range: Range = { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() };
  const [steps, kcal, dist] = await Promise.all([
    safe(h.aggregateRecord({ recordType: 'Steps', timeRangeFilter: range })),
    safe(h.aggregateRecord({ recordType: 'TotalCaloriesBurned', timeRangeFilter: range })),
    safe(h.aggregateRecord({ recordType: 'Distance', timeRangeFilter: range })),
  ]);

  // The night before: sessions that ended from 6 PM yesterday to 6 PM today, the longest wins.
  const nightRange: Range = { operator: 'between', startTime: addDays(start, -1).toISOString(), endTime: addDays(start, 0.75).toISOString() };
  type Sleep = { startTime: string; endTime: string; stages?: { startTime: string; endTime: string; stage: number }[] };
  const sleeps = ((await safe(readAll<Sleep>(h, 'SleepSession', nightRange))) ?? []).filter((s) => {
    const e = Date.parse(s.endTime);
    return e >= addDays(start, -0.25).getTime() && e < addDays(start, 0.75).getTime();
  });
  // A night is often saved in pieces (woke for Fajr, slept again): add them all up, as Fitbit does.
  // Pieces that start from 6 PM yesterday until noon count; afternoon naps don't. Overlaps (two apps
  // writing the same night) keep the longer piece only.
  const awake = new Set<number>([h.SleepStageType.AWAKE, h.SleepStageType.OUT_OF_BED]);
  const asleep = (x: Sleep) =>
    x.stages?.length ? x.stages.filter((st) => !awake.has(st.stage)).reduce((t, st) => t + minutes(st.startTime, st.endTime), 0) : minutes(x.startTime, x.endTime);
  const night = sleeps
    .filter((x) => Date.parse(x.startTime) >= addDays(start, -0.25).getTime() && Date.parse(x.startTime) < addDays(start, 0.5).getTime())
    .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
  const pieces: Sleep[] = [];
  for (const x of night) {
    const prev = pieces[pieces.length - 1];
    if (prev && Date.parse(x.startTime) < Date.parse(prev.endTime)) {
      if (minutes(x.startTime, x.endTime) > minutes(prev.startTime, prev.endTime)) pieces[pieces.length - 1] = x;
    } else pieces.push(x);
  }
  const main = pieces.length ? { startTime: pieces[0]!.startTime, endTime: pieces[pieces.length - 1]!.endTime } : null;
  const sleepMin: number | null = pieces.length ? Math.round(pieces.reduce((t, x) => t + asleep(x), 0)) : null;

  type Ex = { startTime: string; endTime: string; exerciseType: number; title?: string };
  const workouts: Workout[] = ((await safe(readAll<Ex>(h, 'ExerciseSession', range))) ?? []).map((x) => ({
    type: exerciseName(x.exerciseType),
    title: x.title ?? null,
    start: x.startTime,
    minutes: Math.round(minutes(x.startTime, x.endTime)),
  }));

  const [rhr, hrv, spo2, breath, weight] = await Promise.all([
    safe(readAll<{ beatsPerMinute: number }>(h, 'RestingHeartRate', range)),
    safe(readAll<{ heartRateVariabilityMillis: number }>(h, 'HeartRateVariabilityRmssd', range)),
    safe(readAll<{ percentage: number }>(h, 'OxygenSaturation', range)),
    safe(readAll<{ rate: number }>(h, 'RespiratoryRate', range)),
    safe(readAll<{ weight: { inKilograms: number } }>(h, 'Weight', range)),
  ]);

  const n = (v: number | undefined | null) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  return {
    day: format(start, 'yyyy-MM-dd'),
    steps: n((steps as { COUNT_TOTAL?: number } | null)?.COUNT_TOTAL),
    kcal: n(Math.round((kcal as { ENERGY_TOTAL?: { inKilocalories: number } } | null)?.ENERGY_TOTAL?.inKilocalories ?? 0)),
    distance_m: n(Math.round((dist as { DISTANCE?: { inMeters: number } } | null)?.DISTANCE?.inMeters ?? 0)),
    sleep_start: main?.startTime ?? null,
    sleep_end: main?.endTime ?? null,
    sleep_min: sleepMin,
    rest_hr: avg((rhr ?? []).map((r) => r.beatsPerMinute)),
    hrv: avg((hrv ?? []).map((r) => r.heartRateVariabilityMillis)),
    spo2: avg((spo2 ?? []).map((r) => r.percentage)),
    breath: avg((breath ?? []).map((r) => r.rate)),
    weight: weight?.length ? Math.round(weight[weight.length - 1]!.weight.inKilograms * 10) / 10 : null,
    workouts_json: workouts.length ? JSON.stringify(workouts) : null,
    updated_at: Date.now(),
  };
}

const COLS = ['day', 'steps', 'kcal', 'distance_m', 'sleep_start', 'sleep_end', 'sleep_min', 'rest_hr', 'hrv', 'spo2', 'breath', 'weight', 'workouts_json', 'updated_at'] as const;

function sameData(a: HealthDay, b: HealthDay): boolean {
  return COLS.every((c) => c === 'updated_at' || a[c] === b[c]);
}

/**
 * Pulls the last `days` days (today included) into health_days, at most every 15 minutes
 * unless `force`. Rows only change (and sync) when the numbers did. Returns days read, or 0.
 */
export async function syncHealth(db: SQLiteDatabase, opts: { days?: number; force?: boolean } = {}): Promise<number> {
  const h = lib();
  if (!h || (await AsyncStorage.getItem(ON_KEY).catch(() => null)) !== '1') return 0;
  const last = Number((await AsyncStorage.getItem(LAST_KEY).catch(() => null)) ?? 0);
  const first = !last;
  if (!opts.force && Date.now() - last < 15 * 60 * 1000) return 0;
  await h.initialize();
  // A month back until there's a month of rows (the first sync may have run before Fitbit shared anything).
  const have = (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM health_days'))?.n ?? 0;
  const monthKey = '@power_app_health_month_read';
  const today0 = format(new Date(), 'yyyy-MM-dd');
  const monthDue = first || (have < 25 && (await AsyncStorage.getItem(monthKey).catch(() => null)) !== today0);
  const days = opts.days ?? (monthDue ? 30 : 8);
  if (monthDue) await AsyncStorage.setItem(monthKey, today0).catch(() => undefined);
  const today = startOfDay(new Date());
  let read = 0;
  for (let i = 0; i < days; i++) {
    const d = await readDay(h, addDays(today, -i));
    const old = await db.getFirstAsync<HealthDay>('SELECT * FROM health_days WHERE day = ?', [d.day]);
    const empty = d.steps == null && d.sleep_min == null && d.workouts_json == null && d.weight == null && d.rest_hr == null;
    if (empty && !old) continue;
    read++;
    if (old && sameData(old, d)) continue;
    await db.runAsync(
      `INSERT OR REPLACE INTO health_days (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`,
      COLS.map((c) => d[c]),
    );
  }
  await AsyncStorage.setItem(LAST_KEY, String(Date.now())).catch(() => undefined);
  return read;
}

export async function healthDays(db: SQLiteDatabase, from: string, to: string): Promise<HealthDay[]> {
  return db.getAllAsync<HealthDay>('SELECT * FROM health_days WHERE day >= ? AND day <= ? ORDER BY day', [from, to]);
}

export function workoutsOf(d: HealthDay): Workout[] {
  try {
    return d.workouts_json ? (JSON.parse(d.workouts_json) as Workout[]) : [];
  } catch {
    return [];
  }
}

/** Asleep by 1 AM: the night's sleep began between 6 PM and 1 AM (local time). */
export function asleepBy1(d: HealthDay): boolean {
  if (!d.sleep_start) return false;
  const hr = new Date(d.sleep_start).getHours();
  return hr >= 18 || hr < 1;
}

const STRENGTH = /strength|weight|calisthenics|high intensity|pilates/;

/** A workout that counts as a light leg or cardio session: 20+ minutes of anything moving (badminton and walks count). */
export function cardioDay(d: HealthDay): boolean {
  return workoutsOf(d).some((w) => w.minutes >= 20);
}

export function gymDay(d: HealthDay): boolean {
  return workoutsOf(d).some((w) => w.minutes >= 20 && STRENGTH.test(w.type));
}
