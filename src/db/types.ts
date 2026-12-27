/** Shared domain types — mirror SQLite string enums for clarity at the TS layer. */

export type TaskPriority = 'low' | 'med' | 'high';

/** How a task repeats; see utils/taskRepeat for the encoded forms like 'weekly:1,4' or 'monthly:3'. */
export type TaskRecurrence = 'none' | 'daily' | 'weekdays' | 'weekend' | 'weekly' | 'monthly' | 'yearly' | `${'weekly' | 'monthly' | 'yearly'}:${string}`;

/** Stored on task; null = no due date. */
export type TaskExpiryPreset =
  | 'today'
  | 'tomorrow'
  | 'before_weekend'
  | 'weekend'
  | 'custom';
export type TaskExpiryKind = TaskExpiryPreset | null;

/** Complete-by horizon from goal start date. */
export type GoalHorizon = 'one_month' | 'three_month' | 'six_month' | 'one_year';

export type HabitMode = 'break_bad' | 'streak';

export type TrackerKind = 'boolean' | 'progress' | 'count';

/** Five daily fard prayers — status per calendar day. */
export type FardPrayerKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type FardPrayerStatus = 'on_time' | 'late' | 'missed';

export type FardPrayerLogRow = {
  day: string;
  prayer: string;
  status: string;
  updated_at: number;
};

/** `month` = YYYY-MM. */
export type TahajjudMonthRow = {
  month: string;
  target_count: number;
  created_at: number;
  updated_at: number;
};

export type TahajjudSlotRow = {
  id: string;
  month: string;
  slot_index: number;
  completed_at: number | null;
};

export type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  recurrence: TaskRecurrence;
  sort_order: number;
  image_uri: string | null;
  sketch_json: string | null;
  /** Preset or custom; null if no deadline. */
  expiry_kind: TaskExpiryKind;
  /** End of relevant calendar day (ms). */
  due_at: number | null;
  /** When last ticked off (ms); for recurring tasks only today's tick counts. */
  completed_at: number | null;
  priority: TaskPriority;
  /** Notification time "HH:mm" on the due day (or the next such time when there's no due day). */
  remind_time?: string | null;
  created_at: number;
  updated_at: number;
};

export type GoalRow = {
  id: string;
  title: string;
  description: string | null;
  horizon: GoalHorizon;
  target_date: number | null;
  progress: number;
  created_at: number;
  updated_at: number;
};

export type HabitRow = {
  id: string;
  title: string;
  description: string | null;
  mode: HabitMode;
  created_at: number;
  /** First time you committed to this track (never reset). */
  first_started_at: number | null;
  /** Start of current clean streak; reset on relapse. */
  current_streak_started_at: number | null;
  /** Count of relapses (also derivable from habit_relapses). */
  total_relapses: number;
};

export type HabitRelapseRow = {
  id: string;
  habit_id: string;
  relapsed_at: number;
};

export type HabitLogRow = {
  id: string;
  habit_id: string;
  day: string;
  completed: number;
};

export type TrackerRow = {
  id: string;
  title: string;
  description: string | null;
  kind: TrackerKind;
  target_value: number | null;
  created_at: number;
};

export type TrackerLogRow = {
  id: string;
  tracker_id: string;
  day: string;
  value: number;
};

export type ExpenseRow = {
  id: string;
  title: string;
  amount: number;
  category: string | null;
  /** ISO currency code, default AED */
  currency?: string | null;
  is_planned: number;
  /** Legacy / day bucket; prefer spent_at for display */
  date: number;
  /** When the purchase happened (ms), includes time */
  spent_at: number | null;
  notes: string | null;
  created_at: number;
  /** Inside the category, e.g. food → lunch (see data/expenseSubcategories). Set by rules, changeable by hand. */
  subcategory?: string | null;
};

/** Monthly max spend per category (AED). */
export type ExpenseCategoryTargetRow = {
  category: string;
  max_amount_aed: number;
  updated_at: number;
};

/** Recurring subscriptions (separate from Money expenses). */
export type SubscriptionRow = {
  id: string;
  title: string;
  amount: number;
  currency: string;
  /** Next renewal / expiry calendar day, local date as YYYY-MM-DD */
  renews_on: string;
  notes: string | null;
  /** 1 = user keeps long-term — skip urgency styling */
  suppress_reminder: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

export type NoteNodeType = 'folder' | 'page';

export type NoteBlockType = 'text' | 'link' | 'checklist';

export type NoteNodeRow = {
  id: string;
  parent_id: string | null;
  type: NoteNodeType;
  title: string;
  sort_order: number;
  /** Full-page markdown body for pages (blank canvas + rich-ish text). */
  body_markdown: string | null;
  created_at: number;
  updated_at: number;
};

export type NoteBlockRow = {
  id: string;
  page_id: string;
  block_type: NoteBlockType;
  content: string | null;
  sort_order: number;
};

export type FitnessProfileRow = {
  id: string;
  goal_weight: number | null;
  updated_at: number;
};

export type WeightEntryRow = {
  id: string;
  weight: number;
  day: string;
  notes: string | null;
  created_at: number;
};

/** Repeating daily spiritual habits (Qur’an read, dhikr rounds, etc.) — no end date; progress resets each calendar day. */
export type SpiritualRoutineMode = 'once' | 'count';

export type SpiritualRoutineRow = {
  id: string;
  title: string;
  mode: SpiritualRoutineMode;
  /** For `once` always 1; for `count` the number to hit in a day (e.g. 5). */
  target_per_day: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

export type SpiritualDailyProgressRow = {
  routine_id: string;
  day: string;
  count_done: number;
  updated_at: number;
};
