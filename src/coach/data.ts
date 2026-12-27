import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { addDays, format, parseISO, startOfWeek, subDays } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { healthDays, workoutsOf, type HealthDay } from '../services/health';

/** The coach's picture of the user: their usual day, goals and what it may use. Synced as a setting. */
export type CoachProfile = {
  heightCm: number | null;
  birthYear: number | null;
  goalWeight: number | null;
  /** yyyy-MM-dd */
  goalDate: string | null;
  /** Set by hand; otherwise worked out from the Fitbit's usual burn minus 400. */
  kcalTarget: number | null;
  proteinTarget: number | null;
  wake: string;
  workStart: string;
  workEnd: string;
  bed: string;
  meals: string;
  exercise: string;
  /** Anything else: injuries (the spine), foods, what to avoid. */
  notes: string;
  use: { deen: boolean; fitbit: boolean; food: boolean; journey: boolean; money: boolean };
  started: string;
};

const PROFILE_KEY = '@power_app_coach_profile';

export const DEFAULT_PROFILE: CoachProfile = {
  heightCm: null,
  birthYear: null,
  goalWeight: null,
  goalDate: null,
  kcalTarget: null,
  proteinTarget: null,
  wake: '05:30',
  workStart: '10:00',
  workEnd: '19:00',
  bed: '23:00',
  meals: '',
  exercise: 'Walk, badminton',
  notes: '',
  use: { deen: true, fitbit: true, food: true, journey: true, money: false },
  started: format(new Date(), 'yyyy-MM-dd'),
};

export async function getCoachProfile(): Promise<CoachProfile> {
  try {
    const raw = await AsyncStorage.getItem(PROFILE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const p = JSON.parse(raw) as Partial<CoachProfile>;
    return { ...DEFAULT_PROFILE, ...p, use: { ...DEFAULT_PROFILE.use, ...(p.use ?? {}) } };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export async function saveCoachProfile(p: CoachProfile): Promise<void> {
  await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(p));
}

// ── weight ─────────────────────────────────────────────

export type WeightPoint = { day: string; kg: number };

/** Weigh-ins: logged in Sabr, plus the Fitbit's (Sabr's own win on the same day). */
export async function weights(db: SQLiteDatabase, days = 120): Promise<WeightPoint[]> {
  const from = format(subDays(new Date(), days), 'yyyy-MM-dd');
  const own = await db.getAllAsync<{ day: string; weight: number }>('SELECT day, weight FROM weight_entries WHERE day >= ? ORDER BY day', [from]);
  const fit = await db.getAllAsync<{ day: string; weight: number }>('SELECT day, weight FROM health_days WHERE day >= ? AND weight IS NOT NULL ORDER BY day', [from]);
  const byDay = new Map<string, number>();
  for (const r of fit) byDay.set(r.day, r.weight);
  for (const r of own) byDay.set(r.day, r.weight);
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, kg]) => ({ day, kg }));
}

export async function logWeight(db: SQLiteDatabase, kg: number, day = format(new Date(), 'yyyy-MM-dd')): Promise<void> {
  await db.runAsync(
    'INSERT INTO weight_entries (id, weight, day, notes, created_at) VALUES (?, ?, ?, NULL, ?) ON CONFLICT(day) DO UPDATE SET weight = excluded.weight',
    [Crypto.randomUUID(), kg, day, Date.now()],
  );
}

// ── calories ───────────────────────────────────────────

/** What the user burns on a usual day: the Fitbit's last 14 full days, or an estimate from height and weight. */
export async function usualBurn(db: SQLiteDatabase, p: CoachProfile, kg: number | null): Promise<number | null> {
  const to = format(subDays(new Date(), 1), 'yyyy-MM-dd');
  const from = format(subDays(new Date(), 14), 'yyyy-MM-dd');
  const rows = (await healthDays(db, from, to)).filter((d) => (d.kcal ?? 0) > 1200);
  if (rows.length >= 4) return Math.round(rows.reduce((t, d) => t + d.kcal!, 0) / rows.length / 10) * 10;
  if (!kg || !p.heightCm || !p.birthYear) return null;
  const age = new Date().getFullYear() - p.birthYear;
  return Math.round(((10 * kg + 6.25 * p.heightCm - 5 * age + 5) * 1.4) / 10) * 10;
}

export type Targets = { burn: number | null; kcal: number | null; protein: number | null; carbs: number | null; fat: number | null };

/** Daily targets: about 400 under the usual burn (never under 1,600), protein ~1.6 g per kg of goal weight. */
/** The goal weight: the coach's own, else the one set on Home (fitness_profile). */
export async function goalWeight(db: SQLiteDatabase, p: CoachProfile): Promise<number | null> {
  if (p.goalWeight) return p.goalWeight;
  const r = await db.getFirstAsync<{ goal_weight: number | null }>('SELECT goal_weight FROM fitness_profile WHERE goal_weight IS NOT NULL LIMIT 1').catch(() => null);
  return r?.goal_weight ?? null;
}

