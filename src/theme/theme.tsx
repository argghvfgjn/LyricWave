import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, NativeModules, Platform, useColorScheme } from 'react-native';
import { ThemePreference } from '../types/music';

const THEME_PREF_KEY = 'lyricwave:theme_preference:v1';

interface NativeThemePrefs {
  getThemePreferenceSync?: () => string;
  setThemePreference?: (pref: string) => void;
}

function getNativeThemePrefs(): NativeThemePrefs | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules?.ThemePrefsModule as NativeThemePrefs | undefined;
  return mod ?? null;
}

function isThemePreference(val: unknown): val is ThemePreference {
  return val === 'light' || val === 'dark' || val === 'system';
}

export function resolveInitialThemePreference(): ThemePreference {
  try {
    const syncVal = getNativeThemePrefs()?.getThemePreferenceSync?.();
    if (isThemePreference(syncVal)) {
      return syncVal;
    }
  } catch {
    // Fallback gracefully if native module isn't registered yet (e.g. tests/web)
  }
  return 'system';
}

export function resolveIsDark(
  preference: ThemePreference,
  systemScheme: 'light' | 'dark' | null | undefined
): boolean {
  if (preference === 'light') return false;
  if (preference === 'dark') return true;
  return systemScheme === 'dark';
}

export interface AppTheme {
  isDark: boolean;
  preference: ThemePreference;
  colors: {
    background: string;
    surface: string;
    surfaceElevated: string;
    surfacePressed: string;
    border: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    accent: string;
    accentSoft: string;
    accentText: string;
    success: string;
    warning: string;
    danger: string;
    tabBarBg: string;
    miniPlayerBg: string;
    badgeBg: string;
    badgeText: string;
  };
}

/**
 * Modern Monochrome (Black & White) Light Palette
 */
const LIGHT_COLORS: AppTheme['colors'] = {
  background: '#FFFFFF',
  surface: '#F4F4F6',
  surfaceElevated: '#FFFFFF',
  surfacePressed: '#E5E5EA',
  border: 'rgba(0, 0, 0, 0.09)',
  textPrimary: '#0A0A0C',
  textSecondary: '#52525B',
  textMuted: '#8E8E93',
  accent: '#0A0A0C',
  accentSoft: 'rgba(0, 0, 0, 0.07)',
  accentText: '#FFFFFF',
  success: '#16A34A',
  warning: '#CA8A04',
  danger: '#DC2626',
  tabBarBg: '#FFFFFF',
  miniPlayerBg: '#F8F8FA',
  badgeBg: 'rgba(0, 0, 0, 0.07)',
  badgeText: '#18181B',
};

/**
 * Modern Monochrome (Black & White) Dark OLED Palette
 */
const DARK_COLORS: AppTheme['colors'] = {
  background: '#000000',
  surface: '#141416',
  surfaceElevated: '#1C1C1E',
  surfacePressed: '#2C2C2E',
  border: 'rgba(255, 255, 255, 0.11)',
  textPrimary: '#FFFFFF',
  textSecondary: '#A1A1AA',
  textMuted: '#71717A',
  accent: '#FFFFFF',
  accentSoft: 'rgba(255, 255, 255, 0.13)',
  accentText: '#000000',
  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  tabBarBg: '#09090B',
  miniPlayerBg: '#18181B',
  badgeBg: 'rgba(255, 255, 255, 0.12)',
  badgeText: '#E4E4E7',
};

interface ThemeContextValue {
  theme: AppTheme;
  setThemePreference: (pref: ThemePreference) => void;
}

const initialSystemIsDark = Appearance.getColorScheme() === 'dark';

const ThemeContext = createContext<ThemeContextValue>({
  theme: {
    isDark: initialSystemIsDark,
    preference: 'system',
    colors: initialSystemIsDark ? DARK_COLORS : LIGHT_COLORS,
  },
  setThemePreference: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const hookScheme = useColorScheme();
  const effectiveSystemScheme = hookScheme ?? Appearance.getColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(
    resolveInitialThemePreference
  );

  useEffect(() => {
    AsyncStorage.getItem(THEME_PREF_KEY)
      .then((val) => {
        if (isThemePreference(val)) {
          setPreferenceState(val);
          // Backfill Android SharedPreferences so upgrades from <=1.0.7 launch zero-flash immediately
          getNativeThemePrefs()?.setThemePreference?.(val);
        }
      })
      .catch(() => {});
  }, []);

  const setThemePreference = (pref: ThemePreference) => {
    setPreferenceState(pref);
    getNativeThemePrefs()?.setThemePreference?.(pref);
    AsyncStorage.setItem(THEME_PREF_KEY, pref).catch(() => {});
  };

  const isDark = resolveIsDark(preference, effectiveSystemScheme);

  const theme = useMemo<AppTheme>(
    () => ({
      isDark,
      preference,
      colors: isDark ? DARK_COLORS : LIGHT_COLORS,
    }),
    [isDark, preference]
  );

  return (
    <ThemeContext.Provider value={{ theme, setThemePreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
