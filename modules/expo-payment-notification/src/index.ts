import { requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type ExpoPaymentNotificationNative = {
  isListenerEnabled: () => Promise<boolean>;
  openNotificationListenerSettings: () => void;
  /** Turns the "Log it?" notification for spotted payments on or off (on by default). */
  setAlertsEnabled?: (on: boolean) => void;
  /** Whether Android lets Sabr run unrestricted (needed for on-time reminders on OnePlus). */
  isIgnoringBatteryOptimizations?: () => boolean;
  /** Shows Android's "Let app always run in background?" dialog. */
  requestIgnoreBatteryOptimizations?: () => void;
  /** Closes a "Spent …?" notification once it has been acted on. */
  dismissAlert?: (id: number) => void;
  /** Bank alert texts kept since the last call (JSON [{at, src, text}]); empties the queue. */
  drainMoneyTexts?: () => string;
  /** Inbox SMS since `sinceMs`, newest first (JSON [{at, src, text}]); "[]" without the READ_SMS permission. */
  readSms?: (sinceMs: number, limit: number) => Promise<string>;
};

let cached: ExpoPaymentNotificationNative | null | undefined;

export function getExpoPaymentNotification(): ExpoPaymentNotificationNative | null {
  if (Platform.OS !== 'android') return null;
  if (cached !== undefined) return cached;
  try {
    cached = requireNativeModule<ExpoPaymentNotificationNative>('ExpoPaymentNotification');
  } catch {
    cached = null;
  }
  return cached;
}
