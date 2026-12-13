import { addDays, parseISO, subDays } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getFardPrayersInRange } from '../db/prayerRepos';
import { getFitnessProfile, getWeightEntries } from '../db/repos';
import { dayKey, isCounted, needOf, nightKey, parseJson, weekKey } from './engine';
import { duePrayers, loadPrayerDays } from '../services/prayerTimes';
import { countPrayers, type PrayerCount } from '../utils/prayerCount';
import type { JourneyNightRow } from './types';
import type { Journey } from './useJourney';

/**
 * Where you stand, for the Home card: the real numbers next to their targets, slips included.
 * Habits, PMO and nights come from Journey's nights; weight, prayers and Upskill from their own logs.
 */
export type Standing = {
  weight: { now: number; change: number | null; goal: number | null } | null;
  cigs: { avg: number; limit: number; over: number; nights: number } | null;
  pmo: { streak: number; best: number; slips: number } | null;
  prayers: PrayerCount;
  upskill: { done: number; total: number } | null;
  /** The night area furthest from its camp. */
  nights: { area: 'deen' | 'habits'; kept: number; need: number } | null;
  /** Last two weeks of night areas: a fall is a night either one wasn't kept. */
  falls: { falls: number; comebacks: number; twiceInARow: boolean; lastWasFall: boolean };
};

export type StandingLogs = {
  weights: { weight: number; day: string }[];
  goal: number | null;
  prayers: { day: string; prayer: string; status: string }[];
  /** First day any prayer was logged, and how many of today's prayers have come. */
  firstPrayerDay: string | null;
  dueToday: number;
  upskill: { done: number; total: number } | null;
};

export async function loadStandingLogs(db: SQLiteDatabase, now = new Date()): Promise<StandingLogs> {
  const today = dayKey(now);
  const [weights, profile, prayers, course, first, days] = await Promise.all([
    getWeightEntries(db, 60),
    getFitnessProfile(db),
    getFardPrayersInRange(db, weekKey(today), today),
    upskillCourse(db),
    db.getFirstAsync<{ day: string | null }>('SELECT MIN(day) AS day FROM fard_prayer_log'),
    loadPrayerDays(db).catch(() => null),
  ]);
  // Without prayer times, today counts only what's been logged so far.
  const dueToday = days ? duePrayers(days.today, now.getTime()).length : new Set(prayers.filter((p) => p.day === today).map((p) => p.prayer)).size;
  return { weights, goal: profile.goal_weight, prayers, firstPrayerDay: first?.day ?? null, dueToday, upskill: course };
}

/** The Upskill plan: a course named Upskill, else the course with the most modules. */
async function upskillCourse(db: SQLiteDatabase): Promise<{ done: number; total: number } | null> {
  const rows = await db.getAllAsync<{ title: string; total: number; done: number }>(
    `SELECT c.title, COUNT(m.id) AS total, SUM(CASE WHEN m.status = 'done' THEN 1 ELSE 0 END) AS done
     FROM courses c JOIN course_modules m ON m.course_id = c.id GROUP BY c.id ORDER BY total DESC`,
  );
  const pick = rows.find((r) => /upskill/i.test(r.title)) ?? rows[0];
  return pick ? { done: pick.done ?? 0, total: pick.total } : null;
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

  // PMO-free: nights in a row answered Yes (tonight counts once answered), the best run, and slips this camp.
  const pmoBy = new Map(habitsNights.map((n) => [n.day, answers(n).pmo]));
  let pmo: Standing['pmo'] = null;
  if ([...pmoBy.values()].some((v) => v === true || v === false)) {
    let streak = 0;
    let d = pmoBy.get(tonight) === true ? tonight : dayKey(subDays(parseISO(tonight), 1));
    while (pmoBy.get(d) === true) {
      streak += 1;
      d = dayKey(subDays(parseISO(d), 1));
    }
    let best = 0;
    let run = 0;
    const days = [...pmoBy.keys()].sort();
    for (let i = 0; i < days.length; i += 1) {
      const contiguous = i > 0 && dayKey(addDays(parseISO(days[i - 1]!), 1)) === days[i];
      run = pmoBy.get(days[i]!) === true ? (contiguous ? run : 0) + 1 : 0;
      best = Math.max(best, run);
    }
    const campStart = habits?.area.camp_started ?? today;
    const slips = habitsNights.filter((n) => n.day >= campStart && answers(n).pmo === false).length;
    pmo = { streak, best, slips };
  }

  const prayers = countPrayers(logs.prayers, weekKey(today), today, logs.dueToday, logs.firstPrayerDay);

  // Nights kept: the night area with the most left to do. Tonight is still open, so it isn't a miss.
  const nightStates = states.filter((s) => s.progress.unit === 'nights');
  const behind = [...nightStates].sort((a, b) => b.left - a.left)[0];
  let nights: Standing['nights'] = null;
  if (behind && !journey.startDay) {
    nights = { area: behind.area.area as 'deen' | 'habits', kept: behind.progress.counted, need: behind.progress.need };
  }

  // Falls and comebacks over the last 14 nights (since the journey began), tonight left out.
  const start = maxDay(journey.firstDay, dayKey(subDays(parseISO(tonight), 14)));
  const kept = (area: string, day: string) => nightsOf(area).some((n) => n.day === day && isCounted(n));
  let falls = 0;
  let comebacks = 0;
  let twiceInARow = false;
  let prevFall = false;
  for (let d = start; d < tonight; d = dayKey(addDays(parseISO(d), 1))) {
    const fall = !kept('deen', d) || !kept('habits', d);
    if (fall) {
      falls += 1;
      if (prevFall) twiceInARow = true;
    } else if (prevFall) comebacks += 1;
    prevFall = fall;
  }

  return {
    weight,
    cigs,
    pmo,
    prayers,
    upskill: logs.upskill,
    nights,
    falls: { falls, comebacks, twiceInARow, lastWasFall: prevFall },
  };
}

const maxDay = (a: string, b: string) => (a > b ? a : b);
