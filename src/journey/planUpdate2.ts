import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { addLadderRow, editLadderItem } from '../db/ladderRepos';
import { dayKey } from './engine';
import { applyOps, type Op } from './planUpdate';
import type { ItemKind, JourneyItemRow, WeekTarget } from './types';

/**
 * Work splits into Career (the job switch and growth) and Business (freelancing for a side income),
 * and Body goes light until Ramadan ends (a 6-minute stretch, easy leg or cardio work), with the gym
 * after it and no physio course. Applied once, after the first plan update, as ladder edits you can undo from Ladder history.
 */
const MARK = 'Plan update 2 · ';
const DONE_KEY = '@power_app_plan_update_2026_12_b';

const BUSINESS_GOAL =
  'A steady side income: AED 10,000+ a month from freelancing at 10 hours a week or less, and a clear choice between staying solo or growing a small agency.';

/** Freelance tasks that move from Career to Business. */
const MOVE_TO_BUSINESS: Record<string, { level: number; text: string }> = {
  "wo14": {
    "level": 3,
    "text": "Find out the freelance permit options and what they cost"
  },
  "wo19": {
    "level": 8,
    "text": "First small paid project (fixed price)"
  },
  "wo24": {
    "level": 9,
    "text": "Proposal, contract and invoice templates ready"
  },
  "wo26": {
    "level": 13,
    "text": "First retainer client on a monthly fee"
  },
  "wo35": {
    "level": 15,
    "text": "AED 10,000+ a month from freelancing at 10 hours a week or less"
  }
};

const NEW_BUSINESS: { id: string; level: number; kind: ItemKind; text: string; hard: string | null; targets: WeekTarget[] | null }[] = [
  {
    "id": "bu1",
    "level": 1,
    "kind": "milestone",
    "text": "Write down 3 freelance services you could offer (AI chatbots, web apps, automations)",
    "hard": null,
    "targets": null
  },
  {
    "id": "bu3",
    "level": 6,
    "kind": "line",
    "text": "This week: 1 hour on the business (profile, outreach or a project)",
    "hard": "Skip in a hard week",
    "targets": [
      {
        "key": "",
        "label": "Hour on the business",
        "count": 1,
        "hard": 0
      }
    ]
  },
  {
    "id": "bu4",
    "level": 6,
    "kind": "milestone",
    "text": "Freelance profile live on 1 platform (Upwork or Contra) with 2 case studies",
    "hard": null,
    "targets": null
  },
  {
    "id": "bu5",
    "level": 7,
    "kind": "milestone",
    "text": "Freelance permit in hand",
    "hard": null,
    "targets": null
  },
  {
    "id": "bu6",
    "level": 8,
    "kind": "line",
    "text": "This week: 2 hours on the business · reach out to 2 people about work",
    "hard": "1 hour",
    "targets": [
      {
        "key": "hours",
        "label": "Hour on the business",
        "count": 2,
        "hard": 1
      },
      {
        "key": "outreach",
        "label": "Reached out to someone about work",
        "count": 2,
        "hard": 0
      }
    ]
  },
  {
    "id": "bu7",
    "level": 10,
    "kind": "milestone",
    "text": "Second paid project, or a repeat client",
    "hard": null,
    "targets": null
  },
  {
    "id": "bu8",
    "level": 12,
    "kind": "milestone",
    "text": "AED 2,000 earned from freelancing in one month",
    "hard": null,
    "targets": null
  },
  {
    "id": "bu10",
    "level": 14,
    "kind": "milestone",
    "text": "AED 5,000 a month from freelancing, recurring",
    "hard": null,
    "targets": null
  },
  {
    "id": "bu11",
    "level": 15,
    "kind": "milestone",
    "text": "Decide: stay solo or grow into a small agency",
    "hard": null,
    "targets": null
  }
];

const CAREER_TEXT: Record<string, string> = {
  "wo17": "Public AI agent demo repo (an app from your course)"
};

const STRETCH = (count: number, hard: number) => ({ key: 'stretch', label: '6-minute light stretch', count, hard });
const LEGS = (count: number) => ({ key: 'legs', label: 'Light leg or cardio workout', count, hard: 0 });
const GYM = (count: number, hard: number) => ({ key: 'gym', label: 'Gym sessions', count, hard });

