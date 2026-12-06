import React, { createContext, useContext, useMemo } from 'react';

/**
 * v2 "Night Garden" design is dark-only. The context stays so existing screens that read
 * `isDark` keep working; it always resolves to dark.
 */
type Ctx = {
  colorScheme: 'dark';
  isDark: true;
};

const ThemeContext = createContext<Ctx | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const value = useMemo<Ctx>(() => ({ colorScheme: 'dark', isDark: true }), []);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const v = useContext(ThemeContext);
  if (!v) throw new Error('useTheme must be used inside ThemeProvider');
  return v;
}
