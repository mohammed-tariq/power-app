import { differenceInCalendarDays, parseISO, startOfDay } from 'date-fns';

export type SubscriptionUrgency = 'neutral' | 'ok' | 'soon' | 'urgent' | 'critical' | 'expired';

/**
 * Visual urgency for renewal. `suppressReminder` = long-term keep — always neutral styling.
 */
export function getSubscriptionUrgency(
  renewsOn: string,
  suppressReminder: boolean,
): SubscriptionUrgency {
  if (suppressReminder) return 'neutral';
  const day = startOfDay(parseISO(renewsOn));
  const today = startOfDay(new Date());
  const d = differenceInCalendarDays(day, today);
  if (d < 0) return 'expired';
  if (d <= 3) return 'critical';
  if (d <= 7) return 'urgent';
  if (d <= 14) return 'soon';
  return 'ok';
}

export function daysUntilRenewal(renewsOn: string): number {
  const day = startOfDay(parseISO(renewsOn));
  const today = startOfDay(new Date());
  return differenceInCalendarDays(day, today);
}
