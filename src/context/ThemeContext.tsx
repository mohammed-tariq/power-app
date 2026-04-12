import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Appearance, useColorScheme as useSystemColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@power_app_theme_pref';

export type ThemePreference = 'light' | 'dark' | 'system';

type Ctx = {
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  /** Resolved scheme after applying preference + system */
  colorScheme: 'light' | 'dark';
  isDark: boolean;
};

const ThemeContext = createContext<Ctx | undefined>(undefined);

function resolveScheme(pref: ThemePreference, system: 'light' | 'dark' | null | undefined): 'light' | 'dark' {
  if (pref === 'system') return system === 'dark' ? 'dark' : 'light';
  return pref;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useSystemColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!cancelled && (raw === 'light' || raw === 'dark' || raw === 'system')) {
          setPreferenceState(raw);
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setPreference = useCallback((p: ThemePreference) => {
    setPreferenceState(p);
    void AsyncStorage.setItem(STORAGE_KEY, p);
  }, []);

  const colorScheme = useMemo(
    () => resolveScheme(preference, system ?? Appearance.getColorScheme()),
    [preference, system],
  );
  const isDark = colorScheme === 'dark';

  const value = useMemo(
    () => ({
      preference,
      setPreference,
      colorScheme,
      isDark,
    }),
    [preference, setPreference, colorScheme, isDark],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const v = useContext(ThemeContext);
  if (!v) throw new Error('useTheme must be used inside ThemeProvider');
  return v;
}
