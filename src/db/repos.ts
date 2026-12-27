import type { SQLiteDatabase } from 'expo-sqlite';

import { rememberDeletedPayment } from '../services/deletedPayments';
import * as Crypto from 'expo-crypto';
import { addDays, endOfDay, startOfDay } from 'date-fns';
import { computeGoalTargetDate } from '../utils/goalHorizon';
import { guessSubcategory, validSubcategory } from '../data/expenseSubcategories';
import { formatRepeat, occurrenceAfter, occurrenceBefore, occurrenceFrom, parseRepeat, taskRepeat } from '../utils/taskRepeat';
import type {
  ExpenseCategoryTargetRow,
  ExpenseRow,
  SubscriptionRow,
  FitnessProfileRow,
  GoalHorizon,
  GoalRow,
  HabitLogRow,
  HabitMode,
  HabitRelapseRow,
  HabitRow,
  NoteBlockRow,
  NoteBlockType,
  NoteNodeRow,
  NoteNodeType,
  TaskExpiryKind,
  TaskPriority,
  TaskRecurrence,
  TaskRow,
  TrackerKind,
  TrackerLogRow,
  TrackerRow,
  WeightEntryRow,
} from './types';

function now() {
  return Date.now();
}

/**
 * Pins a repeating task's rule to concrete days and moves its due date to the first occurrence on or after
 * its start day (never before today). One-off tasks pass through unchanged.
 */
function scheduleRepeat(recurrence: string, dueAt: number | null): { recurrence: string; due_at: number | null } {
  const rule = parseRepeat(recurrence, new Date(dueAt ?? now()));
  if (rule.kind === 'none') return { recurrence: 'none', due_at: dueAt };
  const first = occurrenceFrom(rule, new Date(Math.max(dueAt ?? 0, startOfDay(new Date()).getTime())));
  return { recurrence: formatRepeat(rule), due_at: first ? endOfDay(first).getTime() : dueAt };
}

/**
 * Keeps repeating tasks on their current occurrence: gives undated ones their first date, and replaces a missed
 * occurrence once a newer one has arrived (a missed weekly task stays overdue until its next week day).
 */
async function rollRepeatingTasks(db: SQLiteDatabase, rows: TaskRow[]): Promise<void> {
  const today = startOfDay(new Date());
  for (const r of rows) {
    if (r.recurrence === 'none' || (r.completed_at != null && r.completed_at >= today.getTime())) continue;
    const rule = taskRepeat(r);
    if (rule.kind === 'none') continue;
    let due = r.due_at ?? null;
    if (due == null) due = endOfDay(occurrenceFrom(rule, today) ?? today).getTime();
    else if (due < today.getTime()) {
      const latest = occurrenceBefore(rule, addDays(today, 1));
      if (latest && latest.getTime() > startOfDay(due).getTime()) due = endOfDay(latest).getTime();
    }
    const recurrence = formatRepeat(rule);
    if (due === r.due_at && recurrence === r.recurrence) continue;
    const t = now();
    await db.runAsync("UPDATE tasks SET recurrence = ?, due_at = ?, expiry_kind = 'custom', updated_at = ? WHERE id = ?", [recurrence, due, t, r.id]);
    Object.assign(r, { recurrence, due_at: due, expiry_kind: 'custom', updated_at: t });
  }
}

export async function getTasks(db: SQLiteDatabase): Promise<TaskRow[]> {
  const rows = await db.getAllAsync<TaskRow>(
    'SELECT * FROM tasks ORDER BY sort_order ASC, created_at ASC',
  );
  await rollRepeatingTasks(db, rows);
  return rows.map((r) => ({
    ...r,
    expiry_kind: r.expiry_kind ?? null,
    due_at: r.due_at ?? null,
    completed_at: r.completed_at ?? null,
    priority: r.priority ?? 'med',
  }));
}

export async function getTask(db: SQLiteDatabase, id: string): Promise<TaskRow | null> {
  const r = await db.getFirstAsync<TaskRow>('SELECT * FROM tasks WHERE id = ?', [id]);
  if (!r) return null;
  return {
    ...r,
    expiry_kind: r.expiry_kind ?? null,
    due_at: r.due_at ?? null,
    completed_at: r.completed_at ?? null,
    priority: r.priority ?? 'med',
  };
}

