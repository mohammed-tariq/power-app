import { addDays, differenceInCalendarDays, format, isFriday, nextFriday } from 'date-fns';

import type { HijriDate } from '../services/prayerTimes';

/**
 * Rough Hijri arithmetic for "coming up" hints. Months alternate 29/30 days, so anything
 * beyond the current month is approximate (the UI says "about").
 */
const AVG_MONTH = 29.53;

export const RAMADAN = 9;

/** Approximate days until the 1st of `targetMonth` (next occurrence). */
export function daysUntilHijriMonth(h: HijriDate, targetMonth: number): number {
  if (h.monthNumber === targetMonth) return 0;
  const monthsAhead = (targetMonth - h.monthNumber + 12) % 12;
  return Math.max(1, Math.round(monthsAhead * AVG_MONTH - (h.day - 1)));
}

/** Ayyam al-Bid (13–15th): fasting days. Returns days until the next run, 0 when inside it. */
export function daysUntilWhiteDays(h: HijriDate): number {
  if (h.day >= 13 && h.day <= 15) return 0;
  if (h.day < 13) return 13 - h.day;
  return Math.round(AVG_MONTH - h.day + 13);
}

export type ComingUp = { when: string; title: string; detail: string };

export function comingUp(h: HijriDate | null, now = new Date()): ComingUp[] {
  const out: ComingUp[] = [];
  const fri = isFriday(now) ? now : nextFriday(now);
  const dFri = differenceInCalendarDays(fri, now);
  out.push({
    when: dFri === 0 ? 'Today' : dFri === 1 ? 'Tomorrow' : format(fri, 'EEEE'),
    title: "Jumu'ah",
    detail: 'Surah Al-Kahf · send salawat',
  });
  if (!h) return out;
  const white = daysUntilWhiteDays(h);
  if (white === 0) {
    out.push({ when: 'Now', title: 'White days', detail: `Day ${h.day - 12} of 3 · sunnah fast` });
  } else if (white <= 10) {
    out.push({ when: format(addDays(now, white), 'EEE d MMM'), title: 'White days', detail: '13–15th · sunnah fast' });
  } else {
    const r = daysUntilHijriMonth(h, RAMADAN);
    out.push({ when: r === 0 ? 'Now' : `In ~${r} days`, title: 'Ramadan', detail: r === 0 ? 'Ramadan Mubarak' : 'Prep mode turns on in Rajab' });
  }
  return out;
}
