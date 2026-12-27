import type { SQLiteDatabase } from 'expo-sqlite';

import { backfillExpenseSubcategories } from '../services/expenseSubcategories';
import { ensureSyncTracking } from '../sync/syncTables';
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

/** Expenses logged from bank texts carry `source` ("sms:<time>|<amount>") so the same payment is never added twice. */
async function ensureExpenseSourceColumn(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ALTER TABLE expenses ADD COLUMN source TEXT;');
  } catch {
    /* column already present */
  }
}

/** Subcategory inside a payment's category (food → lunch…); filled for past payments by backfillExpenseSubcategories. */
async function ensureExpenseSubcategoryColumn(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ALTER TABLE expenses ADD COLUMN subcategory TEXT;');
  } catch {
    /* column already present */
  }
}

/** Net worth from bank alerts: `source` ties an account to its alerts ("Emirates NBD|AED"), `auto_at` = that balance's time. */
async function ensureAssetAutoColumns(db: SQLiteDatabase): Promise<void> {
  for (const col of ['source TEXT', 'auto_at INTEGER']) {
    try {
      await db.execAsync(`ALTER TABLE assets ADD COLUMN ${col};`);
    } catch {
      /* column already present */
    }
  }
}

/** Saving for as one queue: order, rough timing, need or want, and the last web price check (JSON). */
async function ensurePurchaseQueueColumns(db: SQLiteDatabase): Promise<void> {
  for (const col of ['sort_order REAL', "timing TEXT NOT NULL DEFAULT 'date'", 'need INTEGER', 'price_check TEXT', 'watch_below REAL']) {
    try {
      await db.execAsync(`ALTER TABLE purchase_goals ADD COLUMN ${col};`);
    } catch {
      /* column already present */
    }
  }
}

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

/** v2: tasks are ticked off (strike-through) instead of only deleted, and carry a priority. */
async function ensureTaskCompletedColumn(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ALTER TABLE tasks ADD COLUMN completed_at INTEGER;');
  } catch {
    /* exists */
  }
  try {
    await db.execAsync("ALTER TABLE tasks ADD COLUMN priority TEXT NOT NULL DEFAULT 'med';");
  } catch {
    /* exists */
  }
}

