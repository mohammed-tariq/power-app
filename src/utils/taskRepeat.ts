import { addDays, format, getDaysInMonth, isToday, isTomorrow, startOfDay } from 'date-fns';

/**
 * How a task repeats, stored in `tasks.recurrence` as a short string:
 * 'none' · 'daily' · 'weekdays' (Mon–Fri) · 'weekend' (Sat–Sun) · 'weekly:1,4' (0 = Sunday) ·
 * 'monthly:31' (day of month, clamped in short months) · 'yearly:12-3' (month-day).
 * Bare 'weekly' / 'monthly' / 'yearly' from older rows take their day from the task's anchor date.
 */
export type Repeat =
  | { kind: 'none' }
  | { kind: 'daily' }
  | { kind: 'weekdays' }
  | { kind: 'weekend' }
  | { kind: 'weekly'; days: number[] }
  | { kind: 'monthly'; day: number }
  | { kind: 'yearly'; month: number; day: number };

export type RepeatKind = Repeat['kind'];

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Scan limit when looking for the next/previous occurrence (a yearly 29 Feb can be four years out). */
const MAX_SCAN = 4 * 366;

const clampDay = (n: number) => Math.min(31, Math.max(1, Math.round(n) || 1));

export function parseRepeat(value: string | null | undefined, anchor: Date): Repeat {
  const [kind, arg] = (value ?? 'none').split(':');
  switch (kind) {
    case 'daily':
    case 'weekdays':
    case 'weekend':
      return { kind };
    case 'weekly': {
      const days = (arg ?? '')
        .split(',')
        .filter(Boolean)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
      return { kind: 'weekly', days: days.length ? [...new Set(days)].sort() : [anchor.getDay()] };
    }
    case 'monthly':
      return { kind: 'monthly', day: arg ? clampDay(Number(arg)) : anchor.getDate() };
    case 'yearly': {
      const [m, d] = (arg ?? '').split('-').map(Number);
      return m && d
        ? { kind: 'yearly', month: m - 1, day: clampDay(d) }
        : { kind: 'yearly', month: anchor.getMonth(), day: anchor.getDate() };
    }
    default:
      return { kind: 'none' };
  }
}

export function formatRepeat(r: Repeat): string {
  switch (r.kind) {
    case 'weekly':
      return `weekly:${r.days.join(',')}`;
    case 'monthly':
      return `monthly:${r.day}`;
    case 'yearly':
      return `yearly:${r.month + 1}-${r.day}`;
    default:
      return r.kind;
  }
}

/** A sensible rule of the given kind, taking its day(s) from `anchor` (the task's first day). */
export function repeatOfKind(kind: RepeatKind, anchor: Date): Repeat {
  if (kind === 'weekly') return { kind, days: [anchor.getDay()] };
  if (kind === 'monthly') return { kind, day: anchor.getDate() };
  if (kind === 'yearly') return { kind, month: anchor.getMonth(), day: anchor.getDate() };
  return { kind };
}

export function occursOn(r: Repeat, d: Date): boolean {
  const dow = d.getDay();
  switch (r.kind) {
    case 'daily':
      return true;
    case 'weekdays':
      return dow >= 1 && dow <= 5;
    case 'weekend':
      return dow === 0 || dow === 6;
    case 'weekly':
      return r.days.includes(dow);
    case 'monthly':
      return d.getDate() === Math.min(r.day, getDaysInMonth(d));
    case 'yearly':
      return d.getMonth() === r.month && d.getDate() === Math.min(r.day, getDaysInMonth(d));
    default:
      return false;
  }
}

function scan(r: Repeat, from: Date, step: 1 | -1): Date | null {
  if (r.kind === 'none') return null;
  let d = startOfDay(from);
  for (let i = 0; i < MAX_SCAN; i++, d = addDays(d, step)) if (occursOn(r, d)) return d;
  return null;
}

/** The first occurrence on or after `from`'s day. */
export const occurrenceFrom = (r: Repeat, from: Date) => scan(r, from, 1);
/** The first occurrence strictly after `day`. */
export const occurrenceAfter = (r: Repeat, day: Date) => scan(r, addDays(day, 1), 1);
/** The last occurrence strictly before `day`. */
export const occurrenceBefore = (r: Repeat, day: Date) => scan(r, addDays(day, -1), -1);

const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
};

/** "Daily", "Every Mon, Thu", "Monthly on the 3rd", "Yearly on 3 Dec"; null when it doesn't repeat. */
export function describeRepeat(r: Repeat): string | null {
  switch (r.kind) {
    case 'daily':
      return 'Daily';
    case 'weekdays':
      return 'Weekdays';
    case 'weekend':
      return 'Weekends';
    case 'weekly':
      if (r.days.length === 7) return 'Daily';
      // Monday-first, the way the week reads here.
      return `Every ${[...r.days]
        .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
        .map((d) => SHORT_DAYS[d])
        .join(', ')}`;
    case 'monthly':
      return `Monthly on the ${ordinal(r.day)}`;
    case 'yearly':
      return `Yearly on ${r.day} ${format(new Date(2000, r.month, 1), 'MMM')}`;
    default:
      return null;
  }
}

/** The day a repeating task's rule is read against: its current due day, else when it was created. */
export const repeatAnchor = (t: { due_at: number | null; created_at: number }) => new Date(t.due_at ?? t.created_at);

export const taskRepeat = (t: { recurrence: string; due_at: number | null; created_at: number }) =>
  parseRepeat(t.recurrence, repeatAnchor(t));

/** "Every Mon, Thu · next Thu 10 Dec" for list rows; null for one-off tasks. */
export function repeatLine(t: { recurrence: string; due_at: number | null; created_at: number }): string | null {
  const label = describeRepeat(taskRepeat(t));
  if (!label) return null;
  if (t.due_at == null) return label;
  const d = new Date(t.due_at);
  if (isToday(d)) return `${label} · today`;
  const when = isTomorrow(d) ? 'tomorrow' : format(d, 'EEE d MMM');
  return `${label} · ${t.due_at < startOfDay(new Date()).getTime() ? 'missed' : 'next'} ${when}`;
}
