import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

type Native = { openUrlInPackage(url: string, packageName: string): boolean };

const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('ExpoOpenInApp') : null;

/** Opens `url` in the app `packageName` (Android). False when that app isn't there or can't open it. */
export function openUrlInPackage(url: string, packageName: string): boolean {
  try {
    return native?.openUrlInPackage(url, packageName) ?? false;
  } catch {
    return false;
  }
}
