import './global.css';
import React, { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DeveloperBootOverlay } from './src/components/DeveloperBootOverlay';
import { DatabaseProvider } from './src/context/DatabaseContext';
import { ExpenseQuickAddProvider } from './src/context/ExpenseQuickAddContext';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { darkNavTheme, lightNavTheme, RootNavigation } from './src/navigation/RootNavigator';

void SplashScreen.preventAutoHideAsync();

function ThemedAppShell({ children }: { children: React.ReactNode }) {
  const { isDark } = useTheme();
  return (
    <View className={`flex-1 ${isDark ? 'dark' : ''}`} style={{ flex: 1 }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {children}
    </View>
  );
}

/**
 * NavigationContainer must wrap the app *above* DatabaseProvider so `bump()` / revision
 * updates don’t remount React Navigation (which caused NavigationStateContext errors).
 */
function AppNavigation() {
  const { isDark } = useTheme();
  return (
    <NavigationContainer theme={isDark ? darkNavTheme : lightNavTheme}>
      <DatabaseProvider>
        <ExpenseQuickAddProvider>
          <ThemedAppShell>
            <RootNavigation />
          </ThemedAppShell>
        </ExpenseQuickAddProvider>
      </DatabaseProvider>
    </NavigationContainer>
  );
}

export default function App() {
  const [androidBootDone, setAndroidBootDone] = useState(Platform.OS !== 'android');

  const onAndroidBootDone = useCallback(() => {
    setAndroidBootDone(true);
  }, []);

  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppNavigation />
          {Platform.OS === 'android' && !androidBootDone && (
            <DeveloperBootOverlay onDone={onAndroidBootDone} />
          )}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
