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

/**
 * Home “Top 3” ordering: today → tomorrow → before weekend → weekend → custom → no deadline.
 * Within the same tier, uses list order (`sort_order`, then `created_at`).
 */
function homeFocusRank(task: TaskRow): number {
  const k = task.expiry_kind;
  if (k === 'today') return 0;
  if (k === 'tomorrow') return 1;
  if (k === 'before_weekend') return 2;
  if (k === 'weekend') return 3;
  if (k === 'custom') return 4;
  return 5;
}

export function sortTasksForHomeTopFocus(tasks: TaskRow[]): TaskRow[] {
  return [...tasks].sort((a, b) => {
    const ra = homeFocusRank(a);
    const rb = homeFocusRank(b);
    if (ra !== rb) return ra - rb;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.created_at - b.created_at;
  });
}

export function pickTopHomeTasks(tasks: TaskRow[], n = 3): TaskRow[] {
  return sortTasksForHomeTopFocus(tasks).slice(0, n);
}
