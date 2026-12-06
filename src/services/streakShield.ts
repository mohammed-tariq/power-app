import AsyncStorage from '@react-native-async-storage/async-storage';
import { format, startOfWeek } from 'date-fns';

/**
 * Streak shield: one free skip a week (resets Monday). A shielded day is logged as done so
 * streak maths stays simple; we remember which days were shields to draw them dashed.
 */

const KEY = '@power_app_streak_shield';
export const SHIELDS_PER_WEEK = 1;

type State = {
  week: string;
  used: number;
  /** `${habitId}|${day}` */
  shielded: string[];
  /** Habits whose missed-day prompt was dismissed ("start again"), keyed by day. */
  dismissed: string[];
};

const weekKey = () => format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');

async function read(): Promise<State> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as State) : null;
    if (s && s.week === weekKey()) return s;
    // New week: shields refill, history of shielded days is kept for display.
    return { week: weekKey(), used: 0, shielded: s?.shielded ?? [], dismissed: [] };
  } catch {
    return { week: weekKey(), used: 0, shielded: [], dismissed: [] };
  }
}

export type ShieldInfo = {
  left: number;
  isShielded: (habitId: string, day: string) => boolean;
  isDismissed: (habitId: string, day: string) => boolean;
};

export async function getShieldInfo(): Promise<ShieldInfo> {
  const s = await read();
  const shielded = new Set(s.shielded);
  const dismissed = new Set(s.dismissed);
  return {
    left: Math.max(0, SHIELDS_PER_WEEK - s.used),
    isShielded: (h, d) => shielded.has(`${h}|${d}`),
    isDismissed: (h, d) => dismissed.has(`${h}|${d}`),
  };
}

export async function spendShield(habitId: string, day: string): Promise<boolean> {
  const s = await read();
  if (s.used >= SHIELDS_PER_WEEK) return false;
  await AsyncStorage.setItem(
    KEY,
    JSON.stringify({ ...s, used: s.used + 1, shielded: [...s.shielded, `${habitId}|${day}`].slice(-200) }),
  );
  return true;
}

export async function dismissMissed(habitId: string, day: string): Promise<void> {
  const s = await read();
  await AsyncStorage.setItem(KEY, JSON.stringify({ ...s, dismissed: [...s.dismissed, `${habitId}|${day}`] }));
}
