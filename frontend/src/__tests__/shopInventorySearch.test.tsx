import React from 'react';
import { TextInput } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useShopInventorySearch } from '../hooks/userprofile/useShopInventorySearch';
import { ShopInventoryControls } from '../components/userprofile/ShopInventoryControls';
import { UserProfileListStates } from '../components/userprofile/UserProfileListStates';
import { queryKeys } from '../platform/server/queryKeys';
import { fetchUserListingsFromApi } from '../services/listingsApi';
import { fetchJson } from '../lib/apiClient';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useUserListingsInfinite } from '../platform/server/useProfileSocialQueries';
import '../i18n/i18n';

vi.mock('react-native', async () => ({ ...await import('./reactNativeTestSurface'), Keyboard: { dismiss: vi.fn() } }));
vi.mock('../lib/apiClient', () => ({ fetchJson: vi.fn(async () => ({ items: [], nextCursor: null })) }));
vi.mock('../store/useStore', () => ({ useStore: vi.fn() }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: { background: '#fff', border: '#ddd', textPrimary: '#111', textMuted: '#666' } }) }));
vi.mock('../platform/native', () => ({ NativeSheet: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => visible ? <>{children}</> : null }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('Pressable', props) }));
vi.mock('../components/userprofile/UserProfileAboutTab', () => ({ UserProfileAboutTab: () => null }));
vi.mock('../components/SkeletonLoader', () => ({ SkeletonLoader: () => null }));

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('shop inventory interactions', () => {
  it('debounces typing, clears immediately, resets for another seller, and cancels on unmount', () => {
    vi.useFakeTimers();
    let state!: ReturnType<typeof useShopInventorySearch>;
    function Harness({ userId }: { userId: string }) { state = useShopInventorySearch(userId); return null; }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness userId="alice" />); });
    act(() => { state.setSearchText(' silk '); });
    expect(state.query).toBe('');
    expect(state.isDebouncing).toBe(true);
    act(() => { vi.advanceTimersByTime(250); });
    expect(state.query).toBe('silk');
    act(() => { state.clearSearch(); });
    expect(state.query).toBe('');
    expect(state.searchText).toBe('');
    act(() => { state.setSearchText('coat'); state.setSort('Price: Low to High'); });
    act(() => { tree.update(<Harness userId="bob" />); });
    act(() => { vi.advanceTimersByTime(300); });
    expect(state.query).toBe('');
    expect(state.sort).toBe('Newest');
    // The state holds the app's sort value; the wire spelling is derived from it.
    expect(state.sortParameter).toBe('newest');
    act(() => { state.setSearchText('cancel me'); });
    act(() => { tree.unmount(); });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('forwards search, clear and sort selection through reachable controls', () => {
    const onSearchChange = vi.fn(), onClearSearch = vi.fn(), onSortChange = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<ShopInventoryControls searchText="silk" sort="Newest" onSearchChange={onSearchChange} onClearSearch={onClearSearch} onSortChange={onSortChange} />); });
    act(() => { tree.root.findByType(TextInput).props.onChangeText('cotton'); });
    expect(onSearchChange).toHaveBeenCalledWith('cotton');
    act(() => { tree.root.findAll(n => n.props.accessibilityLabel === 'Clear search' && n.props.onPress)[0].props.onPress(); });
    expect(onClearSearch).toHaveBeenCalledOnce();
    act(() => { tree.root.findAll(n => n.props.accessibilityLabel === 'Sort items: Newly listed' && n.props.onPress)[0].props.onPress(); });
    // The shop's menu is the app's order vocabulary with the words every other browse uses,
    // not a three-item list with its own labels. 'Most liked' answers a request this endpoint
    // has been able to answer all along.
    const options = tree.root.findAll(n => n.props.accessibilityRole === 'radio');
    const menu = [...new Set(options.map(n => n.props.accessibilityLabel))];
    expect(menu).toEqual(['Newly listed', 'Most liked', 'Price: lowest first', 'Price: highest first']);
    const mostWanted = options.find(n => n.props.accessibilityLabel === 'Most liked')!;
    act(() => { mostWanted.props.onPress(); });
    expect(onSortChange).toHaveBeenCalledWith('Most liked');
    expect(tree.root.findAll(n => n.props.accessibilityRole === 'radio')).toHaveLength(0);
    act(() => { tree.unmount(); });
  });

  it('offers recovery for filtered empty without claiming the shop has no stock', () => {
    const clear = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<UserProfileListStates activeTab="Listings" shopSegment="forsale" searchQuery="silk" onClearSearch={clear} isLoading={false} hasError={false} isEmpty onRetry={() => {}} targetProfile={null} storefrontSummary={null} />); });
    expect(JSON.stringify(tree.toJSON())).toContain('No matching items');
    act(() => { tree.root.findAll(n => n.props.accessibilityLabel === 'Clear search' && n.props.onPress)[0].props.onPress(); });
    expect(clear).toHaveBeenCalledOnce();
    act(() => { tree.unmount(); });
  });

  it('keeps search/sort cache variants separate under the common invalidation prefix', async () => {
    const base = queryKeys.user.listings('alice', 'active');
    const filtered = queryKeys.user.listings('alice', 'active', { q: ' silk ', sort: 'price_asc' });
    expect(filtered).not.toEqual(base);
    expect(filtered.slice(0, 3)).toEqual(queryKeys.user.listingsAll('alice'));
    expect(queryKeys.user.listings('alice', 'active', { q: 'silk', sort: 'price_asc' })).toEqual(filtered);
    const controller = new AbortController();
    await fetchUserListingsFromApi('alice/shop', { q: 'silk & wool', sort: 'price_asc', cursor: 'page+2', status: 'active', signal: controller.signal });
    const [path, options] = vi.mocked(fetchJson).mock.calls[0];
    const url = new URL(String(path), 'https://local.test');
    expect(url.pathname).toBe('/users/alice%2Fshop/listings');
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'silk & wool', sort: 'price_asc', cursor: 'page+2', status: 'active' });
    expect(options?.signal).toBe(controller.signal);
  });

  it('paginates the current search and starts a different search without carrying its cursor', async () => {
    vi.mocked(fetchJson).mockImplementation(async path => {
      const url = new URL(String(path), 'https://local.test');
      return { items: [{ id: url.searchParams.get('q') }], nextCursor: url.searchParams.has('cursor') ? null : 'page-two' };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let query!: ReturnType<typeof useUserListingsInfinite>;
    function Harness({ q }: { q: string }) { query = { ...useUserListingsInfinite('alice', 'active', { q, sort: 'price_asc' }) }; return null; }
    let tree!: TestRenderer.ReactTestRenderer;
    const render = (q: string) => <QueryClientProvider client={client}><Harness q={q} /></QueryClientProvider>;
    const settle = async (ready: () => boolean) => {
      for (let attempt = 0; attempt < 20 && !ready(); attempt++) {
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
      }
      expect(ready()).toBe(true);
    };
    await act(async () => { tree = TestRenderer.create(render('silk')); });
    await settle(() => query.isSuccess);
    await act(async () => { await query.fetchNextPage(); });
    await settle(() => query.data?.pages.length === 2);
    expect(query.hasNextPage).toBe(false);
    const pageUrl = new URL(String(vi.mocked(fetchJson).mock.calls.at(-1)?.[0]), 'https://local.test');
    expect(pageUrl.searchParams.get('q')).toBe('silk');
    expect(pageUrl.searchParams.get('cursor')).toBe('page-two');
    await act(async () => { tree.update(render('cotton')); });
    await settle(() => query.isSuccess);
    expect(query.data?.pages).toHaveLength(1);
    expect(query.data?.pages[0].items[0].id).toBe('cotton');
    const newUrl = new URL(String(vi.mocked(fetchJson).mock.calls.at(-1)?.[0]), 'https://local.test');
    expect(newUrl.searchParams.has('cursor')).toBe(false);
    expect(client.getQueryData(queryKeys.user.listings('alice', 'active', { q: 'silk', sort: 'price_asc' }))).toBeDefined();
    act(() => { tree.unmount(); });
    client.clear();
  });
});
