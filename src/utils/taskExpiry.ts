import { addDays, endOfDay, format } from 'date-fns';

import type { TaskExpiryKind, TaskExpiryPreset, TaskRow } from '../db/types';

/** Preset labels shown in task list and editor. */
export const EXPIRY_KIND_LABEL: Record<TaskExpiryPreset, string> = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  before_weekend: 'Before weekend',
  weekend: 'Weekend',
  custom: 'Custom date',
};

export function computeDueAt(
  kind: TaskExpiryKind,
  customDayMs: number | null | undefined,
  now = new Date(),
): number | null {
  if (kind == null) return null;
  if (kind === 'custom') {
    if (customDayMs == null) return null;
    return endOfDay(new Date(customDayMs)).getTime();
  }
  switch (kind) {
    case 'today':
      return endOfDay(now).getTime();
    case 'tomorrow':
      return endOfDay(addDays(now, 1)).getTime();
    case 'before_weekend':
      return endOfDay(fridayBeforeWeekend(now)).getTime();
    case 'weekend':
      return endOfDay(sundayOfThisWeekend(now)).getTime();
    default:
      return null;
  }
}

/** Next Friday (calendar) — Mon–Thu this week; Fri today; Sat/Sun → next Friday. */
function fridayBeforeWeekend(d: Date): Date {
  const dow = d.getDay();
  if (dow === 0) return startOfDay(addDays(d, 5));
  if (dow === 6) return startOfDay(addDays(d, 6));
  if (dow === 5) return startOfDay(d);
  return startOfDay(addDays(d, 5 - dow));
}

function startOfDay(x: Date): Date {
  const d = new Date(x);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Sunday of the current weekend window (this Sun or upcoming Sun). */
function sundayOfThisWeekend(d: Date): Date {
  const dow = d.getDay();
  const daysToSun = dow === 0 ? 0 : 7 - dow;
  return startOfDay(addDays(d, daysToSun));
}

/** One line for task cards: “Due · Before weekend” or “Due · Jan 15, 2026”. */
export function formatTaskDueLine(row: {
  expiry_kind: TaskExpiryKind;
  due_at: number | null;
}): string | null {
  if (row.expiry_kind == null && row.due_at == null) return null;
  if (row.expiry_kind != null && row.expiry_kind !== 'custom') {
    return `Due · ${EXPIRY_KIND_LABEL[row.expiry_kind]}`;
  }
  if (row.due_at != null) {
    return `Due · ${format(new Date(row.due_at), 'MMM d, yyyy')}`;
  }
  return null;
}

export function isTaskOverdue(dueAt: number | null | undefined): boolean {
  if (dueAt == null) return false;
  return Date.now() > dueAt;
}

const PRIORITY_RANK: Record<string, number> = { high: 0, med: 1, low: 2 };
const DAY_MS = 86_400_000;

/**
 * Home “Top 3” ordering:
 * 1. Open tasks before ones already ticked today.
 * 2. Urgent first: overdue or due within the next 24 hours.
 * 3. Higher priority first.
 * 4. Nearer deadline first; tasks without a date last.
 * Ties keep list order (`sort_order`, then `created_at`).
 */
export function sortTasksForHomeTopFocus(tasks: TaskRow[], now = Date.now()): TaskRow[] {
  const key = (t: TaskRow) => [
    isTaskDoneToday(t) ? 1 : 0,
    t.due_at != null && t.due_at - now < DAY_MS ? 0 : 1,
    PRIORITY_RANK[t.priority] ?? 1,
    t.due_at ?? Number.MAX_SAFE_INTEGER,
    t.sort_order,
    t.created_at,
  ];
  return [...tasks].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i]! - kb[i]!;
    return 0;
  });
}

export function pickTopHomeTasks(tasks: TaskRow[], n = 3): TaskRow[] {
  return sortTasksForHomeTopFocus(tasks).slice(0, n);
}

/** Ticked off today. A one-off ticked on an earlier day counts as done for good. */
export function isTaskDoneToday(row: Pick<TaskRow, 'completed_at'>): boolean {
  return row.completed_at != null && row.completed_at >= startOfDay(new Date()).getTime();
}

/** Still to do: a one-off never ticked, or a repeating task not ticked today. */
export function isTaskOpen(row: Pick<TaskRow, 'completed_at' | 'recurrence'>): boolean {
  return row.recurrence === 'none' || !row.recurrence ? row.completed_at == null : !isTaskDoneToday(row);
}

/** Still belongs on today's lists: not a one-off finished before today. */
export function isTaskOpenOrDoneToday(row: Pick<TaskRow, 'completed_at' | 'recurrence'>): boolean {
  if (row.completed_at == null || isTaskDoneToday(row)) return true;
  return row.recurrence !== 'none';
}
