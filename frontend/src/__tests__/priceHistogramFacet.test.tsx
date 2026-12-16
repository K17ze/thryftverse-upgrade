/**
 * priceHistogramFacet.test.tsx — the price filter section's distribution read.
 *
 * The native parity contract for GET /search/price-histogram:
 *  - the request carries the facet state MINUS the price bounds (the web's
 *    facet-scope rule — the histogram IS the domain, so a bound being typed
 *    never collapses it);
 *  - the endpoint's honest empty/degenerate signal (`buckets: []`) parses and
 *    renders as the plain min/max fields — never an empty chart frame;
 *  - a failed or malformed read degrades to "no distribution" (undefined),
 *    not an error surface the filter section doesn't own;
 *  - the bars are decorative: one quiet strip above the fields, zero-count
 *    buckets draw nothing, non-zero buckets keep a visible sliver, and the
 *    buckets overlapping the live bounds read darker.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ── Boundaries ─────────────────────────────────────────────────────────────
const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson: api.fetchJson }));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});
vi.mock('../context/CurrencyContext', () => ({
  useCurrencyContext: () => ({ currencyCode: 'GBP', fxRates: {} }),
}));
vi.mock('../components/AnimatedPressable', async () => {
  const { Pressable } = await import('./reactNativeTestSurface');
  return { AnimatedPressable: Pressable };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));

import { fetchPriceHistogram, type PriceHistogram } from '../services/priceHistogramApi';
import { usePriceHistogram } from '../hooks/filters/usePriceHistogram';
import { FilterPriceRange } from '../components/filters/FilterPriceRange';

const histogramPayload = (overrides: Partial<PriceHistogram> = {}) => ({
  ok: true as const,
  minPence: 1000,
  maxPence: 4000,
  bucketWidthPence: 1000,
  buckets: [
    { startPence: 1000, endPence: 2000, count: 3 },
    { startPence: 2000, endPence: 3000, count: 0 },
    { startPence: 3000, endPence: 4000, count: 9 },
  ],
  ...overrides,
});

/** The drawn bars — leaf Views whose style carries a percentage height.
 *  The react-native-web surface pairs every host View with its composite
 *  wrapper sharing the same style prop, so only leaves (no matching
 *  descendant) are the drawn bars. */
const isHistogramBar = (node: { props?: { style?: unknown } }) =>
  Array.isArray(node.props?.style) &&
  node.props.style.some(
    (entry: { height?: unknown }) => typeof entry.height === 'string' && entry.height.endsWith('%'),
  );
const barsOf = (renderer: TestRenderer.ReactTestRenderer): TestRenderer.ReactTestInstance[] => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const root = renderer.root as any;
  return root
    .findAll(isHistogramBar)
    .filter((node: TestRenderer.ReactTestInstance) => node.findAll(isHistogramBar).length === 1);
};

// ── Service contract ───────────────────────────────────────────────────────
describe('price histogram — the request and the payload', () => {
  beforeEach(() => {
    api.fetchJson.mockReset();
  });

  it('sends the facet state minus the price bounds, encoded like the result facets', async () => {
    api.fetchJson.mockResolvedValueOnce(histogramPayload());
    const controller = new AbortController();
    const result = await fetchPriceHistogram(
      {
        query: 'coats',
        brands: ['Levi, Strauss'],
        sizes: ['M'],
        condition: 'good',
        acceptsOffers: true,
        minSellerRating: 4,
      },
      controller.signal,
    );
    const [path, , options] = api.fetchJson.mock.calls[0] as [string, undefined, { signal?: AbortSignal }];
    const url = new URL(path, 'https://api.test');
    expect(url.pathname).toBe('/search/price-histogram');
    // The facet-scope rule: the histogram IS the domain — no price params ever.
    expect(url.searchParams.has('priceMin')).toBe(false);
    expect(url.searchParams.has('priceMax')).toBe(false);
    expect(url.searchParams.has('minPrice')).toBe(false);
    expect(url.searchParams.get('q')).toBe('coats');
    expect(url.searchParams.get('condition')).toBe('good');
    expect(url.searchParams.get('acceptsOffers')).toBe('1');
    expect(url.searchParams.get('minSellerRating')).toBe('4');
    expect(url.searchParams.get('brands')?.split(',').map(decodeURIComponent)).toEqual(['Levi, Strauss']);
    expect(url.searchParams.get('sizes')?.split(',').map(decodeURIComponent)).toEqual(['M']);
    expect(url.searchParams.get('facetEncoding')).toBe('uri');
    expect(options).toEqual({ signal: controller.signal });
    expect(result.buckets).toHaveLength(3);
  });

  it('keeps the endpoint\'s honest empty/degenerate signal — empty buckets parse, nothing fabricated', async () => {
    api.fetchJson.mockResolvedValueOnce({
      ok: true, minPence: null, maxPence: null, bucketWidthPence: null, buckets: [],
    });
    const result = await fetchPriceHistogram({ query: 'nothing-matchable' });
    expect(result.buckets).toEqual([]);
    expect(result.minPence).toBeNull();
  });

  it('fails the schema on a malformed payload instead of drawing it', async () => {
    api.fetchJson.mockResolvedValueOnce({
      ok: true, minPence: 1000, maxPence: 4000, bucketWidthPence: 1000,
      buckets: [{ startPence: 1000, endPence: 2000, count: -1 }],
    });
    await expect(fetchPriceHistogram({ query: 'coats' })).rejects.toThrow();
  });
});

