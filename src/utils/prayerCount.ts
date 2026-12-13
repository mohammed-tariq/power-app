import { addDays, format, parseISO } from 'date-fns';

import { FARD_ORDER } from '../services/prayerTimes';

export const isPrayed = (status?: string | null) => status === 'on_time' || status === 'late';

export type PrayerCount = {
  prayed: number;
  /** Marked missed. */
  missed: number;
  /** Due but not logged either way (not counted as missed). */
  notLogged: number;
  /** Prayers due in the range. */
  of: number;
};

/**
 * One way to count prayers everywhere: from `from` (or the first day anything was logged, if later)
 * to `today`. Past days count all five; today counts only the prayers whose time has come.
 */
export function countPrayers(
  logs: { day: string; prayer: string; status: string }[],
  from: string,
  today: string,
  dueToday: number,
  firstDay: string | null,
): PrayerCount {
  const start = firstDay && firstDay > from ? firstDay : from;
  if (!firstDay || start > today) return { prayed: 0, missed: 0, notLogged: 0, of: 0 };
  const dueKeys = new Set(FARD_ORDER.slice(0, dueToday).map((p) => p.key as string));
  let prayed = 0;
  let missed = 0;
  let of = 0;
  for (let d = start; d <= today; d = format(addDays(parseISO(d), 1), 'yyyy-MM-dd')) {
    const counts = (prayer: string) => d < today || dueKeys.has(prayer);
    of += d < today ? 5 : dueToday;
    for (const l of logs) {
      if (l.day !== d || !counts(l.prayer)) continue;
      if (isPrayed(l.status)) prayed += 1;
      else if (l.status === 'missed') missed += 1;
    }
  }
  return { prayed, missed, notLogged: Math.max(0, of - prayed - missed), of };
}
