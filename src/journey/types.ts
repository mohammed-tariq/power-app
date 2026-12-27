/** Journey mode: 8 areas, each climbing 15 camps. Every 8 camps climbed is one Journey Level. */

/** `work` is shown as Career; `learning` and `people` are no longer in Journey. */
export type AreaKey = 'deen' | 'habits' | 'body' | 'money' | 'learning' | 'work' | 'business' | 'people' | 'selfcare';

/** Deen and Habits count each night; the rest count by the week. */
export type Cadence = 'night' | 'week';

export type ItemKind = 'line' | 'rhythm' | 'milestone';

/** Machine-readable needs behind a line, so auto-ticks know what to check. */
export type ItemNeed = {
  /** Deen: prayers the salah log must show for the night to count. */
  prayers?: string[];
  /** Deen: those prayers must be on time (camp 6 up). */
  onTime?: boolean;
  /** Deen: dhikr (by label) and how many today, read from the Deen tab counter. */
  dhikr?: { label: string; count: number };
  /** Habits: most cigarettes allowed tonight. */
  maxCigs?: number;
  /** Weekly areas: taps for a full week, and for a hard week. */
  count?: number;
  hardCount?: number;
  /** Weekly areas: a line with several counted things (two different calls a week) counts each on its own. */
  targets?: WeekTarget[];
};

/** One counted thing in a weekly line, with its own + on the Journey home. */
export type WeekTarget = {
  key: string;
  label: string;
  count: number;
  /** Needed in a hard week; 0 = can be skipped that week. */
  hard: number;
};

/** A milestone that can't be done yet: a date to wait for, or someone else (the doctor) to say yes. */
export type ItemWait = { why: string; until?: string };

export type JourneyAreaRow = {
  area: AreaKey;
  name: string;
  cadence: Cadence;
  camp: number;
  /** yyyy-MM-dd: the day the current camp began. Only nights and weeks from here count toward it. */
  camp_started: string;
  today_text: string | null;
  goal15: string | null;
  config_json: string | null;
  sort_order: number;
  updated_at: number;
};

export type JourneyItemRow = {
  id: string;
  area: AreaKey;
  level: number;
  kind: ItemKind;
  text: string;
  hard: string | null;
  part: string | null;
  replaces: string | null;
  need_json: string | null;
  wait_json: string | null;
  done_at: number | null;
  /** Left behind when moving up a level (kept for history; can be brought back). */
  skipped_at: number | null;
  sort_order: number;
  updated_at: number;
};

/** full = the whole line; hard = the hard-day version; miss = not counted. */
export type NightStatus = 'full' | 'hard' | 'miss';

export type JourneyNightRow = {
  area: AreaKey;
  day: string;
  status: NightStatus;
  answers_json: string | null;
  updated_at: number;
};

/** Set in the Sunday review. Until then a week counts by its taps. */
export type WeekStatus = 'kept' | 'hard' | 'missed';

export type JourneyWeekRow = {
  area: AreaKey;
  /** Monday of the week, yyyy-MM-dd. */
  week: string;
  taps: number;
  status: WeekStatus | null;
  /** Taps per target key, for lines with several targets (JSON). */
  target_taps: string | null;
  /** Taps per day of the week, yyyy-MM-dd → count (JSON), for the day strip. */
  day_taps: string | null;
  updated_at: number;
};

export type JourneyLevelUpRow = {
  id: string;
  area: AreaKey;
  from_camp: number;
  to_camp: number;
  at: number;
  seen: number;
};

/** Seasons swap a line for a set period, e.g. Ramadan for Deen. */
export type Season = { name: string; from: string; to: string; line: string; hard: string; need?: ItemNeed };

export type AreaConfig = { seasons?: Season[] };
