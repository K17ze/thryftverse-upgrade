/**
 * The publish-success surface, held to the one job it has: say what just
 * happened to this listing, show the listing, and offer what genuinely follows.
 *
 * What this file exists because of:
 *
 * 1. The surface stated the same fact three times — a centred headline that
 *    collapsed every held state into "Submitted" or "Published", a body line
 *    restating it, and a status pill naming the label again. A risk-held publish
 *    read as "Submitted" beside a pill reading "Under review"; a live one read as
 *    "Published" / "now live" / "Live now".
 * 2. The unknown was a pill bolted beside the success copy, and an unmapped
 *    server status fell through to the raw string.
 * 3. The price was printed twice, the item was a thumbnail beside an eyebrow
 *    reading "published listing", every one of six actions had identical weight,
 *    the item's media was framed by an invented box rather than the app's media
 *    geometry owner, and every publish printed four generic selling tips.
 * 4. Its copy lived in the flat legacy catalogue under two families at once
 *    (`listing.success.*` and `listingSuccess.*`) while the same file already
 *    bound the `listing` and `inventory` namespaces for the verbs it shares with
 *    the manage and inventory surfaces.
 *
 * Assertions compare the screen to its owners — the English bundle for copy, the
 * media geometry resolver for the frame — never to literals typed here.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { appTranslationWithEnglish, englishCopy } from './helpers/englishCopy';
import { DEFAULT_LISTING_MEDIA_ASPECT_RATIO } from '../utils/listingMediaGeometry';
import type { ListingApiItem } from '../services/listingsApi';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());

const LISTING_ID = 'lst-4f3a91c2';
const nav = vi.hoisted(() => ({ navigate: vi.fn(), replace: vi.fn(), push: vi.fn(), goBack: vi.fn() }));
const openDetail = vi.hoisted(() => vi.fn());
vi.mock('../platform/product/openProductDetail', () => ({
  openProductDetail: (...args: unknown[]) => openDetail(...args),
}));

const readListing = vi.hoisted(() => vi.fn());
vi.mock('../services/listingsApi', () => ({
  fetchListingByIdFromApi: (...args: unknown[]) => readListing(...args),
}));

vi.mock('../context/BackendDataContext', () => ({
  useBackendData: () => ({ refreshListings: vi.fn() }),
}));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: { currentUser: { id: string } }) => unknown) =>
    selector({ currentUser: { id: 'usr-seller' } }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (amount: number) => `£${(amount / 100).toFixed(2)}`,
    currencyCode: 'GBP',
  }),
}));

// Chrome is reduced to its contract so the assertions reach the screen's own
// decisions: what it states, what it frames, and which actions it offers.
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('ListingMedia', props),
}));
vi.mock('../components/promotions', () => ({ PromoteListingSheet: () => null }));
vi.mock('../components/flagship', () => ({
  FlagshipActionCluster: (props: { actions: Array<{ label: string; onPress: () => void }> }) =>
    React.createElement(
      'ActionCluster',
      null,
      ...(props.actions ?? []).map((action) =>
        // The label is rendered as the control's text, the way the real cluster
        // renders it, so copy assertions see the labels a person sees.
        React.createElement(
          'ClusterAction',
          { key: action.label, label: action.label, onPress: action.onPress },
          action.label,
        ),
      ),
    ),
}));

const { default: ListingSuccessScreen } = await import('../screens/ListingSuccessScreen');

/** Every state the surface can name. Used to count how many it names at once. */
const OUTCOME_KEYS = [
  'publish.outcome.live',
  'publish.outcome.underReview',
  'publish.outcome.paused',
  'publish.outcome.sold',
  'publish.outcome.draft',
  'publish.outcome.checking',
  'publish.outcome.unrecognised',
] as const;

function listing(overrides: Record<string, unknown> = {}): ListingApiItem {
  return {
    id: LISTING_ID,
    sellerId: 'usr-seller',
    title: 'Wool overshirt',
    description: '',
    priceGbp: 6800,
    imageUrl: 'overshirt.jpg',
    images: ['overshirt.jpg'],
    status: 'active',
    category: 'Bags & Accessories',
    createdAt: '2026-11-27T10:00:00.000Z',
    media: [{ id: 'm1', url: 'overshirt.jpg', kind: 'image', width: 1200, height: 1800 }],
    ...overrides,
  } as unknown as ListingApiItem;
}

async function open(params: Record<string, unknown>, row: ListingApiItem | null) {
  readListing.mockImplementation(() =>
    Promise.resolve(row ? { ok: true, listing: row } : { ok: false, listing: null }),
  );
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(
      <ListingSuccessScreen
        navigation={nav as never}
        route={{ key: 'ListingSuccess', params: { listingId: LISTING_ID, ...params } } as never}
      />,
    );
  });
  return tree;
}

function allText(tree: TestRenderer.ReactTestRenderer): string {
  const texts: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    for (const child of node.children) if (typeof child === 'string') texts.push(child);
  }
  return texts.join('\n');
}

function occurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let at = haystack.indexOf(needle);
  while (at !== -1) {
    count += 1;
    at = haystack.indexOf(needle, at + needle.length);
  }
  return count;
}

/** The state sentences this render actually prints, with their multiplicities. */
function statedOutcomes(tree: TestRenderer.ReactTestRenderer): string[] {
  const text = allText(tree);
  const printed: string[] = [];
  for (const key of OUTCOME_KEYS) {
    const copy = englishCopy('listing', key);
    const count = occurrences(text, copy);
    for (let i = 0; i < count; i += 1) printed.push(copy);
  }
  return printed;
}

