import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { addDays, endOfDay, format, parseISO } from 'date-fns';

import { upsertFardPrayer } from '../db/prayerRepos';
import { getTasks, setTaskCompleted, updateTask } from '../db/repos';
import type { FardPrayerKey } from '../db/types';
import { FARD_ORDER, loadPrayerRange, prayerWindowEnd } from '../services/prayerTimes';
import { refreshWidgets } from '../widgets';
import { clearSalahReminders, planNotifications } from './planner';
import { ACTIONS } from './setup';

type Data = { kind?: string; day?: string; key?: FardPrayerKey; id?: string; url?: string; channel?: string };

const SNOOZE_MIN: Record<string, number> = { salah: 15, wake: 10, task: 60, reminder: 30 };
const HANDLED_KEY = '@power_app_notif_handled';

/**
 * Runs a notification button (Prayed, Done, Snooze, Move to tomorrow). Android may deliver the same press
 * twice (to the headless task and, later, to the app), so each press is handled once.
 */
export async function handleNotificationAction(db: SQLiteDatabase, res: Notifications.NotificationResponse): Promise<void> {
  const action = res.actionIdentifier;
  if (action === Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  const req = res.notification.request;
  const once = `${req.identifier}|${action}|${res.notification.date}`;
  if (!(await claim(once))) return;
  const data = (req.content.data ?? {}) as Data;

  await Notifications.dismissNotificationAsync(req.identifier).catch(() => undefined);

  if (action === ACTIONS.snooze) {
    // Snoozing a snooze keeps one id per reminder, so Prayed / logging can cancel it.
    const id = `snooze-${req.identifier.replace(/^(snooze-)+/, '')}`;
    let at = Date.now() + (SNOOZE_MIN[data.kind ?? ''] ?? 30) * 60_000;
    let title = req.content.title ?? 'Reminder';
    let body = req.content.body ?? '';
    if (data.kind === 'salah' && data.day && data.key) {
      // A salah snooze never fires after the time ends, and says how long is left when it fires.
      const days = await loadPrayerRange(db, 2).catch(() => []);
      const pd = days.find((d) => d.day === data.day);
      if (pd) {
        const end = prayerWindowEnd(data.key, pd, days[1] ?? pd);
        if (end - Date.now() < 3 * 60_000) return;
        at = Math.min(at, end - 2 * 60_000);
        const left = Math.round((end - at) / 60_000);
        const name = FARD_ORDER.find((f) => f.key === data.key)?.name ?? 'Salah';
        title = `${name} ends at ${format(end, 'h:mm a')}`;
        body = `${left} minute${left === 1 ? '' : 's'} left and it isn't logged yet.`;
      }
    }
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: {
        title,
        body,
        categoryIdentifier: req.content.categoryIdentifier ?? undefined,
        data: req.content.data,
        priority: Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: data.channel },
    });
    return;
  }

  if (action === ACTIONS.prayed && data.day && data.key) {
    let status: 'on_time' | 'late' = 'on_time';
    const days = await loadPrayerRange(db, 2).catch(() => []);
    const pd = days.find((d) => d.day === data.day);
    if (pd) status = Date.now() <= prayerWindowEnd(data.key, pd, days[1] ?? pd) ? 'on_time' : 'late';
    await upsertFardPrayer(db, data.day, data.key, status);
    await clearSalahReminders(data.day, data.key);
  }

  if (action === ACTIONS.awake) {
    await Notifications.cancelScheduledNotificationAsync(`snooze-${req.identifier.replace(/^(snooze-)+/, '')}`).catch(() => undefined);
  }

  if (action === ACTIONS.done && data.kind === 'task' && data.id) {
    await setTaskCompleted(db, data.id, true);
  }

  if (action === ACTIONS.tomorrow && data.day) {
    const end = endOfDay(parseISO(data.day)).getTime();
    const next = endOfDay(addDays(parseISO(data.day), 1)).getTime();
    for (const t of await getTasks(db)) {
      if (t.recurrence === 'none' && t.completed_at == null && t.due_at != null && t.due_at <= end) {
        await updateTask(db, t.id, { due_at: next, expiry_kind: 'custom' });
      }
    }
  }

  // Screens already open reload when the app comes back (NotificationsBridge).
  await AsyncStorage.setItem(CHANGED_KEY, '1');
  refreshWidgets();
  await planNotifications(db).catch(() => undefined);
}

export const CHANGED_KEY = '@power_app_notif_changed';

/** True the first time a key is seen (kept for a day). */
async function claim(key: string): Promise<boolean> {
  let seen: Record<string, number> = {};
  try {
    seen = JSON.parse((await AsyncStorage.getItem(HANDLED_KEY)) ?? '{}') as Record<string, number>;
  } catch {
    seen = {};
  }
  if (seen[key]) return false;
  const now = Date.now();
  for (const k of Object.keys(seen)) if (now - seen[k]! > 86_400_000) delete seen[k];
  seen[key] = now;
  await AsyncStorage.setItem(HANDLED_KEY, JSON.stringify(seen));
  return true;
}
