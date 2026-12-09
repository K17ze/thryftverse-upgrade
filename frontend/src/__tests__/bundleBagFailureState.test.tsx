import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * The bundle bag is a checkout path. A bag read that fails must not render as
 * an empty bag: "this seller has no active listings" is a claim about the
 * catalogue, and a failed read has not established it. The failure also has to
 * offer the action that can actually fix it — Retry — and only where the
 * context says an immediate retry can succeed (`lastErrorRetryable`), because
 * a Retry on a cancelled or offline read is a button that cannot work.
 */

const backend = vi.hoisted(() => ({
  state: {
    listings: [] as unknown[],
    isSyncing: false,
    lastError: null as string | null,
    lastErrorRetryable: false,
    refreshListings: vi.fn(),
  },
}));

const mockColors: Record<string, string> = new Proxy({}, { get: () => '#222' }) as never;

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: mockColors, isDark: false }),
}));
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
  useRoute: () => ({ params: { sellerId: 'seller-1', sellerName: 'Ana' } }),
  useFocusEffect: () => {},
}));
vi.mock('../context/BackendDataContext', () => ({
  useBackendData: () => backend.state,
}));
vi.mock('../platform/product', () => ({
  useSellerTrust: () => ({ data: undefined }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), success: vi.fn(), error: vi.fn() }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (v: number) => `£${v.toFixed(2)}` }),
}));
vi.mock('expo-status-bar', () => ({
  StatusBar: () => null,
  setStatusBarStyle: vi.fn(),
}));

import BundleBagScreen from '../screens/BundleBagScreen';

function texts(node: unknown, acc: string[] = []): string[] {
  if (typeof node === 'string') { acc.push(node); return acc; }
  if (Array.isArray(node)) { node.forEach((n) => texts(n, acc)); return acc; }
  if (node && typeof node === 'object') {
    const children = (node as { children?: unknown }).children;
    if (children) texts(children, acc);
  }
  return acc;
}

function render() {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<BundleBagScreen />); });
  return { renderer, all: () => texts(renderer.toJSON()).join('\n') };
}

describe('bundle bag — a failed read is not an empty bag', () => {
  beforeEach(() => {
    backend.state.listings = [];
    backend.state.isSyncing = false;
    backend.state.lastError = null;
    backend.state.lastErrorRetryable = false;
    backend.state.refreshListings.mockReset();
  });

  it('renders the load-failure state, not the empty state, when the read failed', () => {
    backend.state.lastError = 'network';
    backend.state.lastErrorRetryable = true;
    const { all, renderer } = render();
    const body = all();
    expect(body).toContain('bag.loadFailedTitle');
    expect(body).not.toContain('bag.emptyTitle');
    act(() => renderer.unmount());
  });

  it('offers Retry only when the context says an immediate retry can succeed', () => {
    backend.state.lastError = 'offline';
    backend.state.lastErrorRetryable = false;
    const { all, renderer } = render();
    expect(all()).toContain('bag.loadFailedTitle');
    expect(all()).not.toContain('common:buttons.retry');
    act(() => renderer.unmount());
  });

  it('still shows the genuine empty state when there is no error', () => {
    const { all, renderer } = render();
    const body = all();
    expect(body).toContain('bag.emptyTitle');
    expect(body).not.toContain('bag.loadFailedTitle');
    act(() => renderer.unmount());
  });
});
