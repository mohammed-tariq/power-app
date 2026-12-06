import { useEffect, useRef } from 'react';
import { AppState, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

import { useDatabase } from '../context/DatabaseContext';
import { CHANGED_KEY, handleNotificationAction } from './actions';
import { flushPlan, planSoon } from './planner';
import { setupNotifications } from './setup';

/**
 * Keeps notifications in step with the app: plans after launch, after every data change and when the app
 * returns to the foreground; opens the right screen when a notification is tapped; runs buttons pressed
 * while the app is open (the headless task handles them otherwise).
 */
export function NotificationsBridge() {
  const { db, ready, revision, bump } = useDatabase();
  const handledLaunch = useRef(false);

  useEffect(() => {
    if (!ready || !db) return;
    void setupNotifications().catch(() => undefined);
    planSoon(db, revision === 0 ? 1500 : 2500);
  }, [ready, db, revision]);

  useEffect(() => {
    if (!ready || !db) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') flushPlan();
      if (s !== 'active') return;
      planSoon(db, 800);
      // A button pressed in the background changed data: reload what's on screen.
      void AsyncStorage.getItem(CHANGED_KEY).then((v) => {
        if (!v) return;
        void AsyncStorage.removeItem(CHANGED_KEY);
        bump();
      });
    });
    return () => sub.remove();
  }, [ready, db, bump]);

  useEffect(() => {
    if (!ready || !db) return;
    const onResponse = (res: Notifications.NotificationResponse) => {
      if (res.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
        const url = (res.notification.request.content.data as { url?: string } | null)?.url;
        if (url) void Linking.openURL(url).catch(() => undefined);
        return;
      }
      // In the background Android also runs the headless task; it handles the press there.
      if (AppState.currentState !== 'active') return;
      void handleNotificationAction(db, res).then(bump).catch(() => undefined);
    };
    if (!handledLaunch.current) {
      handledLaunch.current = true;
      const last = Notifications.getLastNotificationResponse();
      if (last) {
        onResponse(last);
        void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      }
    }
    const sub = Notifications.addNotificationResponseReceivedListener(onResponse);
    return () => sub.remove();
  }, [ready, db, bump]);

  return null;
}
