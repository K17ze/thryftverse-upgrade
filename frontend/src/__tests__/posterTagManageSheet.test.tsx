/**
 * PosterTagManageSheet — the owner's product-tag management surface (Pinterest
 * product_tags / idea_pin_product_tagging grammar, OBSERVED via REA). The
 * read side (viewer hotspots + tap recording) already existed; this suite
 * pins the management half: the frame's tag list with its demand signal and
 * remove control, the owner-listings search (active-only, debounced,
 * abort-safe), and the hand-off into tap-to-place mode.
 *
 * Mutations stay with the screen — the sheet drives, it does not own — so
 * the contract under test is the callback surface, not fetch behaviour.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../i18n/i18n';
import { PosterTagManageSheet } from '../components/poster/PosterTagManageSheet';
import type { PosterTag } from '../services/postersApi';

// ── Service boundary — the listings search is driven, not executed. ──
const fetchUserListingsMock = vi.hoisted(() => vi.fn());
vi.mock('../services/listingsApi', () => ({
  fetchUserListingsFromApi: (...args: unknown[]) => fetchUserListingsMock(...args),
}));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (v: number) => `£${v.toFixed(2)}`,
    currencySymbol: '£',
  }),
}));
// The sheet chrome owns the scrim/dismissal — the contract under test is the
// management content, so the host renders its children in place.
vi.mock('../components/sheets/ActionSheet', () => {
  const React = require('react');
  return {
    ActionSheet: (props: Record<string, unknown>) =>
      React.createElement('ActionSheet', null, props.children),
  };
});
vi.mock('react-native', async () => {
  const surface = await import('./reactNativeTestSurface');
  return { ...surface, default: surface };
});

// ────────────────────────────────────────────────────────────────────────
// Fixtures + helpers
// ────────────────────────────────────────────────────────────────────────

const tag = (over: Partial<PosterTag> = {}): PosterTag => ({
  id: 'frame-1_tag_1',
  posterId: 'frame-1',
  listingId: 'lst_1',
  label: 'Vintage trench coat',
  x: 0.5,
  y: 0.4,
  clickCount: 3,
  lastClickedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

const listing = (over: Partial<{ id: string; title: string; priceGbp: number }> = {}) => ({
  id: 'lst_9',
  title: 'Levi denim jacket',
  priceGbp: 42.5,
  ...over,
});

const textOf = (node: unknown): string => {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  const props = (node as { props?: { children?: unknown } }).props;
  return props ? textOf(props.children) : '';
};
const findText = (renderer: TestRenderer.ReactTestRenderer, substring: string) =>
  renderer.root.findAll(
    (n) => typeof n.type === 'string' && (n.type as string) === 'Text'
      && textOf(n).includes(substring),
  );
const findAllByLabel = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  renderer.root.findAll(
    (n) => (n.props as { accessibilityLabel?: string }).accessibilityLabel === label,
  );

const renderSheet = async (props: Partial<React.ComponentProps<typeof PosterTagManageSheet>> = {}) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <PosterTagManageSheet
        visible
        frameId="frame-1"
        tags={[]}
        ownerId="user-1"
        onClose={() => {}}
        onStartPlacement={() => {}}
        onDeleteTag={() => {}}
        {...props}
      />,
    );
  });
  await act(async () => {});
  return renderer;
};

beforeEach(() => {
  fetchUserListingsMock.mockReset();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

// ────────────────────────────────────────────────────────────────────────

describe('the frame tag list', () => {
  it('lists the frame tags with their label and tap demand', async () => {
    const renderer = await renderSheet({ tags: [tag()] });
    expect(findText(renderer, 'Vintage trench coat')).toHaveLength(1);
    expect(findText(renderer, '3 taps')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('hands a removed tag to the screen', async () => {
    const onDeleteTag = vi.fn();
    const t = tag();
    const renderer = await renderSheet({ tags: [t], onDeleteTag });
    const remove = findAllByLabel(renderer, 'Remove tag')[0];
    act(() => { (remove.props as { onPress: () => void }).onPress(); });
    expect(onDeleteTag).toHaveBeenCalledWith(t);
    act(() => renderer.unmount());
  });

  it('says so quietly when the frame carries no tags', async () => {
    const renderer = await renderSheet({ tags: [] });
    expect(findText(renderer, 'No product tags on this frame yet.')).toHaveLength(1);
    act(() => renderer.unmount());
  });
});

describe('the owner-listings search', () => {
  it('searches the owner active listings and starts placement on a pick', async () => {
    const onStartPlacement = vi.fn();
    fetchUserListingsMock.mockResolvedValue({ items: [listing()] });
    const renderer = await renderSheet({ onStartPlacement });

    const input = renderer.root.findAll(
      (n) => typeof n.type === 'string' && (n.type as string) === 'TextInput',
    )[0];
    act(() => {
      (input.props as { onChangeText: (v: string) => void }).onChangeText('denim');
    });
    // Debounce: nothing hits the wire before the quiet window.
    expect(fetchUserListingsMock).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    await act(async () => {});
    expect(fetchUserListingsMock).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ status: 'active', q: 'denim', limit: 20 }),
    );

    expect(findText(renderer, 'Levi denim jacket')).toHaveLength(1);
    const result = findAllByLabel(renderer, 'Levi denim jacket — £42.50')[0];
    act(() => { (result.props as { onPress: () => void }).onPress(); });
    expect(onStartPlacement).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'lst_9', title: 'Levi denim jacket', priceGbp: 42.5 }),
    );
    act(() => renderer.unmount());
  });

  it('reports an honest empty state when nothing matches', async () => {
    fetchUserListingsMock.mockResolvedValue({ items: [] });
    const renderer = await renderSheet();
    const input = renderer.root.findAll(
      (n) => typeof n.type === 'string' && (n.type as string) === 'TextInput',
    )[0];
    act(() => {
      (input.props as { onChangeText: (v: string) => void }).onChangeText('zzz');
    });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    await act(async () => {});
    expect(findText(renderer, 'No matching listings')).toHaveLength(1);
    act(() => renderer.unmount());
  });
});