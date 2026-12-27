import React from 'react';
import { Platform } from 'react-native';
import { requestWidgetUpdate, type WidgetTaskHandler } from 'react-native-android-widget';

import { getDatabase } from '../db/connection';
import type { FardPrayerKey } from '../db/types';
import { planIfStale, planNotifications } from '../notifications/planner';
import { AskWidget, DhikrWidget, JourneyWidget, LevelWidget, PrayerWidget, TonightWidget } from './IhsanWidgets';
import {
  getDhikrWidgetData,
  getPrayerWidgetData,
  getJourneyWidgetData,
  markPrayedFromWidget,
  nextDhikrFromWidget,
  tapDhikrFromWidget,
} from './widgetData';

/**
 * Widget names, matching the `react-native-android-widget` plugin entries in app.json. `DailyScore` is the old
 * score widget's slot, kept so a placed widget still works: it now shows the Journey level.
 */
export const WIDGETS = ['NextPrayer', 'AskAi', 'DailyScore', 'Dhikr', 'Journey', 'JourneyTonight'] as const;
type WidgetName = (typeof WIDGETS)[number];

async function render(name: string): Promise<React.JSX.Element> {
  switch (name as WidgetName) {
    case 'NextPrayer':
      return <PrayerWidget data={await getPrayerWidgetData().catch(() => null)} />;
    case 'DailyScore':
      return <LevelWidget data={await getJourneyWidgetData().catch(() => null)} />;
    case 'Journey':
      return <JourneyWidget data={await getJourneyWidgetData().catch(() => null)} />;
    case 'JourneyTonight':
      return <TonightWidget data={await getJourneyWidgetData().catch(() => null)} />;
    case 'Dhikr':
      return <DhikrWidget data={await getDhikrWidgetData().catch(() => null)} />;
    default:
      return <AskWidget />;
  }
}

/** Runs headless when a widget is added, updated (every 30 min) or tapped. */
export const widgetTaskHandler: WidgetTaskHandler = async ({ widgetInfo, widgetAction, clickAction, clickActionData, renderWidget }) => {
  if (widgetAction === 'WIDGET_DELETED') return;
  if (widgetAction === 'WIDGET_CLICK') {
    if (clickAction === 'MARK_PRAYED' && typeof clickActionData?.key === 'string') {
      await markPrayedFromWidget(clickActionData.key as FardPrayerKey);
      // Deen's night counts prayers too.
      void refreshWidgets(['Journey', 'JourneyTonight']);
      // Drops the prayer's reminder and late nudge.
      void getDatabase().then(planNotifications).catch(() => undefined);
    } else if (clickAction === 'DHIKR_TAP') await tapDhikrFromWidget();
    else if (clickAction === 'DHIKR_NEXT') await nextDhikrFromWidget();
  }
  renderWidget(await render(widgetInfo.widgetName));
  // Widgets refresh every 30 min even when the app isn't opened: keep the notification week topped up.
  if (widgetAction === 'WIDGET_UPDATE') void getDatabase().then((db) => planIfStale(db)).catch(() => undefined);
};

/** Re-draws widgets on the home screen; call after data changes in the app. No-op without widgets. */
export async function refreshWidgets(names: readonly WidgetName[] = WIDGETS): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Promise.all(
    names.map((widgetName) => requestWidgetUpdate({ widgetName, renderWidget: () => render(widgetName) }).catch(() => undefined)),
  );
}