/** v2: saved hadith (with personal note) and break-a-habit details layered on `habits`. */
async function ensureHadithAndQuitTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS hadith_bookmarks (
      key TEXT PRIMARY KEY NOT NULL,
      collection TEXT NOT NULL,
      number INTEGER NOT NULL,
      text_en TEXT NOT NULL,
      text_ar TEXT,
      grade TEXT,
      note TEXT,
      saved_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS quit_profiles (
      habit_id TEXT PRIMARY KEY NOT NULL,
      triggers_json TEXT NOT NULL DEFAULT '[]',
      swap TEXT,
      cost_kind TEXT NOT NULL DEFAULT 'time',
      cost_per_day REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS quit_events (
      id TEXT PRIMARY KEY NOT NULL,
      habit_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      trigger TEXT,
      at INTEGER NOT NULL,
      FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_quit_events_habit ON quit_events(habit_id, at);
  `);
}

/** v2: flexible-interval routines ("every 1 to 2 weeks") and a daily mood/reflection. */
async function ensureRoutineAndReflectionTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS routines (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'thing',
      min_days INTEGER NOT NULL,
      max_days INTEGER NOT NULL,
      nudge TEXT,
      phone TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS routine_logs (
      id TEXT PRIMARY KEY NOT NULL,
      routine_id TEXT NOT NULL,
      at INTEGER NOT NULL,
      note TEXT,
      FOREIGN KEY (routine_id) REFERENCES routines(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_routine_logs ON routine_logs(routine_id, at);
    CREATE TABLE IF NOT EXISTS daily_reflections (
      day TEXT PRIMARY KEY NOT NULL,
      mood INTEGER NOT NULL,
      note TEXT,
      updated_at INTEGER NOT NULL
    );
  `);
}

/** v2: purchase goals, debts & loans, library, flashcards, courses, explore inbox, dua journal, net worth assets. */
async function ensureMoneyAndLearningTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS purchase_goals (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      price REAL NOT NULL,
      target_date TEXT,
      link TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'saving',
      cool_off_until TEXT,
      bought_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS purchase_contributions (
      id TEXT PRIMARY KEY NOT NULL,
      goal_id TEXT NOT NULL,
      amount REAL NOT NULL,
      at INTEGER NOT NULL,
      note TEXT,
      FOREIGN KEY (goal_id) REFERENCES purchase_goals(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS debts (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL,
      person TEXT NOT NULL,
      title TEXT,
      principal REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'AED',
      due_date TEXT,
      interest_rate REAL,
      monthly_payment REAL,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS debt_payments (
      id TEXT PRIMARY KEY NOT NULL,
      debt_id TEXT NOT NULL,
      amount REAL NOT NULL,
      at INTEGER NOT NULL,
      note TEXT,
      FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS library_items (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT,
      source_url TEXT,
      content TEXT,
      file_uri TEXT,
      analysis_json TEXT,
      status TEXT NOT NULL DEFAULT 'to_read',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS flashcards (
      id TEXT PRIMARY KEY NOT NULL,
      item_id TEXT NOT NULL,
      front TEXT NOT NULL,
      back TEXT NOT NULL,
      due_day TEXT NOT NULL,
      interval_days INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (item_id) REFERENCES library_items(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS courses (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      source_text TEXT,
      file_uri TEXT,
      plan_json TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS course_modules (
      id TEXT PRIMARY KEY NOT NULL,
      course_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      title TEXT NOT NULL,
      summary TEXT,
      status TEXT NOT NULL DEFAULT 'todo',
      checklist_json TEXT,
      notes TEXT,
      minutes INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS explore_items (
      id TEXT PRIMARY KEY NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'inbox',
      notes TEXT,
      summary_json TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'bank',
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'AED',
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS duas (
      id TEXT PRIMARY KEY NOT NULL,
      text TEXT NOT NULL,
      about TEXT,
      note TEXT,
      answered_at INTEGER,
      answered_note TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
}

/** AI experts: a named advisor per life area, with a profile of what it knows about the user. */
async function ensureExpertsTable(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS experts (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      emoji TEXT NOT NULL DEFAULT '✨',
      focus TEXT,
      profile TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  try {
    await db.execAsync("ALTER TABLE experts ADD COLUMN kind TEXT NOT NULL DEFAULT 'advisor';");
  } catch {
    /* exists */
  }
}

/** Optional reminder time ("HH:mm") on the task's due day, for notifications. */
async function ensureTaskRemindTime(db: SQLiteDatabase): Promise<void> {
  try {
    await db.execAsync('ALTER TABLE tasks ADD COLUMN remind_time TEXT;');
  } catch {
    /* exists */
  }
}

/**
 * Journey mode: 8 areas, each climbing 15 camps. The ladders are data (journey_items) so they can be
 * edited later; nights and weeks record what counted toward the current camp.
 */
async function ensureJourneyTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS journey_areas (
      area TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      cadence TEXT NOT NULL DEFAULT 'week',
      camp INTEGER NOT NULL DEFAULT 1,
      camp_started TEXT NOT NULL,
      today_text TEXT,
      goal15 TEXT,
      config_json TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS journey_items (
      id TEXT PRIMARY KEY NOT NULL,
      area TEXT NOT NULL,
      level INTEGER NOT NULL,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      hard TEXT,
      part TEXT,
      replaces TEXT,
      need_json TEXT,
      wait_json TEXT,
      done_at INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_journey_items_area ON journey_items(area, level);
    CREATE TABLE IF NOT EXISTS journey_nights (
      area TEXT NOT NULL,
      day TEXT NOT NULL,
      status TEXT NOT NULL,
      answers_json TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (area, day)
    );
    CREATE TABLE IF NOT EXISTS journey_weeks (
      area TEXT NOT NULL,
      week TEXT NOT NULL,
      taps INTEGER NOT NULL DEFAULT 0,
      status TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (area, week)
    );
    CREATE TABLE IF NOT EXISTS journey_levelups (
      id TEXT PRIMARY KEY NOT NULL,
      area TEXT NOT NULL,
      from_camp INTEGER NOT NULL,
      to_camp INTEGER NOT NULL,
      at INTEGER NOT NULL,
      seen INTEGER NOT NULL DEFAULT 0
    );
  `);
  for (const col of ['target_taps', 'day_taps']) {
    try {
      await db.execAsync(`ALTER TABLE journey_weeks ADD COLUMN ${col} TEXT;`);
    } catch {
      /* column already present */
    }
  }
  try {
    await db.execAsync('ALTER TABLE journey_items ADD COLUMN skipped_at INTEGER;');
  } catch {
    /* column already present */
  }
}

/** Every change made to a Journey ladder, with the item before and after, so each one can be undone. */
async function ensureLadderEditsTable(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS journey_edits (
      id TEXT PRIMARY KEY NOT NULL,
      area TEXT NOT NULL,
      item_id TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      at INTEGER NOT NULL,
      undone_at INTEGER,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_journey_edits_at ON journey_edits(at);
  `);
}

/** Monthly challenges: one picked per month (daily ticks, or a one-off to finish), on top of the camps. */
async function ensureChallengeTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS challenges (
      id TEXT PRIMARY KEY NOT NULL,
      month TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT,
      kind TEXT NOT NULL DEFAULT 'daily',
      start_day TEXT NOT NULL,
      end_day TEXT NOT NULL,
      done_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_challenges_month ON challenges(month);
    CREATE TABLE IF NOT EXISTS challenge_days (
      challenge_id TEXT NOT NULL,
      day TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (challenge_id, day)
    );
  `);
}

/** Keep in touch: people to call, message or visit every so often, and each time you did. */
async function ensureKeepInTouchTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS keep_in_touch (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      how TEXT NOT NULL DEFAULT 'call',
      every TEXT NOT NULL DEFAULT 'week',
      remind TEXT NOT NULL DEFAULT 'due',
      note TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS keep_in_touch_logs (
      id TEXT PRIMARY KEY NOT NULL,
      contact_id TEXT NOT NULL,
      day TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_keep_in_touch_logs ON keep_in_touch_logs(contact_id, day);
  `);
}

/** One row a day from Health Connect (the Fitbit): what the Journey ticks and the coach read. */
async function ensureHealthDaysTable(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS health_days (
      day TEXT PRIMARY KEY NOT NULL,
      steps INTEGER,
      kcal REAL,
      distance_m REAL,
      sleep_start TEXT,
      sleep_end TEXT,
      sleep_min INTEGER,
      rest_hr REAL,
      hrv REAL,
      spo2 REAL,
      breath REAL,
      weight REAL,
      workouts_json TEXT,
      updated_at INTEGER NOT NULL
    );
  `);
}

/** The coach: meals you send (photo or typed), and its daily / weekly notes. */
async function ensureCoachTables(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS coach_meals (
      id TEXT PRIMARY KEY NOT NULL,
      day TEXT NOT NULL,
      at INTEGER NOT NULL,
      slot TEXT,
      title TEXT NOT NULL,
      kcal REAL NOT NULL DEFAULT 0,
      protein REAL,
      carbs REAL,
      fat REAL,
      items_json TEXT,
      note TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_coach_meals_day ON coach_meals(day);
    CREATE TABLE IF NOT EXISTS coach_notes (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL,
      key TEXT NOT NULL,
      data_json TEXT NOT NULL,
      state TEXT,
      updated_at INTEGER NOT NULL
    );
  `);
}

/** Courses are tracked as ongoing / upcoming / completed, with optional dates on the course and each module. */
async function ensureCourseTracking(db: SQLiteDatabase): Promise<void> {
  for (const sql of [
    "ALTER TABLE courses ADD COLUMN status TEXT NOT NULL DEFAULT 'ongoing';",
    'ALTER TABLE courses ADD COLUMN start_day TEXT;',
    'ALTER TABLE courses ADD COLUMN end_day TEXT;',
    'ALTER TABLE course_modules ADD COLUMN start_day TEXT;',
    'ALTER TABLE course_modules ADD COLUMN end_day TEXT;',
  ]) {
    try {
      await db.execAsync(sql);
    } catch {
      /* exists */
    }
  }
}

/**
 * Mail: one row per email the Gmail script sent in (Supabase `mail_items`), with what the AI made
 * of it. kind 'read' = reading list (summary card), 'inbox' = maybe a Needs you item.
 * status: pending (not looked at yet) · ready / show (keep) · hidden (not an article, or not needed).
 * state: new · seen · read · saved (reading) · done (needs).
 */
async function ensureMailTable(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS mail_items (
      id TEXT PRIMARY KEY NOT NULL,
      thread_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      from_name TEXT,
      from_addr TEXT,
      subject TEXT,
      snippet TEXT,
      sent_at INTEGER NOT NULL,
      post_url TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      tries INTEGER NOT NULL DEFAULT 0,
      title TEXT,
      summary TEXT,
      read_mins INTEGER,
      need_kind TEXT,
      need_sub TEXT,
      due_day TEXT,
      state TEXT NOT NULL DEFAULT 'new',
      deck_day TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mail_items_kind ON mail_items(kind, status, sent_at);
    CREATE INDEX IF NOT EXISTS idx_mail_items_deck ON mail_items(deck_day);
  `);
  // Reading list: Substack archive posts (source), the publication, a topic, today's picks.
  for (const col of ['source TEXT', 'pub TEXT', 'url_key TEXT', 'subtitle TEXT', 'category TEXT', 'pick_day TEXT', 'paid INTEGER']) {
    try {
      await db.execAsync(`ALTER TABLE mail_items ADD COLUMN ${col};`);
    } catch {
      /* exists */
    }
  }
  await db.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_mail_items_url ON mail_items(url_key);
    CREATE INDEX IF NOT EXISTS idx_mail_items_pick ON mail_items(pick_day);
    CREATE INDEX IF NOT EXISTS idx_mail_items_topic ON mail_items(kind, category, sent_at);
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
  await ensureTaskCompletedColumn(db);
  await ensureHadithAndQuitTables(db);
  await ensureRoutineAndReflectionTables(db);
  await ensureMoneyAndLearningTables(db);
  await ensureCourseTracking(db);
  await ensureExpertsTable(db);
  await ensureTaskRemindTime(db);
  await ensureJourneyTables(db);
  await ensureChallengeTables(db);
  await ensureLadderEditsTable(db);
  await ensureKeepInTouchTables(db);
  await ensureHealthDaysTable(db);
  await ensureCoachTables(db);
  await ensurePurchaseQueueColumns(db);
  await ensureAssetAutoColumns(db);
  await ensureExpenseSourceColumn(db);
  await ensureExpenseSubcategoryColumn(db);
  await ensureMailTable(db);
  // Last: triggers are built from the final columns of every synced table.
  await ensureSyncTracking(db);
  // After the triggers, so the filled-in subcategories sync.
  await backfillExpenseSubcategories(db);
}
