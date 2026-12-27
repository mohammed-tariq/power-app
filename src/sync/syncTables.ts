import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Tables mirrored to Supabase, parents before children, with their primary-key columns.
 * Anything not listed (e.g. inspiration_cache, a re-downloadable cache) stays on the phone.
 */
export const SYNC_TABLES: { name: string; pk: string[] }[] = [
  { name: 'tasks', pk: ['id'] },
  { name: 'goals', pk: ['id'] },
  { name: 'habits', pk: ['id'] },
  { name: 'habit_logs', pk: ['id'] },
  { name: 'habit_relapses', pk: ['id'] },
  { name: 'quit_profiles', pk: ['habit_id'] },
  { name: 'quit_events', pk: ['id'] },
  { name: 'trackers', pk: ['id'] },
  { name: 'tracker_logs', pk: ['id'] },
  { name: 'expenses', pk: ['id'] },
  { name: 'expense_category_targets', pk: ['category'] },
  { name: 'subscriptions', pk: ['id'] },
  { name: 'note_nodes', pk: ['id'] },
  { name: 'note_blocks', pk: ['id'] },
  { name: 'fitness_profile', pk: ['id'] },
  { name: 'weight_entries', pk: ['id'] },
  { name: 'spiritual_routines', pk: ['id'] },
  { name: 'spiritual_daily_progress', pk: ['routine_id', 'day'] },
  { name: 'fard_prayer_log', pk: ['day', 'prayer'] },
  { name: 'tahajjud_month', pk: ['month'] },
  { name: 'tahajjud_slot', pk: ['id'] },
  { name: 'hadith_bookmarks', pk: ['key'] },
  { name: 'routines', pk: ['id'] },
  { name: 'routine_logs', pk: ['id'] },
  { name: 'daily_reflections', pk: ['day'] },
  { name: 'purchase_goals', pk: ['id'] },
  { name: 'purchase_contributions', pk: ['id'] },
  { name: 'debts', pk: ['id'] },
  { name: 'debt_payments', pk: ['id'] },
  { name: 'library_items', pk: ['id'] },
  { name: 'flashcards', pk: ['id'] },
  { name: 'courses', pk: ['id'] },
  { name: 'course_modules', pk: ['id'] },
  { name: 'explore_items', pk: ['id'] },
  { name: 'duas', pk: ['id'] },
  { name: 'assets', pk: ['id'] },
  { name: 'experts', pk: ['id'] },
  { name: 'journey_areas', pk: ['area'] },
  { name: 'journey_items', pk: ['id'] },
  { name: 'journey_nights', pk: ['area', 'day'] },
  { name: 'journey_weeks', pk: ['area', 'week'] },
  { name: 'journey_levelups', pk: ['id'] },
  { name: 'challenges', pk: ['id'] },
  { name: 'challenge_days', pk: ['challenge_id', 'day'] },
  { name: 'journey_edits', pk: ['id'] },
  { name: 'keep_in_touch', pk: ['id'] },
  { name: 'keep_in_touch_logs', pk: ['id'] },
  { name: 'health_days', pk: ['day'] },
  { name: 'coach_meals', pk: ['id'] },
  { name: 'coach_notes', pk: ['id'] },
  { name: 'mail_items', pk: ['id'] },
];

export const pkSeparator = '|';

/** SQL expression for a row's sync key, e.g. `NEW.day || '|' || NEW.prayer`. */
function pkExpr(alias: 'NEW' | 'OLD', pk: string[]): string {
  return pk.map((c) => `CAST(${alias}.${c} AS TEXT)`).join(` || '${pkSeparator}' || `);
}

export async function tableColumns(db: SQLiteDatabase, table: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  return rows.map((r) => r.name);
}

/**
 * Change tracking: triggers copy every insert/update/delete on synced tables into
 * `sync_outbox`, which the sync engine drains to Supabase. Writes applied *from* the cloud
 * set sync_state.applying = 1 so they don't echo back. Triggers are rebuilt on every launch
 * so they always cover the current columns.
 */
export async function ensureSyncTracking(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_outbox (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      tbl TEXT NOT NULL,
      pk TEXT NOT NULL,
      data TEXT,
      deleted INTEGER NOT NULL DEFAULT 0,
      changed_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      applying INTEGER NOT NULL DEFAULT 0,
      last_pull TEXT,
      user_id TEXT,
      bootstrapped INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO sync_state (id, applying, bootstrapped) VALUES (1, 0, 0);
    UPDATE sync_state SET applying = 0 WHERE id = 1;
  `);

  const now = `CAST(strftime('%s','now') AS INTEGER) * 1000`;
  const guard = `WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0`;
  for (const t of SYNC_TABLES) {
    const cols = await tableColumns(db, t.name);
    if (!cols.length) continue;
    const json = (alias: string) => `json_object(${cols.map((c) => `'${c}', ${alias}.${c}`).join(', ')})`;
    await db.execAsync(`
      DROP TRIGGER IF EXISTS sync_ins_${t.name};
      DROP TRIGGER IF EXISTS sync_upd_${t.name};
      DROP TRIGGER IF EXISTS sync_del_${t.name};
      CREATE TRIGGER sync_ins_${t.name} AFTER INSERT ON ${t.name} ${guard} BEGIN
        INSERT INTO sync_outbox (tbl, pk, data, deleted, changed_at)
        VALUES ('${t.name}', ${pkExpr('NEW', t.pk)}, ${json('NEW')}, 0, ${now});
      END;
      CREATE TRIGGER sync_upd_${t.name} AFTER UPDATE ON ${t.name} ${guard} BEGIN
        INSERT INTO sync_outbox (tbl, pk, data, deleted, changed_at)
        VALUES ('${t.name}', ${pkExpr('NEW', t.pk)}, ${json('NEW')}, 0, ${now});
      END;
      CREATE TRIGGER sync_del_${t.name} AFTER DELETE ON ${t.name} ${guard} BEGIN
        INSERT INTO sync_outbox (tbl, pk, data, deleted, changed_at)
        VALUES ('${t.name}', ${pkExpr('OLD', t.pk)}, NULL, 1, ${now});
      END;
    `);
  }
}

/** Queue every existing row (first sign-in on a device that already has data). */
export async function enqueueAllRows(db: SQLiteDatabase): Promise<void> {
  const now = Date.now();
  for (const t of SYNC_TABLES) {
    const cols = await tableColumns(db, t.name);
    if (!cols.length) continue;
    const json = `json_object(${cols.map((c) => `'${c}', ${c}`).join(', ')})`;
    const pk = t.pk.map((c) => `CAST(${c} AS TEXT)`).join(` || '${pkSeparator}' || `);
    await db.runAsync(
      `INSERT INTO sync_outbox (tbl, pk, data, deleted, changed_at) SELECT '${t.name}', ${pk}, ${json}, 0, ? FROM ${t.name}`,
      [now],
    );
  }
}
