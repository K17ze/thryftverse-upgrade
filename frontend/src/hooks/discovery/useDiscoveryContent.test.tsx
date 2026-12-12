import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  looks: vi.fn(), posters: vi.fn(), moodboards: vi.fn(), collections: vi.fn(), editorials: vi.fn(),
}));
vi.mock('../../services/looksApi', () => ({ fetchLooksFromApi: api.looks }));
vi.mock('../../services/postersApi', () => ({ fetchPosterStories: api.posters }));
vi.mock('../../services/moodboardApi', () => ({ fetchPublicMoodboards: api.moodboards }));
vi.mock('../../services/galleriaApi', () => ({ fetchGalleriaCollections: api.collections, fetchGalleriaEditorials: api.editorials }));

import { useDiscoveryContent } from './useDiscoveryContent';

function renderHook() {
  const result = { current: undefined as unknown as ReturnType<typeof useDiscoveryContent> };
  function TestComponent() {
    result.current = useDiscoveryContent();
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(React.createElement(TestComponent)); });
  return { result, unmount: () => act(() => renderer.unmount()) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function primeSuccessfulModules() {
  api.looks.mockResolvedValue({ items: [{ id: 'look' }] });
  api.posters.mockResolvedValue({ items: [{ id: 'poster' }] });
  api.moodboards.mockResolvedValue([]);
  api.collections.mockResolvedValue([]);
  api.editorials.mockResolvedValue([]);
}

describe('useDiscoveryContent independent modules', () => {
  beforeEach(() => {
    for (const request of Object.values(api)) request.mockReset();
  });

  it('renders modules as each request settles and retries only the failed module', async () => {
    const looks = deferred<{ items: Array<{ id: string }> }>();
    const posters = deferred<{ items: Array<{ id: string }> }>();
    api.looks.mockReturnValue(looks.promise);
    api.posters.mockReturnValue(posters.promise);
    api.moodboards.mockResolvedValue([]);
    api.collections.mockResolvedValue([]);
    api.editorials.mockResolvedValue([]);

    const { result, unmount } = renderHook();
    await act(async () => { looks.resolve({ items: [{ id: 'first-look' }] }); await Promise.resolve(); });
    expect(result.current.looks.map((item) => item.id)).toEqual(['first-look']);
    expect(result.current.isDiscoveryLoading).toBe(true);

    await act(async () => { posters.reject(new Error('offline')); await Promise.resolve(); });
    expect(result.current.staleModules).toContain('posters');
    expect(result.current.collections).toEqual([]);
    expect(result.current.isDiscoveryLoading).toBe(false);

    const recovery = deferred<{ items: Array<{ id: string }> }>();
    api.posters.mockReturnValueOnce(recovery.promise);
    let firstRetry!: Promise<void>;
    let repeatedRetry!: Promise<void>;
    act(() => { firstRetry = result.current.retryModule('posters'); });
    act(() => { repeatedRetry = result.current.retryModule('posters'); });
    expect(firstRetry).toBe(repeatedRetry);
    expect(result.current.loadingModules).toContain('posters');
    await act(async () => { recovery.resolve({ items: [{ id: 'recovered-poster' }] }); await firstRetry; });
    expect(api.looks).toHaveBeenCalledTimes(1);
    expect(api.posters).toHaveBeenCalledTimes(2);
    expect(result.current.posters.map((item) => item.id)).toEqual(['recovered-poster']);
    expect(result.current.staleModules).not.toContain('posters');
    expect(result.current.loadingModules).not.toContain('posters');
    unmount();
  });

  it('keeps prior module data and drops a slower response superseded by a newer retry', async () => {
    primeSuccessfulModules();
    const { result, unmount } = renderHook();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.looks.map((item) => item.id)).toEqual(['look']);

    const stale = deferred<{ items: Array<{ id: string }> }>();
    const fresh = deferred<{ items: Array<{ id: string }> }>();
    api.looks.mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise);
    let older!: Promise<void>;
    let newer!: Promise<void>;
    act(() => { older = result.current.retryModule('looks'); });
    // A forced module refresh represents the full pull-to-refresh path and
    // intentionally supersedes an already in-flight read for this source.
    act(() => { newer = result.current.retryModule('looks', true); });
    await act(async () => { fresh.resolve({ items: [{ id: 'new-look' }] }); await newer; });
    await act(async () => { stale.resolve({ items: [{ id: 'stale-look' }] }); await older; });
    expect(result.current.looks.map((item) => item.id)).toEqual(['new-look']);
    unmount();
  });

  it('preserves previously rendered data when a module refresh fails', async () => {
    primeSuccessfulModules();
    const { result, unmount } = renderHook();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    api.looks.mockRejectedValueOnce(new Error('temporary failure'));
    await act(async () => { await result.current.retryModule('looks'); });
    expect(result.current.looks.map((item) => item.id)).toEqual(['look']);
    expect(result.current.staleModules).toContain('looks');
    unmount();
  });
});
