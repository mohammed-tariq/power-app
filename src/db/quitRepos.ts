import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

/** Break-a-habit details for a `habits` row with mode `break_bad`. */
export type QuitCostKind = 'time' | 'money';

export type QuitProfile = {
  habit_id: string;
  triggers: string[];
  swap: string | null;
  cost_kind: QuitCostKind;
  /** Hours (time) or AED (money) lost on a day you give in. */
  cost_per_day: number;
};

export type QuitEventKind = 'urge' | 'slip';

export type QuitEventRow = {
  id: string;
  habit_id: string;
  kind: QuitEventKind;
  trigger: string | null;
  at: number;
};

type ProfileRow = Omit<QuitProfile, 'triggers'> & { triggers_json: string };

export async function getQuitProfiles(db: SQLiteDatabase): Promise<Map<string, QuitProfile>> {
  const rows = await db.getAllAsync<ProfileRow>('SELECT * FROM quit_profiles');
  return new Map(
    rows.map((r) => {
      let triggers: string[] = [];
      try {
        triggers = JSON.parse(r.triggers_json) as string[];
      } catch {
        /* keep empty */
      }
      return [r.habit_id, { habit_id: r.habit_id, triggers, swap: r.swap, cost_kind: r.cost_kind, cost_per_day: r.cost_per_day }];
    }),
  );
}

export async function upsertQuitProfile(db: SQLiteDatabase, p: QuitProfile): Promise<void> {
  await db.runAsync(
    `INSERT INTO quit_profiles (habit_id, triggers_json, swap, cost_kind, cost_per_day) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(habit_id) DO UPDATE SET triggers_json = excluded.triggers_json, swap = excluded.swap,
       cost_kind = excluded.cost_kind, cost_per_day = excluded.cost_per_day`,
    [p.habit_id, JSON.stringify(p.triggers), p.swap, p.cost_kind, p.cost_per_day],
  );
}

export async function addQuitEvent(
  db: SQLiteDatabase,
  habitId: string,
  kind: QuitEventKind,
  trigger: string | null = null,
): Promise<void> {
  await db.runAsync('INSERT INTO quit_events (id, habit_id, kind, trigger, at) VALUES (?, ?, ?, ?, ?)', [
    Crypto.randomUUID(),
    habitId,
    kind,
    trigger,
    Date.now(),
  ]);
}

export async function getQuitEvents(db: SQLiteDatabase, habitId?: string): Promise<QuitEventRow[]> {
  return habitId
    ? db.getAllAsync<QuitEventRow>('SELECT * FROM quit_events WHERE habit_id = ? ORDER BY at DESC', [habitId])
    : db.getAllAsync<QuitEventRow>('SELECT * FROM quit_events ORDER BY at DESC');
}
