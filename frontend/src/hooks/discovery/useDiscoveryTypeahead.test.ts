import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  flag: { current: true },
  fetchAutocomplete: vi.fn(),
  fetchAutocompleteSuggestions: vi.fn(),
  fetchTrendingSearches: vi.fn(),
  loadRecentSearchStrings: vi.fn(),
  subscribeRecentSearches: vi.fn(),
  clearRecentSearches: vi.fn(),
}));

vi.mock('../../store/useStore', () => ({
  useStore: (selector: (state: { currentUser: { id: string } | null }) => unknown) =>
    selector({ currentUser: { id: 'user-1' } }),
}));
vi.mock('../useAIPreferences', () => ({
  useAIPreferenceEnabled: () => mocks.flag.current,
}));
vi.mock('../../services/searchAutocompleteApi', () => ({
  fetchAutocomplete: mocks.fetchAutocomplete,
  fetchAutocompleteSuggestions: mocks.fetchAutocompleteSuggestions,
}));
vi.mock('../../services/feedApi', () => ({
  fetchTrendingSearches: mocks.fetchTrendingSearches,
}));
vi.mock('../../services/searchHistory', () => ({
  clearRecentSearches: mocks.clearRecentSearches,
  loadRecentSearchStrings: mocks.loadRecentSearchStrings,
  subscribeRecentSearches: mocks.subscribeRecentSearches,
}));

import { useDiscoveryTypeahead } from './useDiscoveryTypeahead';

function renderTypeahead(active: boolean, query: string) {
  const result = { current: undefined as unknown as ReturnType<typeof useDiscoveryTypeahead> };
  function TestComponent() {
    result.current = useDiscoveryTypeahead(active, query);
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

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useDiscoveryTypeahead — searchAutocomplete gate', () => {
  beforeEach(() => {
    mocks.flag.current = true;
    mocks.fetchAutocomplete.mockReset();
    mocks.fetchAutocomplete.mockResolvedValue({ suggestions: [], isDemo: true });
    mocks.fetchAutocompleteSuggestions.mockReset();
    mocks.fetchAutocompleteSuggestions.mockResolvedValue({ suggestions: [], isDemo: false });
    mocks.fetchTrendingSearches.mockReset();
    mocks.fetchTrendingSearches.mockResolvedValue({ items: [] });
    mocks.loadRecentSearchStrings.mockReset();
    mocks.loadRecentSearchStrings.mockResolvedValue([]);
    mocks.subscribeRecentSearches.mockReset();
    mocks.subscribeRecentSearches.mockReturnValue(() => {});
    mocks.clearRecentSearches.mockReset();
  });

  it('suppresses the ranked suggestions when the flag is off', async () => {
    mocks.flag.current = false;
    const { result, unmount } = renderTypeahead(true, 'nike');
    await flushEffects();
    expect(result.current.suggestionsLoading).toBe(false);
    expect(result.current.suggestions).toEqual([]);
    expect(mocks.fetchAutocompleteSuggestions).not.toHaveBeenCalled();
    expect(mocks.fetchAutocomplete).not.toHaveBeenCalled();
    unmount();
  });

  it('proceeds with the ranked suggestions when the flag is on', async () => {
    const { result, unmount } = renderTypeahead(true, 'nike');
    await flushEffects();
    expect(result.current.suggestionsLoading).toBe(true);
    unmount();
  });

  it('does not fetch for an empty query even when the flag is on', async () => {
    const { result, unmount } = renderTypeahead(true, '   ');
    await flushEffects();
    expect(result.current.suggestionsLoading).toBe(false);
    expect(mocks.fetchAutocompleteSuggestions).not.toHaveBeenCalled();
    unmount();
  });
});
