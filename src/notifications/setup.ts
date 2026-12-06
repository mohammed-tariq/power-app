import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';

/**
 * Channels (each can be tuned in Android settings), action buttons, and permission helpers.
 * Actions don't open the app: Android runs them headless (see background.ts).
 */

export const CHANNELS = {
  salah: 'salah',
  wake: 'wake',
  reminders: 'reminders',
  money: 'money',
  brief: 'brief',
} as const;

export const ACTIONS = {
  prayed: 'prayed',
  snooze: 'snooze',
  awake: 'awake',
  done: 'done',
  tomorrow: 'tomorrow',
} as const;

let ready: Promise<void> | null = null;

/** Idempotent; safe to call from the app and from headless tasks. */
export function setupNotifications(): Promise<void> {
  ready ??= (async () => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    if (Platform.OS === 'android') {
      const { AndroidImportance, AndroidAudioUsage, AndroidAudioContentType } = Notifications;
      await Notifications.setNotificationChannelAsync(CHANNELS.salah, {
        name: 'Salah',
        description: 'Prayer times and the nudge before a prayer ends',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: '#3ECF8E',
      });
      await Notifications.setNotificationChannelAsync(CHANNELS.wake, {
        name: 'Fajr wake-up',
        description: 'Alarm-style wake-up before sunrise',
        importance: AndroidImportance.MAX,
        vibrationPattern: [0, 600, 300, 600, 300, 600],
        audioAttributes: { usage: AndroidAudioUsage.ALARM, contentType: AndroidAudioContentType.SONIFICATION },
        bypassDnd: true,
      });
      await Notifications.setNotificationChannelAsync(CHANNELS.reminders, {
        name: 'Tasks and reminders',
        description: 'Task times, overdue check, habits, routines, weekly review',
        importance: AndroidImportance.HIGH,
      });
      await Notifications.setNotificationChannelAsync(CHANNELS.money, {
        name: 'Money',
        description: 'Bills, EMIs, subscriptions and budget warnings',
        importance: AndroidImportance.HIGH,
      });
      await Notifications.setNotificationChannelAsync(CHANNELS.brief, {
        name: 'Morning brief',
        description: 'Your day in one notification',
        importance: AndroidImportance.DEFAULT,
      });
    }
    const quiet = { opensAppToForeground: false };
    await Notifications.setNotificationCategoryAsync('salah', [
      { identifier: ACTIONS.prayed, buttonTitle: 'Prayed', options: quiet },
      { identifier: ACTIONS.snooze, buttonTitle: 'Snooze 15 min', options: quiet },
    ]);
    await Notifications.setNotificationCategoryAsync('wake', [
      { identifier: ACTIONS.awake, buttonTitle: "I'm up", options: quiet },
      { identifier: ACTIONS.snooze, buttonTitle: 'Snooze 10 min', options: quiet },
    ]);
    await Notifications.setNotificationCategoryAsync('task', [
      { identifier: ACTIONS.done, buttonTitle: 'Done', options: quiet },
      { identifier: ACTIONS.snooze, buttonTitle: 'Snooze 1 h', options: quiet },
    ]);
    await Notifications.setNotificationCategoryAsync('overdue', [
      { identifier: ACTIONS.tomorrow, buttonTitle: 'Move to tomorrow', options: quiet },
    ]);
    await Notifications.setNotificationCategoryAsync('reminder', [
      { identifier: ACTIONS.done, buttonTitle: 'Done', options: quiet },
      { identifier: ACTIONS.snooze, buttonTitle: 'Snooze 30 min', options: quiet },
    ]);
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export async function notificationsAllowed(): Promise<boolean> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted;
}

export async function askNotificationPermission(): Promise<boolean> {
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  if (!cur.canAskAgain) {
    await Linking.openSettings();
    return false;
  }
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Opens Android's battery optimisation list so Ihsan can be set to "Don't optimise". */
export async function openBatterySettings(): Promise<void> {
  try {
    await Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
  } catch {
    await Linking.openSettings();
  }
}