export async function insertTask(
  db: SQLiteDatabase,
  input: {
    title: string;
    description?: string | null;
    recurrence: TaskRecurrence;
    image_uri?: string | null;
    sketch_json?: string | null;
    expiry_kind?: TaskExpiryKind;
    due_at?: number | null;
    priority?: TaskPriority;
    remind_time?: string | null;
  },
): Promise<TaskRow> {
  const id = Crypto.randomUUID();
  const t = now();
  const sort = await db.getFirstAsync<{ m: number }>(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 as m FROM tasks',
  );
  const sort_order = sort?.m ?? 0;
  const { recurrence, due_at } = scheduleRepeat(input.recurrence, input.due_at ?? null);
  const expiry_kind = recurrence !== 'none' ? 'custom' : (input.expiry_kind ?? null);
  await db.runAsync(
    `INSERT INTO tasks (id, title, description, recurrence, sort_order, image_uri, sketch_json, expiry_kind, due_at, priority, remind_time, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.title,
      input.description ?? null,
      recurrence,
      sort_order,
      input.image_uri ?? null,
      input.sketch_json ?? null,
      expiry_kind,
      due_at,
      input.priority ?? 'med',
      input.remind_time ?? null,
      t,
      t,
    ],
  );
  const row = await db.getFirstAsync<TaskRow>('SELECT * FROM tasks WHERE id = ?', [id]);
  if (!row) throw new Error('insertTask failed');
  return row;
}

export async function updateTask(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<
    Pick<
      TaskRow,
      | 'title'
      | 'description'
      | 'recurrence'
      | 'image_uri'
      | 'sketch_json'
      | 'sort_order'
      | 'expiry_kind'
      | 'due_at'
      | 'priority'
      | 'remind_time'
    >
  >,
): Promise<void> {
  const t = now();
  const cur = await db.getFirstAsync<TaskRow>('SELECT * FROM tasks WHERE id = ?', [id]);
  if (!cur) return;
  const next: TaskRow = {
    ...cur,
    ...patch,
    updated_at: t,
  };
  if ('recurrence' in patch || 'due_at' in patch) {
    Object.assign(next, scheduleRepeat(next.recurrence, next.due_at));
    if (next.recurrence !== 'none') next.expiry_kind = 'custom';
  }
  await db.runAsync(
    `UPDATE tasks SET title = ?, description = ?, recurrence = ?, sort_order = ?, image_uri = ?, sketch_json = ?, expiry_kind = ?, due_at = ?, priority = ?, remind_time = ?, updated_at = ?
     WHERE id = ?`,
    [
      next.title,
      next.description,
      next.recurrence,
      next.sort_order,
      next.image_uri,
      next.sketch_json,
      next.expiry_kind ?? null,
      next.due_at ?? null,
      next.priority ?? 'med',
      next.remind_time ?? null,
      t,
      id,
    ],
  );
}

/**
 * Ticks a task off or back on. A repeating task moves on to its next occurrence when ticked (ticking early
 * counts for the upcoming one) and back to the one it was on when unticked.
 */
export async function setTaskCompleted(db: SQLiteDatabase, id: string, done: boolean): Promise<void> {
  const t = now();
  const cur = await getTask(db, id);
  if (!cur) return;
  let due = cur.due_at;
  const rule = taskRepeat(cur);
  if (rule.kind !== 'none') {
    if (done) {
      const from = new Date(Math.max(startOfDay(new Date()).getTime(), cur.due_at ?? 0));
      const next = occurrenceAfter(rule, from);
      if (next) due = endOfDay(next).getTime();
    } else if (cur.completed_at != null && cur.due_at != null) {
      const prev = occurrenceBefore(rule, new Date(cur.due_at));
      if (prev) due = endOfDay(prev).getTime();
    }
  }
  await db.runAsync('UPDATE tasks SET completed_at = ?, due_at = ?, updated_at = ? WHERE id = ?', [done ? t : null, due, t, id]);
}

export async function deleteTask(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM tasks WHERE id = ?', [id]);
}

export async function reorderTasks(db: SQLiteDatabase, orderedIds: string[]): Promise<void> {
  await db.withTransactionAsync(async () => {
    let i = 0;
    for (const id of orderedIds) {
      await db.runAsync('UPDATE tasks SET sort_order = ?, updated_at = ? WHERE id = ?', [
        i,
        now(),
        id,
      ]);
      i += 1;
    }
  });
}

export async function getGoals(db: SQLiteDatabase): Promise<GoalRow[]> {
  return db.getAllAsync<GoalRow>('SELECT * FROM goals ORDER BY target_date ASC, created_at DESC');
}

export async function getGoal(db: SQLiteDatabase, id: string): Promise<GoalRow | null> {
  return db.getFirstAsync<GoalRow>('SELECT * FROM goals WHERE id = ?', [id]);
}

export async function insertGoal(
  db: SQLiteDatabase,
  input: {
    title: string;
    description?: string | null;
    horizon: GoalHorizon;
    target_date?: number | null;
    progress?: number;
  },
): Promise<GoalRow> {
  const id = Crypto.randomUUID();
  const t = now();
  const target_date =
    input.target_date != null
      ? input.target_date
      : computeGoalTargetDate(t, input.horizon);
  await db.runAsync(
    `INSERT INTO goals (id, title, description, horizon, target_date, progress, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.title,
      input.description ?? null,
      input.horizon,
      target_date,
      input.progress ?? 0,
      t,
      t,
    ],
  );
  const row = await db.getFirstAsync<GoalRow>('SELECT * FROM goals WHERE id = ?', [id]);
  if (!row) throw new Error('insertGoal failed');
  return row;
}

