import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { ThemeProvider, useTheme, type ThemeId } from './ThemeContext';
import { render, cleanup } from '../test/dom';

const STORAGE_KEY = 'nl2sql_theme';

let api: ReturnType<typeof useTheme> | null = null;

/** Exposes the context value so tests can drive setTheme directly. */
function Probe() {
  api = useTheme();
  return <span data-testid="theme">{api.theme}</span>;
}

function mount() {
  return render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
}

const html = () => document.documentElement;

beforeEach(() => {
  localStorage.clear();
  html().removeAttribute('data-theme');
  html().classList.remove('dark');
  api = null;
});

afterEach(() => cleanup());

describe('ThemeProvider', () => {
  it('defaults to the Light (parchment) theme when nothing is stored', () => {
    mount();
    expect(api!.theme).toBe('parchment');
    expect(api!.themes.find((t) => t.id === 'parchment')?.label).toBe('Light');
    expect(html().getAttribute('data-theme')).toBe('parchment');
    expect(html().classList.contains('dark')).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('parchment');
  });

  it('restores a previously stored theme', () => {
    localStorage.setItem(STORAGE_KEY, 'onyx');
    mount();
    expect(api!.theme).toBe('onyx');
    expect(html().getAttribute('data-theme')).toBe('onyx');
    expect(html().classList.contains('dark')).toBe(true);
  });

  it('falls back to the default when the stored value is not a known theme', () => {
    localStorage.setItem(STORAGE_KEY, 'neon-pink');
    mount();
    expect(api!.theme).toBe('parchment');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('parchment');
  });

  it.each<[ThemeId, boolean]>([
    ['dark', true],
    ['onyx', true],
    ['sienna', false],
    ['parchment', false],
  ])('setTheme(%s) applies data-theme, .dark=%s, and persists', (id, isDark) => {
    // Start from the opposite darkness so the toggle is observable both ways.
    localStorage.setItem(STORAGE_KEY, isDark ? 'parchment' : 'dark');
    mount();
    act(() => api!.setTheme(id));
    expect(api!.theme).toBe(id);
    expect(html().getAttribute('data-theme')).toBe(id);
    expect(html().classList.contains('dark')).toBe(isDark);
    expect(html().style.colorScheme).toBe(isDark ? 'dark' : 'light');
    expect(localStorage.getItem(STORAGE_KEY)).toBe(id);
  });

  it('useTheme throws outside the provider', () => {
    function Orphan() {
      useTheme();
      return null;
    }
    // React logs the thrown error; silence it for a clean test log.
    const original = console.error;
    console.error = () => {};
    try {
      expect(() => render(<Orphan />)).toThrow(/ThemeProvider/);
    } finally {
      console.error = original;
    }
  });
});