export async function targets(db: SQLiteDatabase, p: CoachProfile): Promise<Targets> {
  const w = await weights(db, 60);
  const kg = w.length ? w[w.length - 1]!.kg : null;
  const burn = await usualBurn(db, p, kg);
  const kcal = p.kcalTarget ?? (burn ? Math.max(1600, Math.round((burn - 400) / 50) * 50) : null);
  const goal = await goalWeight(db, p);
  const protein = p.proteinTarget ?? (goal ?? kg ? Math.round(((goal ?? kg)! * 1.6) / 5) * 5 : null);
  const fat = kcal ? Math.round((kcal * 0.3) / 9 / 5) * 5 : null;
  const carbs = kcal && protein && fat ? Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4 / 5) * 5) : null;
  return { burn, kcal, protein, carbs, fat };
}

// ── meals ──────────────────────────────────────────────

export type MealItem = { name: string; amount: string; kcal: number };
export type Meal = {
  id: string;
  day: string;
  at: number;
  slot: string | null;
  title: string;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  items_json: string | null;
  note: string | null;
  updated_at: number;
};

export function slotFor(at: Date): string {
  const h = at.getHours();
  return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 18 ? 'Snack' : 'Dinner';
}

export async function mealsOn(db: SQLiteDatabase, day: string): Promise<Meal[]> {
  return db.getAllAsync<Meal>('SELECT * FROM coach_meals WHERE day = ? ORDER BY at', [day]);
}

export async function addMeal(
  db: SQLiteDatabase,
  m: { title: string; kcal: number; protein?: number | null; carbs?: number | null; fat?: number | null; items?: MealItem[]; note?: string | null; at?: number; slot?: string | null },
): Promise<string> {
  const at = m.at ?? Date.now();
  const id = Crypto.randomUUID();
  await db.runAsync(
    'INSERT INTO coach_meals (id, day, at, slot, title, kcal, protein, carbs, fat, items_json, note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      id,
      format(at, 'yyyy-MM-dd'),
      at,
      m.slot ?? slotFor(new Date(at)),
      m.title,
      Math.round(m.kcal),
      m.protein ?? null,
      m.carbs ?? null,
      m.fat ?? null,
      m.items?.length ? JSON.stringify(m.items) : null,
      m.note ?? null,
      Date.now(),
    ],
  );
  return id;
}

export async function deleteMeal(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM coach_meals WHERE id = ?', [id]);
}

