import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';

/**
 * Safe entry for the home-screen widgets. The widget library throws on import when its native
 * module is missing (Expo Go), so it is only loaded when the module exists (the real app build).
 */
export const widgetsAvailable =
  Platform.OS === 'android' && (TurboModuleRegistry.get('AndroidWidget') != null || NativeModules.AndroidWidget != null);

type WidgetName = 'NextPrayer' | 'AskAi' | 'DailyScore' | 'Dhikr' | 'Journey' | 'JourneyTonight';

/** Re-draws home-screen widgets after data changes. No-op without widgets or in Expo Go. */
export function refreshWidgets(names?: WidgetName[]): void {
  if (!widgetsAvailable) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const tasks = require('./widgetTasks') as typeof import('./widgetTasks');
  void tasks.refreshWidgets(names).catch(() => undefined);
}

/** Called once from index.ts so Android can run widget updates and taps headless. */
export function registerWidgets(): void {
  if (!widgetsAvailable) return;
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { registerWidgetTaskHandler } = require('react-native-android-widget') as typeof import('react-native-android-widget');
  const { widgetTaskHandler } = require('./widgetTasks') as typeof import('./widgetTasks');
  /* eslint-enable @typescript-eslint/no-require-imports */
  registerWidgetTaskHandler(widgetTaskHandler);
}