export async function updateGoal(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<GoalRow, 'title' | 'description' | 'horizon' | 'target_date' | 'progress'>>,
): Promise<void> {
  const t = now();
  const cur = await db.getFirstAsync<GoalRow>('SELECT * FROM goals WHERE id = ?', [id]);
  if (!cur) return;
  let target_date = cur.target_date;
  if (patch.target_date !== undefined) {
    target_date = patch.target_date;
  } else if (patch.horizon !== undefined) {
    target_date = computeGoalTargetDate(cur.created_at, patch.horizon);
  }
  const next = { ...cur, ...patch, target_date, updated_at: t };
  await db.runAsync(
    `UPDATE goals SET title = ?, description = ?, horizon = ?, target_date = ?, progress = ?, updated_at = ? WHERE id = ?`,
    [
      next.title,
      next.description,
      next.horizon,
      next.target_date,
      next.progress,
      t,
      id,
    ],
  );
}

export async function deleteGoal(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM goals WHERE id = ?', [id]);
}

export async function getHabits(db: SQLiteDatabase): Promise<HabitRow[]> {
  return db.getAllAsync<HabitRow>('SELECT * FROM habits ORDER BY created_at DESC');
}

export async function insertHabit(
  db: SQLiteDatabase,
  input: { title: string; description?: string | null; mode: HabitMode },
): Promise<HabitRow> {
  const id = Crypto.randomUUID();
  const t = now();
  await db.runAsync(
    `INSERT INTO habits (id, title, description, mode, created_at, first_started_at, current_streak_started_at, total_relapses)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
    [id, input.title, input.description ?? null, input.mode, t, t, t],
  );
  const row = await db.getFirstAsync<HabitRow>('SELECT * FROM habits WHERE id = ?', [id]);
  if (!row) throw new Error('insertHabit failed');
  return row;
}

export async function recordHabitRelapse(db: SQLiteDatabase, habitId: string): Promise<void> {
  const t = now();
  const rid = Crypto.randomUUID();
  await db.runAsync(
    'INSERT INTO habit_relapses (id, habit_id, relapsed_at) VALUES (?, ?, ?)',
    [rid, habitId, t],
  );
  await db.runAsync(
    'UPDATE habits SET total_relapses = total_relapses + 1, current_streak_started_at = ? WHERE id = ?',
    [t, habitId],
  );
}

export async function getHabitRelapses(
  db: SQLiteDatabase,
  habitId: string,
): Promise<HabitRelapseRow[]> {
  return db.getAllAsync<HabitRelapseRow>(
    'SELECT * FROM habit_relapses WHERE habit_id = ? ORDER BY relapsed_at DESC',
    [habitId],
  );
}

export async function updateHabit(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<HabitRow, 'title' | 'description'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<HabitRow>('SELECT * FROM habits WHERE id = ?', [id]);
  if (!cur) return;
  const n = { ...cur, ...patch };
  await db.runAsync('UPDATE habits SET title = ?, description = ? WHERE id = ?', [n.title, n.description, id]);
}

export async function deleteHabit(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM habits WHERE id = ?', [id]);
}

export async function toggleHabitLog(
  db: SQLiteDatabase,
  habitId: string,
  day: string,
): Promise<void> {
  const existing = await db.getFirstAsync<HabitLogRow>(
    'SELECT * FROM habit_logs WHERE habit_id = ? AND day = ?',
    [habitId, day],
  );
  if (existing) {
    await db.runAsync('DELETE FROM habit_logs WHERE id = ?', [existing.id]);
  } else {
    const id = Crypto.randomUUID();
    await db.runAsync(
      'INSERT INTO habit_logs (id, habit_id, day, completed) VALUES (?, ?, ?, 1)',
      [id, habitId, day],
    );
  }
}

export async function getHabitLogsForMonth(
  db: SQLiteDatabase,
  habitId: string,
  prefix: string,
): Promise<HabitLogRow[]> {
  return db.getAllAsync<HabitLogRow>(
    'SELECT * FROM habit_logs WHERE habit_id = ? AND day LIKE ? ORDER BY day ASC',
    [habitId, `${prefix}%`],
  );
}

/** All check-ins for streak math (not limited to current month). */
export async function getHabitLogs(db: SQLiteDatabase, habitId: string): Promise<HabitLogRow[]> {
  return db.getAllAsync<HabitLogRow>(
    'SELECT * FROM habit_logs WHERE habit_id = ? ORDER BY day DESC',
    [habitId],
  );
}

export async function getTrackers(db: SQLiteDatabase): Promise<TrackerRow[]> {
  return db.getAllAsync<TrackerRow>('SELECT * FROM trackers ORDER BY created_at DESC');
}

export async function insertTracker(
  db: SQLiteDatabase,
  input: {
    title: string;
    description?: string | null;
    kind: TrackerKind;
    target_value?: number | null;
  },
): Promise<TrackerRow> {
  const id = Crypto.randomUUID();
  const t = now();
  await db.runAsync(
    'INSERT INTO trackers (id, title, description, kind, target_value, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, input.title, input.description ?? null, input.kind, input.target_value ?? null, t],
  );
  const row = await db.getFirstAsync<TrackerRow>('SELECT * FROM trackers WHERE id = ?', [id]);
  if (!row) throw new Error('insertTracker failed');
  return row;
}

export async function deleteTracker(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM trackers WHERE id = ?', [id]);
}

export async function upsertTrackerLog(
  db: SQLiteDatabase,
  trackerId: string,
  day: string,
  value: number,
): Promise<void> {
  const existing = await db.getFirstAsync<TrackerLogRow>(
    'SELECT * FROM tracker_logs WHERE tracker_id = ? AND day = ?',
    [trackerId, day],
  );
  if (existing) {
    await db.runAsync('UPDATE tracker_logs SET value = ? WHERE id = ?', [value, existing.id]);
  } else {
    const id = Crypto.randomUUID();
    await db.runAsync(
      'INSERT INTO tracker_logs (id, tracker_id, day, value) VALUES (?, ?, ?, ?)',
      [id, trackerId, day, value],
    );
  }
}

export async function getTrackerLog(
  db: SQLiteDatabase,
  trackerId: string,
  day: string,
): Promise<TrackerLogRow | null> {
  return db.getFirstAsync<TrackerLogRow>(
    'SELECT * FROM tracker_logs WHERE tracker_id = ? AND day = ?',
    [trackerId, day],
  );
}

export async function getExpenses(db: SQLiteDatabase): Promise<ExpenseRow[]> {
  return db.getAllAsync<ExpenseRow>(
    'SELECT * FROM expenses ORDER BY COALESCE(spent_at, date) DESC, created_at DESC',
  );
}

export async function getExpensesInRange(
  db: SQLiteDatabase,
  fromMs: number,
  toMs: number,
): Promise<ExpenseRow[]> {
  return db.getAllAsync<ExpenseRow>(
    `SELECT * FROM expenses
     WHERE COALESCE(spent_at, date) >= ? AND COALESCE(spent_at, date) <= ?
     ORDER BY COALESCE(spent_at, date) DESC, created_at DESC`,
    [fromMs, toMs],
  );
}

export async function getExpenseTotalInRange(
  db: SQLiteDatabase,
  fromMs: number,
  toMs: number,
): Promise<number> {
  const r = await db.getFirstAsync<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses
     WHERE COALESCE(spent_at, date) >= ? AND COALESCE(spent_at, date) <= ?`,
    [fromMs, toMs],
  );
  return r?.total ?? 0;
}

