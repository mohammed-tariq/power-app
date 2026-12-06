import { differenceInCalendarDays, format, parseISO } from 'date-fns';

import type { PurchaseGoalWithSaved } from '../db/moneyRepos';

export type GoalState = 'funded' | 'cooling' | 'behind' | 'on_track' | 'no_date' | 'bought' | 'dropped';

export type GoalPlan = {
  state: GoalState;
  left: number;
  pct: number;
  daysLeft: number | null;
  /** AED per month still needed to hit the target date. */
  perMonth: number | null;
  /** How far behind the straight-line plan (AED), when behind. */
  behindBy: number;
};

/** Where a savings goal stands against its target date (straight-line plan from when it was created). */
export function planFor(g: PurchaseGoalWithSaved, now = new Date()): GoalPlan {
  const left = Math.max(0, g.price - g.saved);
  const pct = g.price > 0 ? Math.min(1, g.saved / g.price) : 0;
  const daysLeft = g.target_date ? differenceInCalendarDays(parseISO(g.target_date), now) : null;
  const perMonth = daysLeft != null && left > 0 ? left / Math.max(1, daysLeft / 30.44) : null;
  let behindBy = 0;
  if (g.target_date) {
    const total = Math.max(1, differenceInCalendarDays(parseISO(g.target_date), new Date(g.created_at)));
    const elapsed = Math.min(total, Math.max(0, differenceInCalendarDays(now, new Date(g.created_at))));
    behindBy = Math.max(0, (g.price * elapsed) / total - g.saved);
  }
  let state: GoalState;
  if (g.status === 'bought' || g.status === 'dropped') state = g.status;
  else if (left <= 0) state = g.cool_off_until && g.cool_off_until > format(now, 'yyyy-MM-dd') ? 'cooling' : 'funded';
  else if (!g.target_date) state = 'no_date';
  else state = behindBy > Math.max(50, g.price * 0.05) || (daysLeft != null && daysLeft < 0) ? 'behind' : 'on_track';
  return { state, left, pct, daysLeft, perMonth, behindBy };
}

export const STATE_LABEL: Record<GoalState, string> = {
  funded: 'Ready to buy',
  cooling: 'Cooling off',
  behind: 'Behind',
  on_track: 'On track',
  no_date: 'No date',
  bought: 'Bought',
  dropped: 'Dropped',
};
