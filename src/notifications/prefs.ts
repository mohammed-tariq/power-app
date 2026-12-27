import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import type { FardPrayerKey } from '../db/types';

/**
 * What Sabr may notify about. Settings stay on this phone (each phone decides for itself); the reminder list
 * (care routines, bill dates) is synced so it survives a reinstall.
 */

export const NOTIF_PREFS_KEY = '@power_app_notif_prefs';
export const REMINDERS_KEY = '@power_app_reminders';

export type NotifPrefs = {
  /** Start-time alert per prayer. */
  prayers: Record<FardPrayerKey, boolean>;
  /** Nudge ~30 min before a notified prayer's time ends, if it isn't logged. */
  lateNudge: boolean;
  wake: boolean;
  /** "HH:mm"; moved earlier when sunrise is close. */
  wakeTime: string;
  brief: boolean;
  briefTime: string;
  tasks: boolean;
  overdue: boolean;
  overdueTime: string;
  habits: boolean;
  habitsTime: string;
  friday: boolean;
  subscriptions: boolean;
  budget: boolean;
  payments: boolean;
  review: boolean;
  reviewTime: string;
  reminders: boolean;
  /** Journey: the night check-in, don't-miss-twice, and the Saturday week-closing nudge. */
  journeyNight: boolean;
  journeyNightTime: string;
  journeyMissed: boolean;
  journeyMissedTime: string;
  journeyWeek: boolean;
  journeyWeekTime: string;
  /** Keep in touch: a weekend check-in every Saturday and Sunday, plus the due day for people set to it. */
  keepInTouch: boolean;
  keepInTouchTime: string;
  /** The weekly weekend check-in: Saturday evening and Sunday evening. */
  keepInTouchSat: string;
  keepInTouchSun: string;
  quiet: boolean;
  quietStart: string;
  quietEnd: string;
};

export const DEFAULT_PREFS: NotifPrefs = {
  prayers: { fajr: false, dhuhr: true, asr: true, maghrib: true, isha: false },
  lateNudge: true,
  wake: true,
  wakeTime: '06:15',
  brief: true,
  briefTime: '09:00',
  tasks: true,
  overdue: true,
  overdueTime: '20:00',
  habits: true,
  habitsTime: '21:00',
  friday: true,
  subscriptions: true,
  budget: true,
  payments: true,
  review: true,
  reviewTime: '11:00',
  reminders: true,
  journeyNight: true,
  journeyNightTime: '22:00',
  journeyMissed: true,
  journeyMissedTime: '08:00',
  journeyWeek: true,
  journeyWeekTime: '19:00',
  keepInTouch: true,
  keepInTouchTime: '19:30',
  keepInTouchSat: '19:00',
  keepInTouchSun: '17:30',
  quiet: true,
  quietStart: '23:00',
  quietEnd: '06:00',
};

export async function getNotifPrefs(): Promise<NotifPrefs> {
  try {
    const raw = await AsyncStorage.getItem(NOTIF_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const saved = JSON.parse(raw) as Partial<NotifPrefs>;
    return { ...DEFAULT_PREFS, ...saved, prayers: { ...DEFAULT_PREFS.prayers, ...saved.prayers } };
  } catch {
    return DEFAULT_PREFS;
  }
}

export const saveNotifPrefs = (p: NotifPrefs) => AsyncStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(p));

/** A repeating reminder: a care routine or a money date. */
export type Reminder = {
  id: string;
  title: string;
  body?: string;
  /** "HH:mm" */
  time: string;
  /** daily; weekly on `days` (0 = Sunday); monthly on `day`. */
  repeat: { kind: 'daily' } | { kind: 'weekly'; days: number[] } | { kind: 'monthly'; day: number };
  on: boolean;
  group: 'care' | 'money' | 'other';
};

/** First-run reminders from what the experts know (minoxidil, Nizoral, niacinamide, EMI dates). Editable. */
const SEED: Omit<Reminder, 'id'>[] = [
  { title: 'Minoxidil', body: 'Time for your minoxidil.', time: '22:00', repeat: { kind: 'daily' }, on: true, group: 'care' },
  { title: 'Nizoral wash', body: 'Ketoconazole shampoo tonight: leave it on 3–5 minutes.', time: '21:30', repeat: { kind: 'weekly', days: [0, 3] }, on: true, group: 'care' },
  { title: 'Niacinamide night', body: 'The Ordinary Niacinamide after cleansing, before moisturiser.', time: '22:30', repeat: { kind: 'weekly', days: [1, 3, 5] }, on: true, group: 'care' },
  {
    title: 'Fund the Indian account',
    body: 'The home loan EMI is collected on the 15th. Top up to avoid a bounce.',
    time: '10:00',
    repeat: { kind: 'monthly', day: 13 },
    on: true,
    group: 'money',
  },
  {
    title: 'Loan EMI tomorrow',
    body: 'The personal loan EMI debits on the 26th. Keep the balance ready.',
    time: '10:00',
    repeat: { kind: 'monthly', day: 25 },
    on: true,
    group: 'money',
  },
];

export async function getReminders(): Promise<Reminder[]> {
  try {
    const raw = await AsyncStorage.getItem(REMINDERS_KEY);
    if (raw) return JSON.parse(raw) as Reminder[];
  } catch {
    /* fall through to the seed */
  }
  const seeded = SEED.map((r) => ({ ...r, id: Crypto.randomUUID() }));
  await saveReminders(seeded);
  return seeded;
}

export const saveReminders = (list: Reminder[]) => AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(list));

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function describeReminderRepeat(r: Reminder['repeat']): string {
  if (r.kind === 'daily') return 'Every day';
  if (r.kind === 'monthly') return `Monthly on the ${ordinal(r.day)}`;
  return [...r.days].sort().map((d) => DAY_SHORT[d]).join(', ');
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
