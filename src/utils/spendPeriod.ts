import { endOfDay, endOfMonth, endOfWeek, startOfDay, startOfMonth, startOfWeek } from 'date-fns';

export type SpendPeriod = 'today' | 'week' | 'month';

export function getPeriodRange(
  period: SpendPeriod,
  anchor: Date = new Date(),
): { fromMs: number; toMs: number } {
  switch (period) {
    case 'today':
      return { fromMs: startOfDay(anchor).getTime(), toMs: endOfDay(anchor).getTime() };
    case 'week':
      return {
        fromMs: startOfWeek(anchor, { weekStartsOn: 1 }).getTime(),
        toMs: endOfWeek(anchor, { weekStartsOn: 1 }).getTime(),
      };
    case 'month':
      return { fromMs: startOfMonth(anchor).getTime(), toMs: endOfMonth(anchor).getTime() };
  }
}

/** Current calendar month up to end of today — for monthly budget vs actual. */
export function getMonthToDateRange(anchor: Date = new Date()): { fromMs: number; toMs: number } {
  return { fromMs: startOfMonth(anchor).getTime(), toMs: endOfDay(anchor).getTime() };
}