export type ExpenseCategoryTotal = { category: string | null; total: number };

export async function getExpenseTotalsByCategoryInRange(
  db: SQLiteDatabase,
  fromMs: number,
  toMs: number,
): Promise<ExpenseCategoryTotal[]> {
  return db.getAllAsync<ExpenseCategoryTotal>(
    `SELECT category, COALESCE(SUM(amount), 0) AS total FROM expenses
     WHERE COALESCE(spent_at, date) >= ? AND COALESCE(spent_at, date) <= ?
     GROUP BY category
     ORDER BY total DESC`,
    [fromMs, toMs],
  );
}

export async function getExpenseCategoryTargets(
  db: SQLiteDatabase,
): Promise<ExpenseCategoryTargetRow[]> {
  return db.getAllAsync<ExpenseCategoryTargetRow>(
    'SELECT * FROM expense_category_targets ORDER BY category ASC',
  );
}

export async function upsertExpenseCategoryTarget(
  db: SQLiteDatabase,
  category: string,
  maxAmountAed: number,
): Promise<void> {
  const t = now();
  if (maxAmountAed <= 0) {
    await db.runAsync('DELETE FROM expense_category_targets WHERE category = ?', [category]);
    return;
  }
  await db.runAsync(
    `INSERT INTO expense_category_targets (category, max_amount_aed, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(category) DO UPDATE SET max_amount_aed = excluded.max_amount_aed, updated_at = excluded.updated_at`,
    [category, maxAmountAed, t],
  );
}

