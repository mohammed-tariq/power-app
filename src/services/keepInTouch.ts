import { addDays, differenceInCalendarDays, endOfMonth, format, getDaysInMonth, parseISO, startOfMonth } from 'date-fns';

/**
 * Keep in touch: people you call, message or visit every so often. Each one is due a set number of days
 * after the last time you did it (a new one is due the day you add it); this month's dots show the
 * contacts you've made against how many the month asks for.
 */
export type KitHow = 'call' | 'message' | 'visit';
export type KitEvery = 'week' | 'twice_month' | 'month' | 'two_months' | 'three_months';
/** When to be reminded: the weekend check-in ('friday' is the stored id), that plus the due day, or never. */
export type KitRemind = 'friday' | 'due' | 'off';

export type KeepInTouchRow = {
  id: string;
  name: string;
  how: KitHow;
  every: KitEvery;
  remind: KitRemind;
  note: string | null;
  created_at: number;
  updated_at: number;
};

export type KeepInTouchLogRow = { id: string; contact_id: string; day: string; updated_at: number };

export const EVERY: Record<KitEvery, { label: string; days: number; perMonth: number }> = {
  week: { label: 'Once a week', days: 7, perMonth: 4 },
  twice_month: { label: 'Twice a month', days: 15, perMonth: 2 },
  month: { label: 'Once a month', days: 30, perMonth: 1 },
  two_months: { label: 'Every 2 months', days: 61, perMonth: 0 },
  three_months: { label: 'Every 3 months', days: 91, perMonth: 0 },
};

export const HOW: Record<KitHow, { label: string; verb: string; done: string }> = {
  call: { label: 'Call', verb: 'Call', done: 'Called' },
  message: { label: 'Message', verb: 'Message', done: 'Messaged' },
  visit: { label: 'Visit', verb: 'Visit', done: 'Visited' },
};

export const REMIND: Record<KitRemind, string> = { friday: 'Weekends', due: 'Weekends + due day', off: 'Off' };

export type Slot = 'kept' | 'missed' | 'open';

export type ContactState = {
  contact: KeepInTouchRow;
  /** Newest first. */
  logs: KeepInTouchLogRow[];
  last: string | null;
  due: string;
  /** Days past due (0 on the due day); negative while it's still ahead. */
  late: number;
  section: 'due' | 'soon' | 'done';
  /** This month's contacts against what the month asks for (empty for every 2 or 3 months). */
  month: Slot[];
};

const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');

export const titleOf = (c: Pick<KeepInTouchRow, 'how' | 'name'>) => `${HOW[c.how].verb} ${c.name}`;

export function contactState(contact: KeepInTouchRow, allLogs: KeepInTouchLogRow[], today: string): ContactState {
  const logs = allLogs.filter((l) => l.contact_id === contact.id && l.day <= today).sort((a, b) => b.day.localeCompare(a.day));
  const last = logs[0]?.day ?? null;
  const { days, perMonth } = EVERY[contact.every];
  const due = last ? dayKey(addDays(parseISO(last), days)) : dayKey(new Date(contact.created_at));
  const late = differenceInCalendarDays(parseISO(today), parseISO(due));
  const since = last ? differenceInCalendarDays(parseISO(today), parseISO(last)) : Infinity;
  const section = late >= 0 ? 'due' : since <= Math.min(6, Math.floor(days / 3)) ? 'done' : 'soon';

  const month: Slot[] = [];
  if (perMonth) {
    const first = startOfMonth(parseISO(today));
    const monthDays = getDaysInMonth(first);
    const made = logs.filter((l) => l.day >= dayKey(first) && l.day <= dayKey(endOfMonth(first))).length;
    for (let i = 0; i < perMonth; i += 1) {
      const deadline = dayKey(addDays(first, Math.ceil(((i + 1) * monthDays) / perMonth) - 1));
      month.push(i < made ? 'kept' : deadline < today ? 'missed' : 'open');
    }
  }
  return { contact, logs, last, due, late, section, month };
}

export function contactStates(contacts: KeepInTouchRow[], logs: KeepInTouchLogRow[], today: string): ContactState[] {
  return contacts
    .map((c) => contactState(c, logs, today))
    .sort((a, b) => b.late - a.late || a.contact.name.localeCompare(b.contact.name));
}

/** "5 of 8 contacts made" this month, over the people with a monthly rhythm. */
export function monthSummary(states: ContactState[]): { made: number; of: number } {
  let made = 0;
  let of = 0;
  for (const s of states) {
    made += s.month.filter((m) => m === 'kept').length;
    of += s.month.length;
  }
  return { made, of };
}

/** "3 days late", "due today", "by 31 Dec". */
export function dueText(s: ContactState): string {
  if (s.late > 0) return `${s.late} day${s.late === 1 ? '' : 's'} late`;
  if (s.late === 0) return 'due today';
  return `by ${format(parseISO(s.due), 'd MMM')}`;
}

/** "called Thu", "messaged 12 Dec". */
export function lastText(s: ContactState, today: string): string | null {
  if (!s.last) return null;
  const ago = differenceInCalendarDays(parseISO(today), parseISO(s.last));
  const when = ago === 0 ? 'today' : ago === 1 ? 'yesterday' : ago < 7 ? format(parseISO(s.last), 'EEE') : format(parseISO(s.last), 'd MMM');
  return `${HOW[s.contact.how].done.toLowerCase()} ${when}`;
}
