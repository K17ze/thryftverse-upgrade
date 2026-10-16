import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';

const runtime = vi.hoisted(() => ({
  system: 'dark' as 'light' | 'dark',
  override: null as 'light' | 'dark' | null,
  refreshed: [] as Array<'light' | 'dark'>,
}));
vi.mock('react-native', async (importOriginal) => {
  const native = await importOriginal<typeof import('react-native')>();
  return {
    ...native,
    Appearance: {
      ...native.Appearance,
      getColorScheme: () => runtime.override ?? runtime.system,
      setColorScheme: (scheme: 'light' | 'dark' | 'unspecified') => {
        runtime.override = scheme === 'unspecified' ? null : scheme;
      },
    },
  };
});
vi.mock('../constants/colors', () => ({
  refreshThemeFromRuntime: () => runtime.refreshed.push(runtime.override ?? runtime.system),
}));
import {
  applyThemePreference,
  subscribeThemePreferenceChange,
  updateThemePreference,
} from '../theme/themePreference';

describe('native theme preference transitions', () => {
  beforeEach(() => {
    runtime.system = 'dark';
    runtime.override = null;
    runtime.refreshed = [];
    vi.mocked(AsyncStorage.setItem).mockClear();
  });

  it('releases an explicit light override before refreshing palettes or notifying System subscribers', () => {
    const observed: Array<string | null | undefined> = [];
    const unsubscribe = subscribeThemePreferenceChange(() => observed.push(Appearance.getColorScheme()));
    try {
      applyThemePreference('light');
      expect(Appearance.getColorScheme()).toBe('light');
      applyThemePreference('system');
      expect(Appearance.getColorScheme()).toBe('dark');
      expect(runtime.refreshed).toEqual(['light', 'dark']);
      expect(observed).toEqual(['light', 'dark']);
      runtime.system = 'light';
      expect(Appearance.getColorScheme()).toBe('light');
    } finally { unsubscribe(); }
  });

  it('keeps an explicit preference independent of OS changes until System is selected', async () => {
    await updateThemePreference('dark');
    runtime.system = 'light';
    expect(Appearance.getColorScheme()).toBe('dark');
    await updateThemePreference('system');
    expect(Appearance.getColorScheme()).toBe('light');
    expect(AsyncStorage.setItem).toHaveBeenCalledTimes(2);
    runtime.system = 'dark';
    expect(Appearance.getColorScheme()).toBe('dark');
  });
});
