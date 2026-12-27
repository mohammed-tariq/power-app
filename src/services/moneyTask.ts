import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { getDatabase } from '../db/connection';
import { autoLog } from './autoLog';
import { recordNetWorth } from './netWorthHistory';

/**
 * Every ~15 minutes (Android decides exactly), even with Sabr closed: read new bank alerts and log payments.
 * Defined at module scope (imported from index.ts) so the headless run can find it.
 */
const TASK = 'ihsan-money-autolog';

TaskManager.defineTask(TASK, async () => {
  try {
    const db = await getDatabase();
    await autoLog(db);
    await recordNetWorth(db);
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    console.warn('[money task]', e);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export function registerMoneyTask(): void {
  void BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 }).catch(() => undefined);
}
