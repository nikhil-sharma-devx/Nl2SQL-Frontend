/**
 * ThemeContext — user-selectable color themes.
 *
 * Applies the chosen theme to <html> via a `data-theme` attribute (the actual
 * palettes live in index.css as token overrides) and persists the choice to
 * localStorage. Also toggles the `.dark` class and `color-scheme` so native
 * controls (scrollbars, <select> popups) render with correct contrast.
 * index.html applies the stored theme before first paint using the same key.
 */
import React, { createContext, useContext, useEffect, useState } from 'react';

export type ThemeId = 'dark' | 'parchment' | 'onyx' | 'sienna';

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  hint: string;
  dark: boolean;
  swatch: [string, string]; // [background, accent] for the switcher preview
}

// Theme ids are persisted in localStorage, so they keep their original keys;
// only the palettes and labels changed.
export const THEMES: ThemeMeta[] = [
  { id: 'parchment', label: 'Light', hint: 'Default', dark: false, swatch: ['#f7f7f8', '#3b5bdb'] },
  { id: 'sienna', label: 'Warm', hint: 'Softer light neutrals', dark: false, swatch: ['#f6f4f0', '#3451c4'] },
  { id: 'dark', label: 'Dark', hint: 'Graphite', dark: true, swatch: ['#16171a', '#7b93ff'] },
  { id: 'onyx', label: 'Black', hint: 'True black for OLED', dark: true, swatch: ['#000000', '#7b93ff'] },
];

const STORAGE_KEY = 'nl2sql_theme';
const DEFAULT_THEME: ThemeId = 'parchment';

function applyTheme(theme: ThemeId): void {
  const meta = THEMES.find((t) => t.id === theme) ?? THEMES[0];
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.classList.toggle('dark', meta.dark);
  root.style.colorScheme = meta.dark ? 'dark' : 'light';
}

interface ThemeContextValue {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  themes: ThemeMeta[];
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    const stored = (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY)) as ThemeId | null;
    return stored && THEMES.some((t) => t.id === stored) ? stored : DEFAULT_THEME;
  });

  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme: setThemeState, themes: THEMES }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
