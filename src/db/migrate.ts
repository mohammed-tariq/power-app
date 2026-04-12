import type { SQLiteDatabase } from 'expo-sqlite';

import { computeGoalTargetDate } from '../utils/goalHorizon';
import type { GoalHorizon } from './types';

const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    recurrence TEXT NOT NULL DEFAULT 'daily',
    sort_order INTEGER NOT NULL DEFAULT 0,
    image_uri TEXT,
    sketch_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    horizon TEXT NOT NULL DEFAULT 'monthly',
    target_date INTEGER,
    progress INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    mode TEXT NOT NULL DEFAULT 'streak',
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS habit_logs (
    id TEXT PRIMARY KEY NOT NULL,
    habit_id TEXT NOT NULL,
    day TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS habit_logs_unique ON habit_logs(habit_id, day);
  CREATE TABLE IF NOT EXISTS trackers (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    kind TEXT NOT NULL DEFAULT 'boolean',
    target_value REAL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tracker_logs (
    id TEXT PRIMARY KEY NOT NULL,
    tracker_id TEXT NOT NULL,
    day TEXT NOT NULL,
    value REAL NOT NULL DEFAULT 0,
    FOREIGN KEY (tracker_id) REFERENCES trackers(id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS tracker_logs_unique ON tracker_logs(tracker_id, day);
  CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    amount REAL NOT NULL,
    category TEXT,
    is_planned INTEGER NOT NULL DEFAULT 0,
    date INTEGER NOT NULL,
    notes TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS inspiration_cache (
    cache_key TEXT PRIMARY KEY NOT NULL,
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS note_nodes (
    id TEXT PRIMARY KEY NOT NULL,
    parent_id TEXT,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (parent_id) REFERENCES note_nodes(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_note_nodes_parent ON note_nodes(parent_id);

  CREATE TABLE IF NOT EXISTS note_blocks (
    id TEXT PRIMARY KEY NOT NULL,
    page_id TEXT NOT NULL,
    block_type TEXT NOT NULL DEFAULT 'text',
    content TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (page_id) REFERENCES note_nodes(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_note_blocks_page ON note_blocks(page_id);

  CREATE TABLE IF NOT EXISTS fitness_profile (
    id TEXT PRIMARY KEY NOT NULL,
    goal_weight REAL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS weight_entries (
    id TEXT PRIMARY KEY NOT NULL,
    weight REAL NOT NULL,
    day TEXT NOT NULL,
    notes TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS weight_entries_day_unique ON weight_entries(day);
  `,
];

async function ensureNoteBodyMarkdownColumn(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ALTER TABLE note_nodes ADD COLUMN body_markdown TEXT;');
  } catch {
    /* column already present */
  }
}

/** Legacy table removed from schema; drop if it exists from older installs. */
async function dropLegacyPointsTable(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('DROP TABLE IF EXISTS points_entries;');
  } catch {
    /* ignore */
  }
}

async function ensureHabitStreakSchema(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ALTER TABLE habits ADD COLUMN first_started_at INTEGER;');
  } catch {
    /* exists */
  }
  try {
    await db.execAsync('ALTER TABLE habits ADD COLUMN current_streak_started_at INTEGER;');
  } catch {
    /* exists */
  }
  try {
    await db.execAsync('ALTER TABLE habits ADD COLUMN total_relapses INTEGER NOT NULL DEFAULT 0;');
  } catch {
    /* exists */
  }
  await db.runAsync(
    `UPDATE habits SET
      first_started_at = COALESCE(first_started_at, created_at),
      current_streak_started_at = COALESCE(current_streak_started_at, created_at)
     WHERE first_started_at IS NULL OR current_streak_started_at IS NULL`,
  );
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS habit_relapses (
      id TEXT PRIMARY KEY NOT NULL,
      habit_id TEXT NOT NULL,
      relapsed_at INTEGER NOT NULL,
      FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE
    );
  `);
  await db.execAsync(
    'CREATE INDEX IF NOT EXISTS idx_habit_relapses_habit ON habit_relapses(habit_id);',
  );
}

async function ensureTaskExpiryColumns(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ALTER TABLE tasks ADD COLUMN expiry_kind TEXT;');
  } catch {
    /* exists */
  }
  try {
    await db.execAsync('ALTER TABLE tasks ADD COLUMN due_at INTEGER;');
  } catch {
    /* exists */
  }
}

/** Map legacy goal horizons and refresh `target_date` from `created_at`. */
async function migrateGoalHorizons(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`UPDATE goals SET horizon = 'one_month' WHERE horizon = 'monthly';`);
  await db.execAsync(`UPDATE goals SET horizon = 'three_month' WHERE horizon = 'quarterly';`);
  await db.execAsync(`UPDATE goals SET horizon = 'six_month' WHERE horizon = 'half_year';`);
  const rows = await db.getAllAsync<{ id: string; created_at: number; horizon: string }>(
    'SELECT id, created_at, horizon FROM goals WHERE target_date IS NULL',
  );
  const valid: GoalHorizon[] = ['one_month', 'three_month', 'six_month', 'one_year'];
  for (const r of rows) {
    if (!valid.includes(r.horizon as GoalHorizon)) continue;
    const td = computeGoalTargetDate(r.created_at, r.horizon as GoalHorizon);
    await db.runAsync('UPDATE goals SET target_date = ? WHERE id = ?', [td, r.id]);
  }
}

async function ensureSpiritualRoutineTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS spiritual_routines (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'once',
      target_per_day INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS spiritual_daily_progress (
      routine_id TEXT NOT NULL,
      day TEXT NOT NULL,
      count_done INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (routine_id, day),
      FOREIGN KEY (routine_id) REFERENCES spiritual_routines(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_spiritual_progress_day ON spiritual_daily_progress(day);
  `);
}

async function ensurePrayerTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS fard_prayer_log (
      day TEXT NOT NULL,
      prayer TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (day, prayer)
    );
    CREATE INDEX IF NOT EXISTS idx_fard_prayer_day ON fard_prayer_log(day);

    CREATE TABLE IF NOT EXISTS tahajjud_month (
      month TEXT PRIMARY KEY NOT NULL,
      target_count INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tahajjud_slot (
      id TEXT PRIMARY KEY NOT NULL,
      month TEXT NOT NULL,
      slot_index INTEGER NOT NULL,
      completed_at INTEGER,
      UNIQUE(month, slot_index)
    );
    CREATE INDEX IF NOT EXISTS idx_tahajjud_slot_month ON tahajjud_slot(month);
  `);
}

async function ensureExpenseCurrencyColumn(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync("ALTER TABLE expenses ADD COLUMN currency TEXT DEFAULT 'AED';");
  } catch {
    /* exists */
  }
  try {
    await db.execAsync("UPDATE expenses SET currency = 'AED' WHERE currency IS NULL;");
  } catch {
    /* ignore */
  }
}

async function ensureExpenseSpentAtColumn(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ALTER TABLE expenses ADD COLUMN spent_at INTEGER;');
  } catch {
    /* exists */
  }
  try {
    await db.execAsync('UPDATE expenses SET spent_at = date WHERE spent_at IS NULL;');
  } catch {
    /* ignore */
  }
}

async function migrateLegacyExpenseCategoryIds(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`UPDATE expenses SET category = 'food' WHERE category = 'cafe';`);
  await db.execAsync(`UPDATE expenses SET category = 'internet_bills' WHERE category = 'bills';`);
}

async function ensureExpenseCategoryTargetsTable(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS expense_category_targets (
      category TEXT PRIMARY KEY NOT NULL,
      max_amount_aed REAL NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
}

async function ensureSubscriptionsTable(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'AED',
      renews_on TEXT NOT NULL,
      notes TEXT,
      suppress_reminder INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_subscriptions_renews ON subscriptions(renews_on);
  `);
}

export async function runMigrations(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys = ON;');
  for (const sql of MIGRATIONS) {
    await db.execAsync(sql);
  }
  await ensureNoteBodyMarkdownColumn(db);
  await dropLegacyPointsTable(db);
  await ensureHabitStreakSchema(db);
  await ensureTaskExpiryColumns(db);
  await migrateGoalHorizons(db);
  await ensurePrayerTables(db);
  await ensureSpiritualRoutineTables(db);
  await ensureExpenseCurrencyColumn(db);
  await ensureExpenseSpentAtColumn(db);
  await migrateLegacyExpenseCategoryIds(db);
  await ensureExpenseCategoryTargetsTable(db);
  await ensureSubscriptionsTable(db);
}