// ── Hook contract ──────────────────────────────────────────────────────────
describe('usePriceHistogram — progressive enhancement, honest degradation', () => {
  let client: QueryClient;
  beforeEach(() => {
    api.fetchJson.mockReset();
    client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    vi.useFakeTimers();
  });
  afterEach(() => {
    client.clear();
    vi.useRealTimers();
  });

  function renderProbe(initial: Parameters<typeof usePriceHistogram>[0], enabled = true) {
    let state!: PriceHistogram | undefined;
    let current = initial;
    function Probe() {
      state = usePriceHistogram(current, enabled);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    const render = () => (
      <QueryClientProvider client={client}><Probe /></QueryClientProvider>
    );
    return {
      get state() { return state; },
      mount: async () => {
        await act(async () => { renderer = TestRenderer.create(render()); });
      },
      /** Swap the request the probe reads and re-render (a facet toggle). */
      change: async (next: Parameters<typeof usePriceHistogram>[0]) => {
        current = next;
        await act(async () => { renderer.update(render()); });
      },
      unmount: async () => {
        if (renderer) await act(async () => renderer.unmount());
      },
    };
  }

  it('returns the live distribution once loaded, and refetches a changed facet state', async () => {
    api.fetchJson.mockResolvedValueOnce(histogramPayload());
    const probe = renderProbe({ query: 'coats', brands: ['Nike'] });
    await probe.mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(probe.state?.buckets).toHaveLength(3);
    expect(api.fetchJson).toHaveBeenCalledTimes(1);

    api.fetchJson.mockResolvedValueOnce(histogramPayload({ buckets: [{ startPence: 500, endPence: 1500, count: 2 }] }));
    await probe.change({ query: 'coats', brands: ['Adidas'] });
    // The draft is in flight — the debounced read has not fired yet.
    expect(api.fetchJson).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(260); });
    expect(api.fetchJson).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(probe.state?.buckets).toHaveLength(1);
    await probe.unmount();
  });

  it('degrades a failed read to undefined — no error surface, no fabrication', async () => {
    api.fetchJson.mockRejectedValueOnce(new Error('network'));
    const probe = renderProbe({ query: 'coats' });
    await probe.mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(probe.state).toBeUndefined();
    await probe.unmount();
  });

  it('never fetches when disabled (browse mode keeps the plain fields)', async () => {
    const probe = renderProbe({ query: 'coats' }, false);
    await probe.mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(api.fetchJson).not.toHaveBeenCalled();
    expect(probe.state).toBeUndefined();
    await probe.unmount();
  });
});

// ── FilterPriceRange render contract ───────────────────────────────────────
describe('FilterPriceRange — the distribution informs the fields', () => {
  const baseProps = {
    expanded: true,
    onToggle: vi.fn(),
    priceMin: '',
    priceMax: '',
    onChangeMin: vi.fn(),
    onChangeMax: vi.fn(),
    onClear: vi.fn(),
  };

  it('draws one bar per bucket — zero-count gaps draw nothing, sparse tails keep a sliver', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <FilterPriceRange {...baseProps} histogram={histogramPayload()} />,
      );
    });
    const bars = barsOf(renderer);
    expect(bars).toHaveLength(3);
    const heights = bars.map((bar) => (bar.props.style as Array<{ height?: string }>)
      .find((entry) => typeof entry.height === 'string')?.height);
    // Tallest bucket full height; the zero-count middle bucket draws nothing;
    // the 3-count tail keeps the 15% sliver floor (3/9 → 33.3%).
    expect(heights).toEqual([`${Math.max(15, (3 / 9) * 100)}%`, '0%', '100%']);
    await act(async () => renderer.unmount());
  });

  it('emphasises the buckets overlapping the live bounds', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <FilterPriceRange {...baseProps} priceMin="30" priceMax="40" histogram={histogramPayload()} />,
      );
    });
    const opacities = barsOf(renderer).map((bar) => (bar.props.style as Array<{ opacity?: number }>)
      .find((entry) => entry.opacity !== undefined)?.opacity);
    // £30–£40 overlaps the last bucket [3000,4000] and touches the middle
    // bucket's edge (end 3000 ≥ lo 3000); the first bucket is outside.
    expect(opacities).toEqual([0.25, 0.6, 0.6]);
    await act(async () => renderer.unmount());
  });

  it('renders the plain fields for a degenerate (empty-bucket) histogram — never an empty chart frame', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <FilterPriceRange {...baseProps} histogram={histogramPayload({ buckets: [], minPence: null, maxPence: null, bucketWidthPence: null })} />,
      );
    });
    expect(barsOf(renderer)).toHaveLength(0);
    await act(async () => renderer.unmount());
  });

  it('renders the plain fields when the read is absent or failed (undefined)', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<FilterPriceRange {...baseProps} />);
    });
    expect(barsOf(renderer)).toHaveLength(0);
    await act(async () => renderer.unmount());
  });
});