export async function insertExpense(
  db: SQLiteDatabase,
  input: {
    title: string;
    amount: number;
    category?: string | null;
    currency?: string | null;
    is_planned: boolean;
    date: number;
    /** When the purchase happened; defaults to `date` */
    spent_at?: number;
    notes?: string | null;
    /** Left out: worked out from the category, title, amount and time. */
    subcategory?: string | null;
  },
): Promise<ExpenseRow> {
  const id = Crypto.randomUUID();
  const t = now();
  const currency = input.currency ?? 'AED';
  const spentAt = input.spent_at ?? input.date;
  const subcategory =
    input.subcategory !== undefined
      ? validSubcategory(input.category, input.subcategory)
      : guessSubcategory({ category: input.category, title: input.title, amount: input.amount, at: spentAt });
  await db.runAsync(
    `INSERT INTO expenses (id, title, amount, category, currency, is_planned, date, notes, created_at, spent_at, subcategory)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.title,
      input.amount,
      input.category ?? null,
      currency,
      input.is_planned ? 1 : 0,
      input.date,
      input.notes ?? null,
      t,
      spentAt,
      subcategory,
    ],
  );
  const row = await db.getFirstAsync<ExpenseRow>('SELECT * FROM expenses WHERE id = ?', [id]);
  if (!row) throw new Error('insertExpense failed');
  return row;
}

export async function getExpense(db: SQLiteDatabase, id: string): Promise<ExpenseRow | null> {
  return db.getFirstAsync<ExpenseRow>('SELECT * FROM expenses WHERE id = ?', [id]);
}

/** Changes an expense in place; returns the row as it was, for undo. */
export async function updateExpense(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<ExpenseRow, 'title' | 'amount' | 'category' | 'date' | 'spent_at' | 'notes' | 'subcategory'>>,
): Promise<ExpenseRow | null> {
  const cur = await getExpense(db, id);
  if (!cur) return null;
  const next = { ...cur, ...patch };
  const guess = (e: ExpenseRow) => guessSubcategory({ category: e.category, title: e.title, amount: e.amount, at: e.spent_at ?? e.date });
  // Still the rules' pick (not changed by hand): follow edits to the category, time or amount.
  if (patch.subcategory === undefined && (cur.subcategory ?? null) === guess(cur)) next.subcategory = guess(next);
  next.subcategory = validSubcategory(next.category, next.subcategory) ?? (patch.subcategory === undefined ? guess(next) : null);
  await db.runAsync('UPDATE expenses SET title = ?, amount = ?, category = ?, date = ?, spent_at = ?, notes = ?, subcategory = ? WHERE id = ?', [
    next.title,
    next.amount,
    next.category,
    next.date,
    next.spent_at,
    next.notes,
    next.subcategory ?? null,
    id,
  ]);
  return cur;
}

export async function deleteExpense(db: SQLiteDatabase, id: string): Promise<void> {
  // From a bank SMS: the message is still on the phone, so remember not to log it again.
  const row = await db.getFirstAsync<{ source: string | null }>('SELECT source FROM expenses WHERE id = ?', [id]);
  if (row?.source) await rememberDeletedPayment(row.source);
  await db.runAsync('DELETE FROM expenses WHERE id = ?', [id]);
}

export async function getSubscriptions(db: SQLiteDatabase): Promise<SubscriptionRow[]> {
  return db.getAllAsync<SubscriptionRow>(
    'SELECT * FROM subscriptions ORDER BY renews_on ASC, sort_order ASC, created_at ASC',
  );
}

export async function insertSubscription(
  db: SQLiteDatabase,
  input: {
    title: string;
    amount: number;
    currency?: string;
    renews_on: string;
    notes?: string | null;
    suppress_reminder?: boolean;
  },
): Promise<SubscriptionRow> {
  const id = Crypto.randomUUID();
  const t = now();
  const sort = await db.getFirstAsync<{ m: number }>(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 as m FROM subscriptions',
  );
  const sort_order = sort?.m ?? 0;
  const currency = input.currency ?? 'AED';
  const suppress = input.suppress_reminder ? 1 : 0;
  await db.runAsync(
    `INSERT INTO subscriptions (id, title, amount, currency, renews_on, notes, suppress_reminder, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.title,
      input.amount,
      currency,
      input.renews_on,
      input.notes ?? null,
      suppress,
      sort_order,
      t,
      t,
    ],
  );
  const row = await db.getFirstAsync<SubscriptionRow>('SELECT * FROM subscriptions WHERE id = ?', [id]);
  if (!row) throw new Error('insertSubscription failed');
  return row;
}