/** Body until the end of Ramadan: the 6-minute stretch and light leg or cardio work. The gym comes after. */
const BODY: Record<string, Op> = {
  bo1: { text: 'This week: 6-minute light stretch on 4 days', hard: 'Stretch on 2 days', targets: [STRETCH(4, 2)] },
  bo4: { remove: true },
  bo5: { text: 'This week: 6-minute stretch on 5 days · 1 light leg or cardio workout', hard: 'Stretch on 3 days', targets: [STRETCH(5, 3), LEGS(1)] },
  bo8: { text: 'This week: 6-minute stretch on 5 days · 2 light leg or cardio workouts', hard: 'Stretch on 3 days', targets: [STRETCH(5, 3), LEGS(2)] },
  bo7: { remove: true },
  bo14: { level: 3, text: "Doctor's OK for the gym, and which exercises to avoid", wait: 'the doctor says OK' },
  bo41: { level: 4, text: 'Join a gym after Ramadan: monthly plan near the new flat (~AED 100–150)' },
  bo10: { text: "This week: gym 2x (light, the doctor's safe list) · 6-minute stretch on 4 days", hard: 'Gym 1x', targets: [GYM(2, 1), STRETCH(4, 0)] },
  bo9: { remove: true },
  bo12: { remove: true },
  bo11: { text: 'Weekly: brisk walk 30 min, 3 times' },
  bo13: { text: 'This week: gym 3x · 6-minute stretch on 4 days · 7,000 steps on average', hard: 'Gym 1x', targets: [GYM(3, 1), STRETCH(4, 0)] },
  bo15: { text: 'Plan the return to badminton or cricket, checked with the doctor' },
  bo17: { remove: true },
  bo24: { text: 'Pain-free sign-off from the doctor' },
  bo27: { text: 'Strength targets set, safe for the neck' },
  bo35: { text: 'Strength targets hit' },
};

let running: Promise<boolean> | null = null;
export function applyPlanUpdate2(db: SQLiteDatabase): Promise<boolean> {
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
    await db.runAsync("UPDATE journey_areas SET name = 'Career', updated_at = ? WHERE area = 'work'", [t]);
    // Business starts at the shared level, next to Career.
    const work = await db.getFirstAsync<{ camp: number; sort_order: number }>("SELECT camp, sort_order FROM journey_areas WHERE area = 'work'");
    const level = await db.getFirstAsync<{ n: number | null }>("SELECT MIN(camp) AS n FROM journey_areas WHERE area NOT IN ('people', 'learning', 'selfcare')");
    await db.runAsync(
      `INSERT OR IGNORE INTO journey_areas (area, name, cadence, camp, camp_started, today_text, goal15, config_json, sort_order, updated_at)
       VALUES ('business', 'Business', 'week', ?, ?, NULL, ?, NULL, ?, ?)`,
      [level?.n ?? work?.camp ?? 1, dayKey(new Date()), BUSINESS_GOAL, work?.sort_order ?? 0, t],
    );
    for (const [id, m] of Object.entries(MOVE_TO_BUSINESS)) {
      const item = await db.getFirstAsync<JourneyItemRow>('SELECT * FROM journey_items WHERE id = ?', [id]);
      if (item) await editLadderItem(db, item, { area: 'business', level: m.level, text: m.text }, MARK + `moved to Business, Level ${m.level}: ${m.text}`);
    }
    for (const n of NEW_BUSINESS) {
      const exists = await db.getFirstAsync<{ id: string }>('SELECT id FROM journey_items WHERE id = ?', [n.id]);
      if (exists) continue;
      await addLadderRow(
        db,
        {
          id: n.id,
          area: 'business',
          level: n.level,
          kind: n.kind,
          text: n.text,
          hard: n.hard,
          part: n.kind === 'milestone' ? 'Milestone' : 'This week',
          replaces: null,
          need_json: n.targets ? JSON.stringify({ targets: n.targets, count: n.targets[0]!.count, hardCount: n.targets[0]!.hard }) : null,
          wait_json: null,
          done_at: null,
          skipped_at: null,
          sort_order: 100 + Number(n.id.slice(2)),
          updated_at: t,
        },
        MARK + `added to Business, Level ${n.level}: ${n.text}`,
      );
    }
    for (const [id, text] of Object.entries(CAREER_TEXT)) {
      const item = await db.getFirstAsync<JourneyItemRow>('SELECT * FROM journey_items WHERE id = ?', [id]);
      if (item) await editLadderItem(db, item, { text }, MARK + `plainer words: ${text}`);
    }
    await applyOps(db, BODY, MARK);
  }
  await AsyncStorage.setItem(DONE_KEY, '1').catch(() => undefined);
  return !seen?.n;
}
