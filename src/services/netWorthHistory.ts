import AsyncStorage from '@react-native-async-storage/async-storage';
import { format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getNetWorth } from '../db/moneyRepos';
import { getMoneyDisplay } from '../utils/moneyDisplay';

/** One net worth value a day (AED), for the chart on Today. Synced, so a new phone keeps the history. */
export const NET_WORTH_HISTORY_KEY = '@power_app_networth_history';

export type NetWorthPoint = { day: string; aed: number };

export async function getNetWorthHistory(): Promise<NetWorthPoint[]> {
  try {
    const map = JSON.parse((await AsyncStorage.getItem(NET_WORTH_HISTORY_KEY)) ?? '{}') as Record<string, number>;
    return Object.entries(map)
      .map(([day, aed]) => ({ day, aed }))
      .sort((a, b) => a.day.localeCompare(b.day));
  } catch {
    return [];
  }
}

/** Today's net worth, saved over today's earlier value (balances change through the day). */
export async function recordNetWorth(db: SQLiteDatabase): Promise<number> {
  const net = Math.round((await getNetWorth(db, getMoneyDisplay().inrPerAed || 1)).net);
  let map: Record<string, number> = {};
  try {
    map = JSON.parse((await AsyncStorage.getItem(NET_WORTH_HISTORY_KEY)) ?? '{}') as Record<string, number>;
  } catch {
    /* start fresh */
  }
  const day = format(new Date(), 'yyyy-MM-dd');
  if (map[day] !== net) {
    map[day] = net;
    await AsyncStorage.setItem(NET_WORTH_HISTORY_KEY, JSON.stringify(map));
  }
  return net;
}