export function mealTotals(meals: Meal[]) {
  return meals.reduce(
    (t, m) => ({ kcal: t.kcal + m.kcal, protein: t.protein + (m.protein ?? 0), carbs: t.carbs + (m.carbs ?? 0), fat: t.fat + (m.fat ?? 0) }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

// ── the coach's notes (today's one thing, the weekly review) ──

export async function getNote<T>(db: SQLiteDatabase, kind: 'today' | 'week', key: string): Promise<{ data: T; state: string | null; updated_at: number } | null> {
  const r = await db.getFirstAsync<{ data_json: string; state: string | null; updated_at: number }>('SELECT data_json, state, updated_at FROM coach_notes WHERE id = ?', [`${kind}:${key}`]);
  if (!r) return null;
  try {
    return { data: JSON.parse(r.data_json) as T, state: r.state, updated_at: r.updated_at };
  } catch {
    return null;
  }
}

export async function saveNote(db: SQLiteDatabase, kind: 'today' | 'week', key: string, data: unknown, state: string | null = null): Promise<void> {
  await db.runAsync(
    `INSERT INTO coach_notes (id, kind, key, data_json, state, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, state = excluded.state, updated_at = excluded.updated_at`,
    [`${kind}:${key}`, kind, key, JSON.stringify(data), state, Date.now()],
  );
}

export async function setNoteState(db: SQLiteDatabase, kind: 'today' | 'week', key: string, state: string | null): Promise<void> {
  await db.runAsync('UPDATE coach_notes SET state = ?, updated_at = ? WHERE id = ?', [state, Date.now(), `${kind}:${key}`]);
}

export const weekOf = (d: Date) => format(startOfWeek(d, { weekStartsOn: 1 }), 'yyyy-MM-dd');

// ── what the coach sees ────────────────────────────────

const hm = (iso: string | null) => (iso ? format(parseISO(iso), 'HH:mm') : '?');
const hrs = (m: number | null) => (m ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : '?');

function healthLine(d: HealthDay): string {
  const parts = [d.day];
  if (d.sleep_min) parts.push(`sleep ${hm(d.sleep_start)}–${hm(d.sleep_end)} (${hrs(d.sleep_min)} asleep)`);
  if (d.steps) parts.push(`${d.steps} steps`);
  if (d.kcal) parts.push(`${d.kcal} kcal burned`);
  if (d.rest_hr) parts.push(`resting HR ${Math.round(d.rest_hr)}`);
  if (d.hrv) parts.push(`HRV ${Math.round(d.hrv)}`);
  if (d.spo2) parts.push(`SpO2 ${d.spo2}%`);
  if (d.weight) parts.push(`${d.weight} kg`);
  const w = workoutsOf(d);
  if (w.length) parts.push('workouts: ' + w.map((x) => `${x.type} ${x.minutes} min at ${hm(x.start)}`).join(', '));
  return parts.join(' · ');
}

/** A plain-text picture of the user's last two weeks, for the coach's prompts. Only what the user allowed. */
export async function coachContext(db: SQLiteDatabase, days = 14): Promise<string> {
  const p = await getCoachProfile();
  const now = new Date();
  const from = format(subDays(now, days - 1), 'yyyy-MM-dd');
  const to = format(now, 'yyyy-MM-dd');
  const out: string[] = [];
  const t = await targets(db, p);
  const w = await weights(db, 90);
  const goal = await goalWeight(db, p);

  const age = p.birthYear ? now.getFullYear() - p.birthYear : null;
  out.push(
    `Profile: ${[age ? `${age} years` : null, p.heightCm ? `${p.heightCm} cm` : null, w.length ? `${w[w.length - 1]!.kg} kg now (${w[w.length - 1]!.day})` : null, goal ? `goal ${goal} kg${p.goalDate ? ` by ${p.goalDate}` : ''}` : null]
      .filter(Boolean)
      .join(', ') || 'not filled in yet'}.`,
  );
  out.push(`Usual day: wake ${p.wake}, work ${p.workStart}–${p.workEnd} (Mon–Fri), bed ${p.bed}${p.meals ? `, meals ${p.meals}` : ''}. Exercise: ${p.exercise || '?'}.`);
  if (p.notes.trim()) out.push(`Notes from the user: ${p.notes.trim()}`);
  if (t.kcal) out.push(`Targets: ${t.kcal} kcal a day (usual burn ${t.burn ?? '?'}), protein ${t.protein ?? '?'} g, carbs ${t.carbs ?? '?'} g, fat ${t.fat ?? '?'} g.`);
  if (w.length > 1) out.push(`Weight log: ${w.slice(-10).map((x) => `${x.day} ${x.kg}`).join(', ')}.`);

  if (p.use.fitbit) {
    const h = await healthDays(db, from, to);
    out.push(h.length ? `Fitbit, last ${days} days (sleep = the night before that morning):\n${h.map(healthLine).join('\n')}` : 'Fitbit: no data yet.');
  }

  if (p.use.deen) {
    const rows = await db.getAllAsync<{ day: string; prayer: string; status: string }>('SELECT day, prayer, status FROM fard_prayer_log WHERE day >= ? ORDER BY day', [from]);
    const byDay = new Map<string, string[]>();
    for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), `${r.prayer} ${r.status}`]);
    if (byDay.size) out.push(`Prayers (Fajr matters most for sleep):\n${[...byDay.entries()].map(([d, xs]) => `${d}: ${xs.join(', ')}`).join('\n')}`);
  }

  if (p.use.food) {
    const meals = await db.getAllAsync<Meal>('SELECT * FROM coach_meals WHERE day >= ? ORDER BY at', [format(subDays(now, 6), 'yyyy-MM-dd')]);
    if (meals.length) {
      out.push(`Meals logged, last 7 days:\n${meals.map((m) => `${m.day} ${format(m.at, 'HH:mm')} ${m.slot ?? ''}: ${m.title}, ${m.kcal} kcal${m.protein ? `, ${m.protein} g protein` : ''}`).join('\n')}`);
    }
  }

  if (p.use.journey) {
    const body = await db.getAllAsync<{ level: number; kind: string; text: string; done_at: number | null }>(
      "SELECT i.level, i.kind, i.text, i.done_at FROM journey_items i JOIN journey_areas a ON a.area = i.area WHERE i.area = 'body' AND i.level = a.camp",
    );
    if (body.length) out.push(`Journey, Body (current level): ${body.map((b) => `${b.kind}: ${b.text}${b.done_at ? ' (done)' : ''}`).join(' | ')}`);
    const wk = await db.getFirstAsync<{ target_taps: string | null }>("SELECT target_taps FROM journey_weeks WHERE area = 'body' AND week = ?", [weekOf(now)]);
    if (wk?.target_taps) out.push(`Body this week so far: ${wk.target_taps}`);
  }

  if (p.use.money) {
    const food = await db.getFirstAsync<{ t: number }>(
      "SELECT COALESCE(SUM(amount), 0) AS t FROM expenses WHERE category IN ('food', 'groceries') AND COALESCE(spent_at, created_at) >= ?",
      [subDays(now, 30).getTime()],
    ).catch(() => null);
    if (food) out.push(`Food spending, last 30 days: AED ${Math.round(food.t)}.`);
  }

  return out.join('\n\n');
}

export const yesterday = () => format(addDays(new Date(), -1), 'yyyy-MM-dd');
