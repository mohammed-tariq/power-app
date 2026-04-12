import { addMonths, endOfDay, startOfDay } from 'date-fns';

import type { GoalHorizon } from '../db/types';

export const GOAL_HORIZON_LABEL: Record<GoalHorizon, string> = {
  one_month: '1 month',
  three_month: '3 months',
  six_month: '6 months',
  one_year: 'In a year',
};

export function monthsForHorizon(h: GoalHorizon): number {
  switch (h) {
    case 'one_month':
      return 1;
    case 'three_month':
      return 3;
    case 'six_month':
      return 6;
    case 'one_year':
      return 12;
  }
}

/** End of calendar day on `createdMs + horizon months`. */
export function computeGoalTargetDate(createdMs: number, h: GoalHorizon): number {
  const start = startOfDay(new Date(createdMs));
  return endOfDay(addMonths(start, monthsForHorizon(h))).getTime();
}
