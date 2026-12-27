import './global.css';
import React, { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { NavigationContainer, type LinkingOptions } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import './src/theme/keyboardInterop';

import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
} from '@expo-google-fonts/inter';
import { NotoNaskhArabic_500Medium } from '@expo-google-fonts/noto-naskh-arabic';
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
} from '@expo-google-fonts/space-grotesk';
import { useFonts } from 'expo-font';

import { LaunchOverlay } from './src/components/LaunchOverlay';
import { DialogHost } from './src/components/Dialog';
import { DatabaseProvider } from './src/context/DatabaseContext';
import { ExpenseQuickAddProvider } from './src/context/ExpenseQuickAddContext';
import { SyncProvider } from './src/context/SyncContext';
import { ThemeProvider } from './src/context/ThemeContext';
import { navTheme, RootNavigation, type RootStackParamList } from './src/navigation/RootNavigator';
import { ng } from './src/theme/nightGarden';
import { loadMoneyDisplay } from './src/utils/moneyDisplay';
import { NotificationsBridge } from './src/notifications/NotificationsBridge';
import { MoneyBridge } from './src/services/MoneyBridge';

void loadMoneyDisplay();

/** Deep links: the Ask AI widget opens ihsan://ask; notifications open the screen they're about. */
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['ihsan://'],
  config: {
    // A screen opened from a notification or link sits on top of the tabs, so Back always has somewhere to go.
    initialRouteName: 'Main',
    screens: {
      Main: {
        screens: {
          Home: 'today',
          Ask: 'ask',
          Spiritual: 'deen',
          Money: 'money',
          Journey: 'journey',
          Coach: 'coach',
          Read: 'read',
          GoalsTasks: { screens: { Focus: 'plan', TaskDetail: 'task/:taskId' } },
        },
      },
      Streaks: 'habits',
      KeepInTouch: 'keep-in-touch',
      SavingsGoals: 'saving-for',
      Review: 'review',
      Subscriptions: 'subscriptions',
      Debts: 'debts',
      PaymentsImport: 'payments',
      Months: 'months',
      NeedsYou: 'needs-you',
      Notifications: 'notifications',
    },
  },
};

void SplashScreen.preventAutoHideAsync();

/** Dark-only (v2 Night Garden): `dark` class keeps pre-v2 screens on their dark variants. */
function ThemedAppShell({ children }: { children: React.ReactNode }) {
  return (
    <View className="dark flex-1" style={{ flex: 1, backgroundColor: ng.bg }}>
      <StatusBar style="light" />
      {children}
    </View>
  );
}

/**
 * NavigationContainer must wrap the app *above* DatabaseProvider so `bump()` / revision
 * updates don’t remount React Navigation (which caused NavigationStateContext errors).
 */
function AppNavigation() {
  return (
    <NavigationContainer theme={navTheme} linking={linking}>
      <DatabaseProvider>
        <SyncProvider>
          <ExpenseQuickAddProvider>
            <ThemedAppShell>
              <RootNavigation />
            </ThemedAppShell>
            <NotificationsBridge />
            <MoneyBridge />
          </ExpenseQuickAddProvider>
        </SyncProvider>
      </DatabaseProvider>
    </NavigationContainer>
  );
}

export default function App() {
  const [androidBootDone, setAndroidBootDone] = useState(Platform.OS !== 'android');
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
    NotoNaskhArabic_500Medium,
  });
  const fontsReady = fontsLoaded || !!fontError;

  const onAndroidBootDone = useCallback(() => {
    setAndroidBootDone(true);
  }, []);

  useEffect(() => {
    if (fontsReady) void SplashScreen.hideAsync();
  }, [fontsReady]);

  if (!fontsReady) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* Follows the keyboard frame by frame. React Native's own keyboard events measure it once,
            mid-animation, so on edge-to-edge Android inputs often ended up behind the keyboard. */}
        <KeyboardProvider statusBarTranslucent navigationBarTranslucent preserveEdgeToEdge>
          <ThemeProvider>
            <AppNavigation />
            <DialogHost />
            {!androidBootDone && <LaunchOverlay onDone={onAndroidBootDone} />}
          </ThemeProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