export async function updateSubscription(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<
    Pick<
      SubscriptionRow,
      'title' | 'amount' | 'currency' | 'renews_on' | 'notes' | 'suppress_reminder' | 'sort_order'
    >
  >,
): Promise<void> {
  const t = now();
  const cur = await db.getFirstAsync<SubscriptionRow>('SELECT * FROM subscriptions WHERE id = ?', [id]);
  if (!cur) return;
  const next: SubscriptionRow = {
    ...cur,
    ...patch,
    updated_at: t,
  };
  await db.runAsync(
    `UPDATE subscriptions SET title = ?, amount = ?, currency = ?, renews_on = ?, notes = ?, suppress_reminder = ?, sort_order = ?, updated_at = ?
     WHERE id = ?`,
    [
      next.title,
      next.amount,
      next.currency,
      next.renews_on,
      next.notes,
      next.suppress_reminder,
      next.sort_order,
      next.updated_at,
      id,
    ],
  );
}

export async function deleteSubscription(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM subscriptions WHERE id = ?', [id]);
}

export async function getCache(db: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ payload: string }>(
    'SELECT payload FROM inspiration_cache WHERE cache_key = ?',
    [key],
  );
  return row?.payload ?? null;
}

export async function setCache(db: SQLiteDatabase, key: string, payload: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO inspiration_cache (cache_key, payload, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    [key, payload, now()],
  );
}

/* ——— Notes / folders ——— */

/** All note nodes (for building an explorer-style tree in memory). */
export async function getAllNoteNodes(db: SQLiteDatabase): Promise<NoteNodeRow[]> {
  return db.getAllAsync<NoteNodeRow>(
    'SELECT * FROM note_nodes ORDER BY sort_order ASC, created_at ASC',
  );
}

export async function getNoteChildren(
  db: SQLiteDatabase,
  parentId: string | null,
): Promise<NoteNodeRow[]> {
  if (parentId === null) {
    return db.getAllAsync<NoteNodeRow>(
      'SELECT * FROM note_nodes WHERE parent_id IS NULL ORDER BY sort_order ASC, created_at ASC',
    );
  }
  return db.getAllAsync<NoteNodeRow>(
    'SELECT * FROM note_nodes WHERE parent_id = ? ORDER BY sort_order ASC, created_at ASC',
    [parentId],
  );
}

