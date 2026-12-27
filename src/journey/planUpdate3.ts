import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { addLadderRow } from '../db/ladderRepos';
import { applyOps, type Op } from './planUpdate';

/**
 * Money is about planning, investing and the emergency fund: no ENBD buyout, no spending-review tasks
 * (reviewed monthly outside Journey), the friend repaid in January, and no HDFC payoff, which runs past
 * this journey. Applied once, as ladder edits you can undo from Ladder history.
 */
const MARK = 'Plan update 3 · ';
const DONE_KEY = '@power_app_plan_update_2026_12_c';

const MONEY_GOAL =
  'Legend for this stage (about March 2028): Fiza brought home with no new debt, and the money system runs on its own. A written money plan for the year, an emergency fund of 2–3 months of family costs and growing, auto-save on salary day, saving + investing ≥15% in screened halal funds, net worth positive, the hair transplant (March 2028) paid in cash, no new instalments or BNPL. Zakat paid on a fixed date, regular sadaqah, wasiyyah, nominees and takaful done. Beyond the summit (not a level): a 6-month fund, a riba-free home, AED 1M halal net worth, 3 income streams.';

const MONEY: Record<string, Op> = {
  mo1: { remove: true },
  mo2: { remove: true },
  mo3: { text: 'Give the friend the last AED 2,000 in January' },
  mo5: { remove: true },
  mo7: { remove: true },
  mo11: { remove: true },
  mo15: { text: 'Emergency fund AED 2,000' },
  mo16: { remove: true },
  mo17: { text: 'Emergency fund AED 3,500' },
  mo18: { remove: true },
  mo19: { text: 'Emergency fund AED 5,000' },
  mo20: { remove: true },
  mo24: { text: 'Emergency fund = 1 month of family costs (~AED 10,000)' },
  mo26: { remove: true },
  mo28: { level: 10, text: 'Halal investment account opened (screened funds), first AED 500 in' },
  mo30: { remove: true },
  mo31: { text: 'Salary day: + giving ≥2.5%' },
  mo33: { text: 'Emergency fund 2–3 months of family costs, and growing' },
};

const NEW_MONEY: { id: string; level: number; text: string }[] = [
  { id: 'mo41', level: 2, text: 'Write your 2027 money plan: income, fixed costs, emergency fund, saving and investing' },
  { id: 'mo42', level: 7, text: 'Learn the basics of halal investing: screened funds, sukuk, gold (1 book or course)' },
  { id: 'mo43', level: 12, text: 'Investment plan written: how much a month, which funds, for which goals (Umrah, home, kids)' },
  { id: 'mo44', level: 15, text: 'Investing every month for 6 months running' },
];

let running: Promise<boolean> | null = null;
export function applyPlanUpdate3(db: SQLiteDatabase): Promise<boolean> {
  running ??= run(db).catch((e) => {
    running = null;
    throw e;
  });
  return running;
}

async function run(db: SQLiteDatabase): Promise<boolean> {
  if ((await AsyncStorage.getItem(DONE_KEY).catch(() => null)) === '1') return false;
  const seen = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM journey_edits WHERE summary LIKE ?', [MARK + '%']);
  if (!seen?.n) {
    const t = Date.now();
    await db.runAsync("UPDATE journey_areas SET goal15 = ?, updated_at = ? WHERE area = 'money'", [MONEY_GOAL, t]);
    await applyOps(db, MONEY, MARK);
    for (const n of NEW_MONEY) {
      const exists = await db.getFirstAsync<{ id: string }>('SELECT id FROM journey_items WHERE id = ?', [n.id]);
      if (exists) continue;
      await addLadderRow(
        db,
        {
          id: n.id,
          area: 'money',
          level: n.level,
          kind: 'milestone',
          text: n.text,
          hard: null,
          part: 'Milestone',
          replaces: null,
          need_json: null,
          wait_json: null,
          done_at: null,
          skipped_at: null,
          sort_order: 100 + Number(n.id.slice(2)),
          updated_at: t,
        },
        MARK + `added to Money, Level ${n.level}: ${n.text}`,
      );
    }
  }
  await AsyncStorage.setItem(DONE_KEY, '1').catch(() => undefined);
  return !seen?.n;
}
