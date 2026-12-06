import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
// The task gets the raw native response (data as a JSON string); the listener API maps it, so map it the same way.
import { mapNotificationResponse } from 'expo-notifications/build/utils/mapNotificationResponse';

import { getDatabase } from '../db/connection';
import { handleNotificationAction } from './actions';
import { setupNotifications } from './setup';

/**
 * Notification buttons pressed while Ihsan is in the background or closed: Android runs this task headless,
 * so "Prayed" or "Done" is saved without opening the app. Defined at module scope (imported from index.ts).
 */
const TASK = 'ihsan-notification-actions';

TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK, async ({ data, error }) => {
  if (error || !data || !('actionIdentifier' in data)) return;
  try {
    await setupNotifications();
    await handleNotificationAction(await getDatabase(), mapNotificationResponse(data));
  } catch (e) {
    console.warn('[notifications] background action failed', e);
  }
});

export function registerNotificationTask(): void {
  void Notifications.registerTaskAsync(TASK).catch(() => undefined);
}
