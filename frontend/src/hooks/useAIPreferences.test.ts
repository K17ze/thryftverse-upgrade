import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAIPreferenceEnabled } from './useAIPreferences';

type Flag = Parameters<typeof useAIPreferenceEnabled>[0];

function renderFlag(flag: Flag) {
  const result = { current: undefined as unknown as boolean };
  function TestComponent() {
    result.current = useAIPreferenceEnabled(flag);
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(TestComponent));
  });
  return {
    result,
    unmount: () => act(() => renderer.unmount()),
  };
}

async function flushHydration() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useAIPreferenceEnabled', () => {
  beforeEach(() => {
    vi.mocked(AsyncStorage.getItem).mockResolvedValue(null);
  });

  it('fails open to the default before hydration and with nothing stored', async () => {
    const { result, unmount } = renderFlag('searchAutocomplete');
    expect(result.current).toBe(true);
    await flushHydration();
    expect(result.current).toBe(true);
    unmount();
  });

  it('returns false when the flag is stored off', async () => {
    vi.mocked(AsyncStorage.getItem).mockResolvedValue(
      JSON.stringify({ masterEnabled: true, searchAutocomplete: false }),
    );
    const { result, unmount } = renderFlag('searchAutocomplete');
    await flushHydration();
    expect(result.current).toBe(false);
    unmount();
  });

  it('returns false when the master switch is off even if the flag is on', async () => {
    vi.mocked(AsyncStorage.getItem).mockResolvedValue(
      JSON.stringify({ masterEnabled: false, searchAutocomplete: true }),
    );
    const { result, unmount } = renderFlag('searchAutocomplete');
    await flushHydration();
    expect(result.current).toBe(false);
    unmount();
  });

  it('returns true when both the master switch and the flag are on', async () => {
    vi.mocked(AsyncStorage.getItem).mockResolvedValue(
      JSON.stringify({ masterEnabled: true, searchAutocomplete: true }),
    );
    const { result, unmount } = renderFlag('searchAutocomplete');
    await flushHydration();
    expect(result.current).toBe(true);
    unmount();
  });

  it('fails open when the storage read rejects', async () => {
    vi.mocked(AsyncStorage.getItem).mockRejectedValue(new Error('storage unavailable'));
    const { result, unmount } = renderFlag('searchAutocomplete');
    await flushHydration();
    expect(result.current).toBe(true);
    unmount();
  });

  it('fails open on corrupt non-JSON storage', async () => {
    vi.mocked(AsyncStorage.getItem).mockResolvedValue('not json {{{');
    const { result, unmount } = renderFlag('searchAutocomplete');
    await flushHydration();
    expect(result.current).toBe(true);
    unmount();
  });

  it('fails open when storage holds valid JSON that is not an object', async () => {
    vi.mocked(AsyncStorage.getItem).mockResolvedValue('[1, 2, 3]');
    const { result, unmount } = renderFlag('searchAutocomplete');
    await flushHydration();
    expect(result.current).toBe(true);
    unmount();
  });

  it('falls back per field when the store omits the flag', async () => {
    vi.mocked(AsyncStorage.getItem).mockResolvedValue(
      JSON.stringify({ masterEnabled: true }),
    );
    const { result, unmount } = renderFlag('searchAutocomplete');
    await flushHydration();
    expect(result.current).toBe(true);
    unmount();
  });

  it('honours the smartSell default of off', async () => {
    const { result, unmount } = renderFlag('smartSell');
    await flushHydration();
    expect(result.current).toBe(false);
    unmount();
  });
});
