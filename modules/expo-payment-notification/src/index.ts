import { requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type ExpoPaymentNotificationNative = {
  isListenerEnabled: () => Promise<boolean>;
  openNotificationListenerSettings: () => void;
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
