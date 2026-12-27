import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { applyOps, type Op } from './planUpdate';

/**
 * The Fitbit re-plan of Body (27 Dec 2026): Level 2 also counts sleep and steps (ticked from the Fitbit),
 * badminton and walks count as the cardio workout, the doctor visit asks about badminton, and the health
 * baseline moves up to Level 2. Once, as ladder edits you can undo from Ladder history.
 */
const MARK = 'Plan update 4 · ';
const DONE_KEY = '@power_app_plan_update_2026_12_d';

const STRETCH = (count: number, hard: number) => ({ key: 'stretch', label: '6-minute light stretch', count, hard });
const LEGS = (count: number) => ({ key: 'legs', label: 'Leg or cardio workout (badminton, walks count)', count, hard: 0 });
const SLEEP = (count: number) => ({ key: 'sleep', label: 'Asleep by 1 AM', count, hard: 0 });
const STEPS = (count: number) => ({ key: 'steps', label: '5,000+ steps', count, hard: 0 });

const BODY: Record<string, Op> = {
  bo3: { text: 'See the spine doctor: MRI, symptoms, supplements, the left shoulder, and whether badminton is OK' },
  bo5: {
    text: 'This week: 6-minute stretch on 5 days · 1 leg or cardio workout · asleep by 1 AM on 4 nights · 5,000+ steps on 4 days',
    hard: 'Stretch on 3 days',
    targets: [STRETCH(5, 3), LEGS(1), SLEEP(4), STEPS(4)],
  },
  bo6: { text: 'Fitbit shares steps and sleep with Sabr (ticks itself once data arrives)' },
  bo22: { level: 2, text: 'Baseline: bloods, BP, weight, waist, body fat' },
};

let running: Promise<boolean> | null = null;
export function applyPlanUpdate4(db: SQLiteDatabase): Promise<boolean> {
  running ??= run(db).catch((e) => {
    running = null;
    throw e;
  });
  return running;
}

async function run(db: SQLiteDatabase): Promise<boolean> {
  if ((await AsyncStorage.getItem(DONE_KEY).catch(() => null)) === '1') return false;
  const seen = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM journey_edits WHERE summary LIKE ?', [MARK + '%']);
  if (!seen?.n) await applyOps(db, BODY, MARK);
  await AsyncStorage.setItem(DONE_KEY, '1').catch(() => undefined);
  return !seen?.n;
}
