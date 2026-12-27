import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SQLiteDatabase } from 'expo-sqlite';

import { editLadderItem, removeLadderItem, type ItemPatch } from '../db/ladderRepos';
import { parseJson } from './engine';
import type { ItemNeed, JourneyItemRow, WeekTarget } from './types';

/**
 * The December 2026 re-plan: a lighter start, Learning first, job hunting after Upskill, in plain
 * words. Applied once, as ordinary ladder edits, so each change shows in Ladder history and can be
 * undone, ticks are left alone, and sync carries it to the account.
 */
const MARK = 'Plan update · ';
const DONE_KEY = '@power_app_plan_update_2026_12';

export type Op = { level?: number; text?: string; hard?: string; targets?: WeekTarget[]; wait?: string; remove?: boolean };

const OPS: Record<string, Op> = {
  "wo1": {
    "remove": true
  },
  "wo16": {
    "remove": true
  },
  "wo2": {
    "level": 5,
    "text": "Degree equivalency: certificates gathered"
  },
  "wo10": {
    "level": 5,
    "text": "Degree equivalency submitted to MoHESR"
  },
  "wo4": {
    "level": 6,
    "text": "This week: Work on your portfolio 2 times · write down 1 thing you did well at work (for your CV)",
    "hard": "1 portfolio session",
    "targets": [
      {
        "key": "portfolio",
        "label": "Worked on my portfolio",
        "count": 2,
        "hard": 1
      },
      {
        "key": "winlog",
        "label": "Wrote down a work win",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "wo7": {
    "level": 8
  },
  "wo5": {
    "level": 8
  },
  "wo6": {
    "level": 9,
    "text": "This week: 1 work win · write 1 interview story (situation, what you did, the result)",
    "hard": "1 work win",
    "targets": [
      {
        "key": "winlog",
        "label": "Wrote down a work win",
        "count": 1,
        "hard": 0
      },
      {
        "key": "story",
        "label": "Wrote 1 interview story",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "wo3": {
    "level": 9,
    "text": "Target list: 20 companies (AI Product Eng / FDE / Sr Full Stack), now that Upskill is done"
  },
  "wo8": {
    "level": 9
  },
  "wo17": {
    "level": 9,
    "text": "Public AI agent demo repo (the app from Learning Level 8)"
  },
  "wo9": {
    "level": 10,
    "text": "This week: 3 job applications · ask 1 person for a referral · practise 1 interview story out loud",
    "hard": "2 applications",
    "targets": [
      {
        "key": "apps",
        "label": "Sent a job application",
        "count": 3,
        "hard": 2
      },
      {
        "key": "referral",
        "label": "Asked someone for a referral",
        "count": 1,
        "hard": 0
      },
      {
        "key": "story",
        "label": "Practised an interview story out loud",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "wo12": {
    "level": 10
  },
  "wo11": {
    "level": 11,
    "text": "This week: 5 job applications · 1 practice interview · 1 LinkedIn post",
    "hard": "3 applications",
    "targets": [
      {
        "key": "apps",
        "label": "Sent a job application",
        "count": 5,
        "hard": 3
      },
      {
        "key": "mock",
        "label": "Did a practice interview",
        "count": 1,
        "hard": 0
      },
      {
        "key": "post",
        "label": "Posted on LinkedIn",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "wo18": {
    "level": 12,
    "text": "This week: Interviews · 1 practice interview · 1 LinkedIn post",
    "hard": "1 practice interview",
    "targets": [
      {
        "key": "mock",
        "label": "Did a practice interview",
        "count": 1,
        "hard": 1
      },
      {
        "key": "post",
        "label": "Posted on LinkedIn",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "wo21": {
    "level": 12
  },
  "wo22": {
    "level": 13,
    "text": "This week: New job · 1 work win · 1 LinkedIn post",
    "hard": "1 work win",
    "targets": [
      {
        "key": "winlog",
        "label": "Wrote down a work win",
        "count": 1,
        "hard": 1
      },
      {
        "key": "post",
        "label": "Posted on LinkedIn",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "wo23": {
    "level": 13
  },
  "wo14": {
    "level": 13
  },
  "wo25": {
    "level": 14,
    "text": "This week: 90-minute focus blocks on 4 days · under 50 hours, 1 day off · 1 post",
    "hard": "2 focus blocks",
    "targets": [
      {
        "key": "deep",
        "label": "Did a 90-minute focus block",
        "count": 4,
        "hard": 2
      },
      {
        "key": "post",
        "label": "Posted on LinkedIn",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "wo28": {
    "level": 14
  },
  "wo19": {
    "level": 14
  },
  "wo24": {
    "level": 14
  },
  "wo29": {
    "level": 14
  },
  "wo36": {
    "level": 15,
    "text": "This week: Keep it all, under 50 hours, 1 day off",
    "targets": [
      {
        "key": "deep",
        "label": "Did a 90-minute focus block",
        "count": 4,
        "hard": 2
      },
      {
        "key": "post",
        "label": "Posted on LinkedIn",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "wo26": {
    "level": 15
  },
  "wo31": {
    "level": 15
  },
  "wo35": {
    "level": 15
  },
  "wo37": {
    "level": 15
  },
  "wo38": {
    "level": 15
  },
  "wo13": {
    "remove": true
  },
  "wo15": {
    "remove": true
  },
  "wo20": {
    "remove": true
  },
  "wo27": {
    "remove": true
  },
  "wo30": {
    "remove": true
  },
  "wo33": {
    "remove": true
  },
  "wo32": {
    "remove": true
  },
  "wo34": {
    "remove": true
  },
  "le2": {
    "text": "This week: Upskill 3 sessions (ticks from the course) · read a book on 3 days",
    "targets": [
      {
        "key": "upskill",
        "label": "Upskill course session",
        "count": 3,
        "hard": 2
      },
      {
        "key": "read",
        "label": "Read a book",
        "count": 3,
        "hard": 0
      }
    ]
  },
  "le5": {
    "text": "This week: Upskill 3 sessions · try to fix a bug yourself for 10 min before asking AI",
    "targets": [
      {
        "key": "upskill",
        "label": "Upskill course session",
        "count": 3,
        "hard": 2
      }
    ]
  },
  "le8": {
    "targets": [
      {
        "key": "upskill",
        "label": "Upskill course session",
        "count": 4,
        "hard": 2
      },
      {
        "key": "design",
        "label": "Learned 1 system-design topic",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "le10": {
    "targets": [
      {
        "key": "upskill",
        "label": "Upskill course session",
        "count": 4,
        "hard": 2
      }
    ]
  },
  "le12": {
    "text": "This week: Upskill 4 sessions · 1 hour of weekend coding",
    "targets": [
      {
        "key": "upskill",
        "label": "Upskill course session",
        "count": 4,
        "hard": 2
      },
      {
        "key": "build",
        "label": "Weekend coding, 1 hour",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "le15": {
    "text": "This week: Upskill 5 sessions · solve 1 system-design problem on paper, no AI",
    "targets": [
      {
        "key": "upskill",
        "label": "Upskill course session",
        "count": 5,
        "hard": 3
      },
      {
        "key": "design",
        "label": "Did 1 system-design problem, no AI",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "le18": {
    "text": "This week: Upskill 5 sessions · 2 hours of weekend coding",
    "targets": [
      {
        "key": "upskill",
        "label": "Upskill course session",
        "count": 5,
        "hard": 3
      },
      {
        "key": "build",
        "label": "Weekend coding, 2 hours",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "le20": {
    "text": "This week: Upskill 5 sessions · 2 hours of weekend coding",
    "targets": [
      {
        "key": "upskill",
        "label": "Upskill course session",
        "count": 5,
        "hard": 3
      },
      {
        "key": "build",
        "label": "Weekend coding, 2 hours",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "le23": {
    "targets": [
      {
        "key": "upskill",
        "label": "Learning session, 45 min",
        "count": 4,
        "hard": 2
      },
      {
        "key": "noai",
        "label": "Coded 1 session without AI",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "le25": {
    "targets": [
      {
        "key": "upskill",
        "label": "Learning session, 45 min",
        "count": 5,
        "hard": 3
      },
      {
        "key": "paper",
        "label": "Read 1 paper or post + 3-line summary",
        "count": 1,
        "hard": 0
      }
    ]
  },
  "le27": {
    "level": 14
  },
  "le34": {
    "remove": true
  },
  "bo2": {
    "level": 2,
    "text": "Weekly: Sunday: rate neck, arm and shoulder pain 0–10"
  },
  "bo5": {
    "targets": [
      {
        "key": "",
        "label": "Did physio exercises at home",
        "count": 5,
        "hard": 3
      }
    ]
  },
  "bo7": {
    "level": 3
  },
  "bo9": {
    "level": 4
  },
  "sc7": {
    "level": 3
  },
  "sc10": {
    "level": 5
  },
  "ha1": {
    "text": "Night: Cigarettes ≤ 2 · PMO-free"
  },
  "ha2": {
    "level": 4
  },
  "ha3": {
    "level": 6
  },
  "ha7": {
    "level": 3
  },
  "ha8": {
    "text": "Night: ≤ 1 cigarette a day, smoke-free on 3 days · PMO-free"
  },
  "ha11": {
    "text": "Night: Smoke-free on 5 days · PMO-free · phone sleeps outside the bedroom · up for Fajr"
  },
  "ha13": {
    "text": "Night: Smoke-free (quit) · PMO-free · up for Fajr · water 2 L · lights out 23:30"
  },
  "mo1": {
    "targets": [
      {
        "key": "",
        "label": "Reviewed my spending",
        "count": 1,
        "hard": 1
      }
    ]
  },
  "mo16": {
    "targets": [
      {
        "key": "",
        "label": "Reviewed spending + logged cash",
        "count": 1,
        "hard": 1
      }
    ]
  }
};

/** Home and Journey both load at start-up: share one run so the update never applies twice. */
let running: Promise<boolean> | null = null;
export function applyPlanUpdate(db: SQLiteDatabase): Promise<boolean> {
  running ??= run(db).catch((e) => {
    running = null;
    throw e;
  });
  return running;
}

async function run(db: SQLiteDatabase): Promise<boolean> {
  if ((await AsyncStorage.getItem(DONE_KEY).catch(() => null)) === '1') return false;
  // Already applied on another phone (the edits synced here): just remember it.
  const seen = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM journey_edits WHERE summary LIKE ?", [MARK + '%']);
  if (!seen?.n) {
    await applyOps(db, OPS, MARK);
  }
  await AsyncStorage.setItem(DONE_KEY, '1').catch(() => undefined);
  return !seen?.n;
}

/** Applies plan ops as ladder edits, each summary starting with the update's mark. */
export async function applyOps(db: SQLiteDatabase, ops: Record<string, Op>, mark: string): Promise<void> {
  for (const [id, op] of Object.entries(ops)) {
    const item = await db.getFirstAsync<JourneyItemRow>('SELECT * FROM journey_items WHERE id = ?', [id]);
    if (!item) continue;
    if (op.remove) {
      await removeLadderItem(db, item);
      continue;
    }
    const patch: ItemPatch = {};
    if (op.level !== undefined) patch.level = op.level;
    if (op.text !== undefined) patch.text = op.text;
    if (op.hard !== undefined) patch.hard = op.hard;
    if (op.wait !== undefined) patch.wait_json = JSON.stringify({ why: op.wait });
    if (op.targets) {
      const need = parseJson<ItemNeed>(item.need_json) ?? {};
      patch.need_json = JSON.stringify({ ...need, targets: op.targets, count: op.targets[0]!.count, hardCount: op.targets[0]!.hard });
    }
    const moved = op.level !== undefined && op.level !== item.level;
    await editLadderItem(db, item, patch, mark + (moved ? `moved to Level ${op.level}: ` : 'plainer words: ') + (op.text ?? item.text));
  }
}
