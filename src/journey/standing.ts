import { addDays, parseISO, subDays } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getFardPrayersInRange } from '../db/prayerRepos';
import { getFitnessProfile, getWeightEntries } from '../db/repos';
import { dayKey, needOf, nightKey, parseJson, weekKey } from './engine';
import { duePrayers, loadPrayerDays } from '../services/prayerTimes';
import { countPrayers, type PrayerCount } from '../utils/prayerCount';
import { habitsKept, habitsOn } from './tonight';
import type { JourneyNightRow } from './types';
import type { Journey } from './useJourney';

/**
 * Where you stand, for the Home card: the real numbers next to their targets, slips included.
 * Habits, PMO and nights come from Journey's nights; weight and prayers from their own logs.
 */
export type Standing = {
  weight: { now: number; change: number | null; goal: number | null } | null;
  cigs: { avg: number; limit: number; over: number; nights: number } | null;
  pmo: { streak: number; best: number; slips: number } | null;
  prayers: PrayerCount;
  /** Last two weeks: a fall is a day the prayers were missed or Habits slipped (over the limit or a PMO slip). */
  falls: {
    falls: number;
    comebacks: number;
    twiceInARow: boolean;
    lastWasFall: boolean;
    prayers: number;
    cigs: number;
    pmo: number;
    /** Each of those days, oldest first: whether it slipped (and why) or was a comeback. */
    days: { day: string; fall: boolean; comeback: boolean; prayers: boolean; cigs: boolean; pmo: boolean }[];
  };
};

export type StandingLogs = {
  weights: { weight: number; day: string }[];
  goal: number | null;
  prayers: { day: string; prayer: string; status: string }[];
  /** First day any prayer was logged, and how many of today's prayers have come. */
  firstPrayerDay: string | null;
  dueToday: number;
};

export async function loadStandingLogs(db: SQLiteDatabase, now = new Date()): Promise<StandingLogs> {
  const today = dayKey(now);
  const [weights, profile, prayers, first, days] = await Promise.all([
    getWeightEntries(db, 60),
    getFitnessProfile(db),
    getFardPrayersInRange(db, weekKey(today), today),
    db.getFirstAsync<{ day: string | null }>('SELECT MIN(day) AS day FROM fard_prayer_log'),
    loadPrayerDays(db).catch(() => null),
  ]);
  // Without prayer times, today counts only what's been logged so far.
  const dueToday = days ? duePrayers(days.today, now.getTime()).length : new Set(prayers.filter((p) => p.day === today).map((p) => p.prayer)).size;
  return { weights, goal: profile.goal_weight, prayers, firstPrayerDay: first?.day ?? null, dueToday };
}

export function standingOf(journey: Journey, logs: StandingLogs, now = new Date()): Standing {
  const { data, states } = journey;
  const today = dayKey(now);
  const tonight = nightKey(now);
  const nightsOf = (area: string) => data.nights.filter((n) => n.area === area);
  const habitsNights = nightsOf('habits');
  const answers = (n: JourneyNightRow) => parseJson<{ cigs?: number; pmo?: boolean | null }>(n.answers_json) ?? {};

  // Weight: latest, against the entry about a week before it.
  let weight: Standing['weight'] = null;
  const [latest] = logs.weights;
  if (latest) {
    const weekBefore = dayKey(subDays(parseISO(latest.day), 7));
    const prior = logs.weights.find((w) => w.day <= weekBefore) ?? (logs.weights.length > 1 ? logs.weights[logs.weights.length - 1] : undefined);
    weight = { now: latest.weight, change: prior ? latest.weight - prior.weight : null, goal: logs.goal };
  }

  // Cigarettes over the last 7 answered nights, against tonight's limit.
  const habits = states.find((s) => s.area.area === 'habits');
  const limit = needOf(habits?.line).maxCigs ?? 0;
  const weekAgo = dayKey(subDays(parseISO(tonight), 6));
  const recent = habitsNights.filter((n) => n.day >= weekAgo && n.day <= tonight && typeof answers(n).cigs === 'number');
  const cigs = recent.length
    ? {
        avg: recent.reduce((s, n) => s + (answers(n).cigs ?? 0), 0) / recent.length,
        limit,
        over: recent.filter((n) => (answers(n).cigs ?? 0) > limit).length,
        nights: recent.length,
      }
    : null;

  // PMO-free: nights in a row since Day 1 (a night not logged is a yes), the best run, and slips this level.
  const pmoOn = (d: string) => habitsOn(data.nights, d).pmo;
  const nightsSoFar: string[] = [];
  for (let d = journey.firstDay; d <= tonight; d = dayKey(addDays(parseISO(d), 1))) nightsSoFar.push(d);
  let streak = 0;
  for (let i = nightsSoFar.length - 1; i >= 0 && pmoOn(nightsSoFar[i]!); i -= 1) streak += 1;
  let best = 0;
  let run = 0;
  for (const d of nightsSoFar) {
    run = pmoOn(d) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  const campStart = habits?.area.camp_started ?? today;
  const pmo: Standing['pmo'] = journey.startDay ? null : { streak, best, slips: nightsSoFar.filter((d) => d >= campStart && !pmoOn(d)).length };

  const prayers = countPrayers(logs.prayers, weekKey(today), today, logs.dueToday, logs.firstPrayerDay);

  // Falls and comebacks over the last 14 nights (since the journey began), tonight left out. Prayers come
  // straight from the prayer card; habits not logged count as kept.
  const start = maxDay(journey.firstDay, dayKey(subDays(parseISO(tonight), 14)));
  const prayerDay = new Map((journey.prayers?.days ?? []).map((d) => [d.day, d.state]));
  let falls = 0;
  let comebacks = 0;
  let twiceInARow = false;
  let prevFall = false;
  const why = { prayers: 0, cigs: 0, pmo: 0 };
  const days: Standing['falls']['days'] = [];
  for (let d = start; d < tonight; d = dayKey(addDays(parseISO(d), 1))) {
    const h = habitsOn(data.nights, d);
    const missedPrayers = prayerDay.get(d) === 'missed';
    if (missedPrayers) why.prayers += 1;
    if (h.cigs > limit) why.cigs += 1;
    if (!h.pmo) why.pmo += 1;
    const fall = missedPrayers || !habitsKept(h, limit);
    const comeback = !fall && prevFall;
    if (fall) {
      falls += 1;
      if (prevFall) twiceInARow = true;
    } else if (comeback) comebacks += 1;
    days.push({ day: d, fall, comeback, prayers: missedPrayers, cigs: h.cigs > limit, pmo: !h.pmo });
    prevFall = fall;
  }

  return {
    weight,
    cigs,
    pmo,
    prayers,
    falls: { falls, comebacks, twiceInARow, lastWasFall: prevFall, ...why, days },
  };
}

const maxDay = (a: string, b: string) => (a > b ? a : b);