function aspectFrames(tree: TestRenderer.ReactTestRenderer): number[] {
  // A styled View appears twice in the rendered tree (its element and the host
  // node that carries the style), so ratios are collected as a set: the question
  // is which frames the surface draws, not how many nodes carry them.
  const ratios = new Set<number>();
  for (const node of tree.root.findAll(() => true)) {
    const style = StyleSheet.flatten((node.props as { style?: unknown }).style ?? {});
    if (style && typeof style === 'object') {
      const ratio = (style as { aspectRatio?: unknown }).aspectRatio;
      if (typeof ratio === 'number') ratios.add(ratio);
    }
  }
  return [...ratios];
}

async function press(tree: TestRenderer.ReactTestRenderer, label: string) {
  const target = tree.root.findAll(
    (node) =>
      typeof (node.props as { onPress?: unknown }).onPress === 'function'
      && ((node.props as { accessibilityLabel?: unknown }).accessibilityLabel === label
        || (node.props as { label?: unknown }).label === label),
  )[0];
  expect(target, `the surface offers no control labelled "${label}"`).toBeTruthy();
  await act(async () => {
    (target.props as { onPress: () => void }).onPress();
  });
}

beforeEach(() => {
  nav.navigate.mockReset();
  nav.replace.mockReset();
  nav.push.mockReset();
  openDetail.mockReset();
  readListing.mockReset();
});

describe('the publish-success surface states the listing state once', () => {
  it('names a live publish once, in its own words', async () => {
    const tree = await open({ status: 'active' }, listing());
    const live = englishCopy('listing', 'publish.outcome.live');
    expect(statedOutcomes(tree)).toEqual([live]);
    expect(occurrences(allText(tree), live)).toBe(1);
  });

  it('names a risk-held publish as held, never as the generic submitted state', async () => {
    const tree = await open({ status: 'risk_pending' }, listing({ status: 'risk_pending' }));
    const held = englishCopy('listing', 'publish.outcome.underReview');
    const live = englishCopy('listing', 'publish.outcome.live');
    expect(statedOutcomes(tree)).toEqual([held]);
    expect(allText(tree)).not.toContain(live);
  });

  it('states a state that is not known yet, instead of printing a success', async () => {
    // No committed status in the create response and the fresh row did not
    // arrive: the honest treatment is a stated unknown, not "Published".
    const tree = await open({}, null);
    const checking = englishCopy('listing', 'publish.outcome.checking');
    expect(statedOutcomes(tree)).toEqual([checking]);
    for (const key of ['publish.outcome.live', 'publish.outcome.sold', 'publish.outcome.draft']) {
      expect(allText(tree)).not.toContain(englishCopy('listing', key));
    }
  });

  it('does not pass an unmapped server status through as a server string', async () => {
    const tree = await open({}, listing({ status: 'awaiting_payment' }));
    const text = allText(tree);
    expect(statedOutcomes(tree)).toEqual([englishCopy('listing', 'publish.outcome.unrecognised')]);
    expect(text).not.toContain('awaiting_payment');
  });

  it('prices the listing once', async () => {
    const tree = await open({ status: 'active' }, listing());
    expect(occurrences(allText(tree), '£68.00')).toBe(1);
  });
});

describe('the listing is the object the surface is about', () => {
  it('frames its media by the geometry the server reported', async () => {
    const tree = await open({ status: 'active' }, listing());
    expect(aspectFrames(tree)).toContain(1200 / 1800);
  });

  it('falls back to the standard frame, not an invented box, with no row yet', async () => {
    const tree = await open({ status: 'active' }, null);
    expect(aspectFrames(tree)).toEqual([DEFAULT_LISTING_MEDIA_ASPECT_RATIO]);
  });
});

describe('the actions the surface offers are the ones it can perform', () => {
  const verb = (key: string) => englishCopy('listing', key);

  it('offers the management verbs only when the row they act on is in hand', async () => {
    const withoutRow = await open({ status: 'risk_pending' }, null);
    const heldText = allText(withoutRow);
    expect(heldText).toContain(verb('publish.actions.viewListing'));
    // Promote needs a committed active row; "sell similar" seeds the composer
    // from real listing fields. Neither is offered from route params alone.
    expect(heldText).not.toContain(englishCopy('inventory', 'actions.promote'));
    expect(heldText).not.toContain(verb('manage.sellSimilar'));

    const withRow = await open({ status: 'active' }, listing());
    const rowText = allText(withRow);
    expect(rowText).toContain(englishCopy('inventory', 'actions.promote'));
    expect(rowText).toContain(verb('manage.sellSimilar'));
  });

  it('takes a seller to the listing they just published', async () => {
    const tree = await open({ status: 'active' }, listing());
    await press(tree, verb('publish.actions.viewListing'));
    expect(openDetail).toHaveBeenCalledWith(
      nav,
      expect.objectContaining({ referenceKind: 'listing', canonicalId: LISTING_ID, sourceSurface: 'ListingSuccess' }),
    );
  });

  it('returns to the app without leaving the publish screen in the stack', async () => {
    const tree = await open({ status: 'active' }, listing());
    await press(tree, verb('publish.actions.continueBrowsing'));
    expect(nav.replace).toHaveBeenCalledWith('MainTabs');
    expect(nav.navigate).not.toHaveBeenCalledWith('MainTabs');
  });

  it('keeps the publish flow’s own verb available without a server row', async () => {
    // "List another item" needs nothing from the listing, so it is offered even
    // while the surface is still confirming the state.
    const tree = await open({}, null);
    await press(tree, verb('publish.actions.createAnother'));
    expect(nav.replace).toHaveBeenCalledWith('Sell');
  });
});