export async function getNoteNode(db: SQLiteDatabase, id: string): Promise<NoteNodeRow | null> {
  return db.getFirstAsync<NoteNodeRow>('SELECT * FROM note_nodes WHERE id = ?', [id]);
}

export async function insertNoteNode(
  db: SQLiteDatabase,
  input: {
    parent_id: string | null;
    type: NoteNodeType;
    title: string;
  },
): Promise<NoteNodeRow> {
  const id = Crypto.randomUUID();
  const t = now();
  const sort = await db.getFirstAsync<{ m: number }>(
    input.parent_id === null
      ? 'SELECT COALESCE(MAX(sort_order), -1) + 1 as m FROM note_nodes WHERE parent_id IS NULL'
      : 'SELECT COALESCE(MAX(sort_order), -1) + 1 as m FROM note_nodes WHERE parent_id = ?',
    input.parent_id === null ? [] : [input.parent_id],
  );
  const sort_order = sort?.m ?? 0;
  await db.runAsync(
    `INSERT INTO note_nodes (id, parent_id, type, title, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, input.parent_id, input.type, input.title, sort_order, t, t],
  );
  const row = await db.getFirstAsync<NoteNodeRow>('SELECT * FROM note_nodes WHERE id = ?', [id]);
  if (!row) throw new Error('insertNoteNode failed');
  return row;
}

export async function updateNoteNode(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<NoteNodeRow, 'title' | 'sort_order' | 'body_markdown'>>,
): Promise<void> {
  const t = now();
  const cur = await db.getFirstAsync<NoteNodeRow>('SELECT * FROM note_nodes WHERE id = ?', [id]);
  if (!cur) return;
  const next = { ...cur, ...patch, updated_at: t };
  await db.runAsync(
    'UPDATE note_nodes SET title = ?, sort_order = ?, body_markdown = ?, updated_at = ? WHERE id = ?',
    [next.title, next.sort_order, next.body_markdown ?? null, t, id],
  );
}

export async function deleteNoteNode(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM note_nodes WHERE id = ?', [id]);
}

/** One-time merge from legacy note_blocks into body_markdown when body is still empty. */
export async function migrateBlocksToBodyIfNeeded(db: SQLiteDatabase, pageId: string): Promise<void> {
  const node = await getNoteNode(db, pageId);
  if (!node || node.type !== 'page') return;
  if (node.body_markdown != null && node.body_markdown.trim() !== '') return;
  const blocks = await getBlocksForPage(db, pageId);
  if (blocks.length === 0) return;
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.block_type === 'text' && (b.content ?? '').trim()) {
      parts.push(b.content!.trim());
    }
    if (b.block_type === 'link' && (b.content ?? '').trim()) {
      const u = b.content!.trim();
      const href = u.startsWith('http') ? u : `https://${u}`;
      parts.push(`[${href}](${href})`);
    }
  }
  if (parts.length === 0) return;
  await updateNoteNode(db, pageId, { body_markdown: parts.join('\n\n') });
}

/* ——— Page blocks ——— */

export async function getBlocksForPage(db: SQLiteDatabase, pageId: string): Promise<NoteBlockRow[]> {
  return db.getAllAsync<NoteBlockRow>(
    'SELECT * FROM note_blocks WHERE page_id = ? ORDER BY sort_order ASC, id ASC',
    [pageId],
  );
}

export async function insertNoteBlock(
  db: SQLiteDatabase,
  input: { page_id: string; block_type: NoteBlockType; content?: string | null },
): Promise<NoteBlockRow> {
  const id = Crypto.randomUUID();
  const sort = await db.getFirstAsync<{ m: number }>(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 as m FROM note_blocks WHERE page_id = ?',
    [input.page_id],
  );
  const sort_order = sort?.m ?? 0;
  await db.runAsync(
    `INSERT INTO note_blocks (id, page_id, block_type, content, sort_order)
     VALUES (?, ?, ?, ?, ?)`,
    [id, input.page_id, input.block_type, input.content ?? null, sort_order],
  );
  const row = await db.getFirstAsync<NoteBlockRow>('SELECT * FROM note_blocks WHERE id = ?', [id]);
  if (!row) throw new Error('insertNoteBlock failed');
  return row;
}

