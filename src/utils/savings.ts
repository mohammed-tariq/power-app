import { addMonths, differenceInCalendarDays, format, parseISO, startOfMonth } from 'date-fns';

import type { ContributionRow, PriceCheck, PurchaseGoalWithSaved, PurchaseGoalWithSaved as Goal } from '../db/moneyRepos';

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

// ── One plan for everything (Saving for as a queue) ────────────────────────


export type QueueItem = {
  goal: Goal;
  /** 1-based place in line. */
  place: number;
  /** Money from the pot that already covers this item. */
  covered: number;
  /** When the monthly amount reaches it: 'now', a month (yyyy-MM-01), or null when there's no monthly amount yet. */
  ready: 'now' | string | null;
  /** Wanted by a date the plan misses. */
  late: boolean;
  /** Covered, but still inside its 7-day cooling-off. */
  cooling: boolean;
};

export type SavingsPlan = {
  pot: number;
  monthly: number;
  queue: QueueItem[];
  someday: Goal[];
  done: Goal[];
  /** Month everything in the queue is covered (yyyy-MM-01), 'now', or null. */
  allBy: 'now' | string | null;
  /** Smallest monthly amount that gets every dated item there on time (0 when nothing is dated). */
  onTimeMonthly: number;
};

const monthKey = (d: Date) => format(startOfMonth(d), 'yyyy-MM-dd');

/** In the queue: saving, with a price, and not parked for "someday". */
export const inQueue = (g: Goal) => g.status === 'saving' && g.price > 0 && g.timing !== 'someday';

/**
 * Everything saved goes into one pot that fills the queue top to bottom. Each later month adds
 * `monthly`; an item is ready in the first month the running total covers it.
 */
export function savingsPlan(goals: Goal[], contributions: ContributionRow[], monthly: number, now = new Date()): SavingsPlan {
  const deposited = contributions.reduce((t, c) => t + c.amount, 0);
  const spent = goals.filter((g) => g.status === 'bought').reduce((t, g) => t + g.price, 0);
  const pot = Math.max(0, deposited - spent);
  const today = format(now, 'yyyy-MM-dd');

  let left = pot;
  let need = 0;
  let onTimeMonthly = 0;
  const queue: QueueItem[] = goals.filter(inQueue).map((goal, k) => {
    const covered = Math.min(goal.price, left);
    left -= covered;
    need += goal.price - covered;
    const ready: QueueItem['ready'] = need <= 0 ? 'now' : monthly > 0 ? monthKey(addMonths(now, Math.ceil(need / monthly))) : null;
    const wantBy = goal.timing === 'date' ? goal.target_date : null;
    if (wantBy && need > 0) {
      const months = Math.max(1, Math.floor(differenceInCalendarDays(parseISO(wantBy), now) / 30.44));
      onTimeMonthly = Math.max(onTimeMonthly, need / months);
    }
    const late = !!wantBy && need > 0 && (ready == null || ready > wantBy);
    const cooling = covered >= goal.price && !!goal.cool_off_until && goal.cool_off_until > today;
    return { goal, place: k + 1, covered, ready, late, cooling };
  });

  return {
    pot,
    monthly,
    queue,
    someday: goals.filter((g) => g.status === 'saving' && !inQueue(g)),
    done: goals.filter((g) => g.status !== 'saving'),
    allBy: queue.length ? queue[queue.length - 1]!.ready : null,
    onTimeMonthly: Math.ceil(onTimeMonthly / 50) * 50,
  };
}

/** When this item would be ready if it moved to the top of the queue. */
export function readyIfFirst(plan: SavingsPlan, id: string, now = new Date()): 'now' | string | null {
  const item = plan.queue.find((q) => q.goal.id === id);
  if (!item) return null;
  const short = item.goal.price - Math.min(item.goal.price, plan.pot);
  if (short <= 0) return 'now';
  return plan.monthly > 0 ? monthKey(addMonths(now, Math.ceil(short / plan.monthly))) : null;
}

export const readyText = (r: 'now' | string | null, long = false): string =>
  r === 'now' ? 'Ready now' : r ? format(parseISO(r), long ? 'MMMM yyyy' : parseISO(r).getFullYear() === new Date().getFullYear() ? 'MMM' : 'MMM yyyy') : 'Set a monthly amount';

export const priceCheckOf = (g: Goal): PriceCheck | null => {
  try {
    return g.price_check ? (JSON.parse(g.price_check) as PriceCheck) : null;
  } catch {
    return null;
  }
};

export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
