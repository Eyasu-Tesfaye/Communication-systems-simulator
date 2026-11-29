import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export type ThemeMode = 'light' | 'dark';

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

const STORAGE_KEY = 'signal-lab-theme';

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  isDark: false,
  setTheme: () => {},
  toggleTheme: () => {},
});

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(getInitialTheme);

  const applyThemeClass = useCallback((mode: ThemeMode) => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.style.colorScheme = mode;
  }, []);

  useEffect(() => {
    applyThemeClass(theme);
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme, applyThemeClass]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === 'dark',
        setTheme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export interface CanvasThemePalette {
  bg: string;
  surface: string;
  gridMinor: string;
  gridMajor: string;
  axis: string;
  axisMuted: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  halo: string;
  terracotta: string;
  terracottaSoft: string;
  blue: string;
  slateBlue: string;
  emerald: string;
  amber: string;
  red: string;
}

export function getCanvasTheme(isDark: boolean): CanvasThemePalette {
  if (isDark) {
    return {
      bg: '#141311',
      surface: '#1A1917',
      gridMinor: '#23211E',
      gridMajor: '#302D28',
      axis: '#8E8A80',
      axisMuted: '#5A5750',
      ink: '#F3F1EA',
      inkSecondary: '#C6C2B8',
      inkMuted: '#949086',
      halo: '#141311',
      terracotta: '#E2734A',
      terracottaSoft: 'rgba(226, 115, 74, 0.16)',
      blue: '#60A5FA',
      slateBlue: '#6CA6C4',
      emerald: '#34D399',
      amber: '#FBBF24',
      red: '#F87171',
    };
  }
  return {
    bg: '#FAF9F6',
    surface: '#FFFFFF',
    gridMinor: '#ECEAE1',
    gridMajor: '#D6D3CB',
    axis: '#585651',
    axisMuted: '#8A8882',
    ink: '#1A1917',
    inkSecondary: '#585651',
    inkMuted: '#75736E',
    halo: '#FFFFFF',
    terracotta: '#C85A32',
    terracottaSoft: 'rgba(200, 90, 50, 0.08)',
    blue: '#2563EB',
    slateBlue: '#3B6780',
    emerald: '#059669',
    amber: '#D97706',
    red: '#DC2626',
  };
}