export async function updateNoteBlock(
  db: SQLiteDatabase,
  id: string,
  patch: Partial<Pick<NoteBlockRow, 'content' | 'block_type' | 'sort_order'>>,
): Promise<void> {
  const cur = await db.getFirstAsync<NoteBlockRow>('SELECT * FROM note_blocks WHERE id = ?', [id]);
  if (!cur) return;
  const next = { ...cur, ...patch };
  await db.runAsync(
    'UPDATE note_blocks SET block_type = ?, content = ?, sort_order = ? WHERE id = ?',
    [next.block_type, next.content, next.sort_order, id],
  );
}

export async function deleteNoteBlock(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM note_blocks WHERE id = ?', [id]);
}

export async function reorderNoteBlocks(
  db: SQLiteDatabase,
  pageId: string,
  orderedIds: string[],
): Promise<void> {
  await db.withTransactionAsync(async () => {
    let i = 0;
    for (const id of orderedIds) {
      await db.runAsync('UPDATE note_blocks SET sort_order = ? WHERE id = ? AND page_id = ?', [
        i,
        id,
        pageId,
      ]);
      i += 1;
    }
  });
}

/* ——— Fitness / weight ——— */

const FITNESS_PROFILE_ID = 'default';

export async function getFitnessProfile(db: SQLiteDatabase): Promise<FitnessProfileRow> {
  const row = await db.getFirstAsync<FitnessProfileRow>(
    'SELECT * FROM fitness_profile WHERE id = ?',
    [FITNESS_PROFILE_ID],
  );
  if (row) return row;
  const t = now();
  await db.runAsync(
    'INSERT INTO fitness_profile (id, goal_weight, updated_at) VALUES (?, NULL, ?)',
    [FITNESS_PROFILE_ID, t],
  );
  const created = await db.getFirstAsync<FitnessProfileRow>(
    'SELECT * FROM fitness_profile WHERE id = ?',
    [FITNESS_PROFILE_ID],
  );
  if (!created) throw new Error('getFitnessProfile failed');
  return created;
}

export async function updateFitnessGoal(db: SQLiteDatabase, goalWeight: number | null): Promise<void> {
  const t = now();
  await db.runAsync(
    `INSERT INTO fitness_profile (id, goal_weight, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET goal_weight = excluded.goal_weight, updated_at = excluded.updated_at`,
    [FITNESS_PROFILE_ID, goalWeight, t],
  );
}

export async function getWeightEntries(db: SQLiteDatabase, limit = 30): Promise<WeightEntryRow[]> {
  return db.getAllAsync<WeightEntryRow>(
    'SELECT * FROM weight_entries ORDER BY day DESC LIMIT ?',
    [limit],
  );
}

/** Most recent logged weight by calendar day. */
export async function getLatestWeight(db: SQLiteDatabase): Promise<WeightEntryRow | null> {
  return db.getFirstAsync<WeightEntryRow>(
    'SELECT * FROM weight_entries ORDER BY day DESC LIMIT 1',
  );
}

export async function getWeightForDay(
  db: SQLiteDatabase,
  day: string,
): Promise<WeightEntryRow | null> {
  return db.getFirstAsync<WeightEntryRow>('SELECT * FROM weight_entries WHERE day = ?', [day]);
}

export async function upsertWeightEntry(
  db: SQLiteDatabase,
  input: { day: string; weight: number; notes?: string | null },
): Promise<WeightEntryRow> {
  const existing = await getWeightForDay(db, input.day);
  const t = now();
  if (existing) {
    await db.runAsync(
      'UPDATE weight_entries SET weight = ?, notes = ?, created_at = ? WHERE id = ?',
      [input.weight, input.notes ?? null, t, existing.id],
    );
    const row = await db.getFirstAsync<WeightEntryRow>('SELECT * FROM weight_entries WHERE id = ?', [
      existing.id,
    ]);
    if (!row) throw new Error('upsertWeightEntry failed');
    return row;
  }
  const id = Crypto.randomUUID();
  await db.runAsync(
    `INSERT INTO weight_entries (id, weight, day, notes, created_at) VALUES (?, ?, ?, ?, ?)`,
    [id, input.weight, input.day, input.notes ?? null, t],
  );
  const row = await db.getFirstAsync<WeightEntryRow>('SELECT * FROM weight_entries WHERE id = ?', [
    id,
  ]);
  if (!row) throw new Error('upsertWeightEntry failed');
  return row;
}
