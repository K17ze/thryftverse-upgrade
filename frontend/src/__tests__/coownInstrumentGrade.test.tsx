/**
 * Co-Own asset detail — instrument-grade composition (2026-12-15 pass).
 *
 * Covers the three observable acceptance outcomes of the reference-grade
 * visual pass on the co-own instrument page (Robinhood / Coinbase grammar):
 *
 *  1. Fee stated before commit — the dock's default (tradable) variant
 *     names the trading fee directly above the commit action and opens the
 *     dossier schedule on tap. Fail-closed: no published rate, no line.
 *  2. Lifecycle states visually distinct — blocked ATTENTION states carry
 *     the warning tone; legitimate PAUSED states stay neutral. Tone is
 *     never the only signal (each state keeps its literal label).
 *  3. Order lifecycle stated — a partially-filled open order says so in
 *     the row; a resting order does not; and an order type the server
 *     never sent is never fabricated as "limit".
 *  4. Chart leads its module — the Overview chart block carries no
 *     duplicate "Price history" heading; the context facts the chart
 *     cannot state itself (premium/discount vs appraisal) still render.
 *
 * REA grounding note (recorded per the task brief): the Robinhood APK
 * class-inventory search fails engine-side (JADX duplicated-inventory
 * error) and the Coinbase 14.42.24 feature package is obfuscated, so the
 * instrument grammar here follows the repo's own registered contracts
 * (Design.md top-of-book-strip / asset-dossier-sheet) plus the previously
 * recorded Coinbase amount-formatting evidence (p022c9.b.c → NumberFormat)
 * rather than freshly decompiled view-models.
 *
 * Translation harness: useAppTranslation is mocked against the real en
 * catalogue with i18next defaultValue semantics, so keys that exist render
 * catalogue copy and keys introduced with defaultValue render the default.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { MarketCoOwnAsset, MarketHistoryItem } from '../services/marketApi';

// ── Translation harness: en catalogue + defaultValue fallback ──
const i18nHarness = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const en = require('../i18n/locales/en.json');
  const roots: Record<string, any> = {
    coOwn: en.coOwn,
    common: en.common,
    listing: en.listing,
  };
  function resolve(ns: string, key: string, options?: Record<string, unknown>): string {
    let target: any;
    let path = key;
    if (key.includes(':')) {
      const [nsPart, ...rest] = key.split(':');
      path = rest.join(':');
      target = roots[nsPart];
    } else {
      target = roots[ns];
    }
    let value: unknown = path.split('.').reduce((acc: any, k: string) => {
      return acc && typeof acc === 'object' ? acc[k] : undefined;
    }, target);
    if (typeof value !== 'string') value = options?.defaultValue;
    if (typeof value !== 'string') return key;
    if (options) {
      return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => {
        const v = (options as Record<string, unknown>)[name];
        return v != null ? String(v) : `{{${name}}}`;
      });
    }
    return value;
  }
  return { resolve };
});

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: (ns: string) => ({
    t: (key: string, options?: Record<string, unknown>) =>
      i18nHarness.resolve(ns, key, options),
    i18n: { language: 'en' },
  }),
}));

// ── Theme mock — full financial palette incl. the tone roles the dock
// states are asserted against. ──
const mockColors = vi.hoisted(() => ({
  background: '#ffffff',
  surface: '#f5f5f5',
  surfaceElevated: '#ffffff',
  surfaceAlt: '#f0f0f0',
  textPrimary: '#000000',
  textSecondary: '#666666',
  textMuted: '#999999',
  textInverse: '#ffffff',
  border: '#e0e0e0',
  borderSubtle: '#f0f0f0',
  brand: '#111111',
  brandSubtle: '#eeeeee',
  success: '#215634',
  successSubtle: '#e7f2ea',
  successText: '#215634',
  warning: '#ffc765',
  warningSubtle: '#fff6e5',
  warningText: '#8a5a00',
  danger: '#9b0202',
  dangerText: '#9b0202',
  coownUp: '#1C5631',
  coownDown: '#5F1616',
  coownUpSubtle: '#e7f2ea',
  coownUpBorder: '#bfe3cd',
  coownDownSubtle: '#fdeaea',
  coownDownBorder: '#eccaca',
}));

vi.mock('../theme/ThemeContext', () => {
  const React = require('react');
  const ctx = {
    themePreference: 'light' as const,
    resolvedTheme: 'light' as const,
    colors: mockColors,
    isDark: false,
    setThemePreference: () => {},
  };
  return {
    ThemeProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement('ThemeProvider', null, children),
    useAppTheme: () => ctx,
  };
});

// ── CommerceDetailStateDock stub: the dock decision tree under test is
// AssetDetailDock's prop selection, so the shared renderer is replaced with
// a host that surfaces every slot the assertions read (badge, notice,
// value, primary action). ──
vi.mock('../components/commerce/detail/CommerceDetailStateDock', () => {
  const React = require('react');
  return {
    CommerceDetailStateDock: (props: any) =>
      React.createElement(
        'StateDockStub',
        null,
        props.stateBadge ?? null,
        props.subtitle != null ? props.subtitle : null,
        props.value != null ? props.value : null,
        props.valueLabel != null ? props.valueLabel : null,
        props.notice ?? null,
        props.primaryAction
          ? React.createElement(
              'PrimaryActionStub',
              { onPress: props.primaryAction.onPress, label: props.primaryAction.label },
              props.primaryAction.label,
            )
          : null,
      ),
  };
});

// ── AppIcon host stub (mirrors the financial-readability harness). ──
vi.mock('../components/common/AppIcon', () => {
  const React = require('react');
  return {
    AppIcon: (props: Record<string, unknown>) => React.createElement('AppIcon', props),
  };
});

// ── coown barrel stub: the sections import the order book / depth chart /
// candle chart through the barrel, which transitively pulls Skia. ──
vi.mock('../components/coown', () => {
  const React = require('react');
  const stub = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props);
  return {
    CoOwnOrderBook: stub('CoOwnOrderBookStub'),
    CoOwnDepthChart: stub('CoOwnDepthChartStub'),
    CoOwnCandleChart: stub('CoOwnCandleChartStub'),
  };
});

// ── commerce/detail barrel stub (native-chained module cut). ──
vi.mock('../components/commerce/detail', () => {
  const React = require('react');
  return {
    CommerceDetailSection: ({ label, children }: { label?: string; children?: React.ReactNode }) =>
      React.createElement('View', null, label, children),
    CommerceDetailUnavailableInline: ({ title, body }: { title?: string; body?: string }) =>
      React.createElement('View', null, title, body),
    CommerceDetailDisclosureRow: ({ label, onPress }: { label?: string; onPress?: () => void }) =>
      React.createElement('Pressable', { onPress, accessibilityRole: 'button' }, label),
    CommerceDetailMetricRow: ({ label, value }: { label?: string; value?: React.ReactNode }) =>
      React.createElement('View', null, label, value),
  };
});

// ── marketApi stub: both fetchers the sections call at runtime. ──
const listCoOwnExecutions = vi.fn();
const fetchCoOwnPriceHistory = vi.fn();
vi.mock('../services/marketApi', () => ({
  listCoOwnExecutions: (...args: unknown[]) => listCoOwnExecutions(...args),
  fetchCoOwnPriceHistory: (...args: unknown[]) => fetchCoOwnPriceHistory(...args),
}));

import { AssetDetailDock } from '../components/coown/asset-detail/AssetDetailDock';
import { AssetMarketSection } from '../components/coown/asset-detail/AssetMarketSection';
import { AssetOverviewSection } from '../components/coown/asset-detail/AssetOverviewSection';

// ── Render helpers (same pattern as the coown suites) ──
function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

function findTextInstances(node: TestRenderer.ReactTestInstance | string | null): string[] {
  const out: string[] = [];
  const walk = (n: TestRenderer.ReactTestInstance | string | null) => {
    if (typeof n === 'string') { out.push(n); return; }
    if (!n) return;
    const kids = n.children;
    if (Array.isArray(kids)) for (const c of kids) walk(c as TestRenderer.ReactTestInstance);
  };
  walk(node);
  return out;
}

function getAllText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return findTextInstances(renderer.root);
}

function hasText(renderer: TestRenderer.ReactTestRenderer, text: string): boolean {
  return getAllText(renderer).some((t) => t.includes(text));
}

/** True when the node's style (array or object) carries the given color. */
function styleHasColor(node: TestRenderer.ReactTestInstance, color: string): boolean {
  const style = node.props.style;
  const entries = Array.isArray(style) ? style : [style];
  return entries.some(
    (entry) => entry && typeof entry === 'object' && (entry as { color?: unknown }).color === color,
  );
}

function makeAsset(overrides: Partial<MarketCoOwnAsset> = {}): MarketCoOwnAsset {
  return {
    id: 'asset-1',
    listingId: 'listing-1',
    issuerId: 'issuer-1',
    title: 'Fractional Vault Asset',
    imageUrl: null,
    totalUnits: 1000,
    availableUnits: 400,
    unitPriceGbp: 10,
    unitPriceStable: 10,
    settlementMode: 'ONEZE',
    issuerJurisdiction: null,
    marketMovePct24h: null,
    holders: 12,
    volume24hGbp: null,
    isOpen: true,
    conditionGrade: null,
    legalVehicleName: null,
    marketSnapshot: null,
    issuer: null,
    issuerVerification: null,
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-07T09:00:00Z',
    ...overrides,
  } as MarketCoOwnAsset;
}

const noop = () => {};

// Default tradable dock props (state 7). Individual tests override one
// precondition at a time to reach the state under assertion.
function dockProps(overrides: Record<string, unknown> = {}) {
  return {
    isIssuer: false,
    isHolder: false,
    isInitialOffering: false,
    assetIsOpen: true,
    holdingsError: false,
    yourUnits: 0,
    orderBookError: false,
    reconciliationActive: false,
    hasIncompleteRights: false,
    availableUnits: 400,
    priceLabel: 'Last trade',
    priceValue: '£10.00',
    showProtectionStrip: false,
    onRetryHoldings: noop,
    onRetryOrderBook: noop,
    onOpenSheet: noop,
    onNavigateOrderHistory: noop,
    onTradePress: noop,
    ...overrides,
  };
}

beforeEach(() => {
  listCoOwnExecutions.mockReset();
  fetchCoOwnPriceHistory.mockReset();
  listCoOwnExecutions.mockResolvedValue({ items: [] });
  fetchCoOwnPriceHistory.mockResolvedValue({ candles: [] });
});

// ═══════════════════════════════════════════════════════════════════
// 1. Fee stated before commit
// ═══════════════════════════════════════════════════════════════════
describe('AssetDetailDock — fee stated before commit', () => {
  it('names the trading fee above the commit action in the tradable state', () => {
    const renderer = renderTree(React.createElement(AssetDetailDock, dockProps({
      feeDisclosure: { text: '1% trading fee · Full schedule', onPress: noop },
    })));
    expect(hasText(renderer, '1% trading fee · Full schedule')).toBe(true);
    // The fee line is a labelled button next to the commit action.
    const feeButton = renderer.root.findAll(
      (n) => n.props.accessibilityRole === 'button'
        && typeof n.props.accessibilityLabel === 'string'
        && n.props.accessibilityLabel.includes('trading fee'),
    )[0];
    expect(feeButton).toBeDefined();
  });

  it('opens the fee disclosure through the provided handler', () => {
    const onPress = vi.fn();
    const renderer = renderTree(React.createElement(AssetDetailDock, dockProps({
      feeDisclosure: { text: '1% trading fee · Full schedule', onPress },
    })));
    const feeButton = renderer.root.findAll(
      (n) => n.props.accessibilityRole === 'button'
        && typeof n.props.accessibilityLabel === 'string'
        && n.props.accessibilityLabel.includes('trading fee'),
    )[0];
    act(() => { feeButton.props.onPress(); });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('omits the fee line when no fee is published (fail-closed)', () => {
    const renderer = renderTree(React.createElement(AssetDetailDock, dockProps({
      feeDisclosure: null,
    })));
    expect(hasText(renderer, 'trading fee')).toBe(false);
  });

  it('keeps the fee line off blocked states — no commit, no fee prompt', () => {
    // State 1 (position unavailable) blocks the commit; the dock must not
    // add a fee affordance to a state that cannot commit.
    const renderer = renderTree(React.createElement(AssetDetailDock, dockProps({
      holdingsError: true,
      feeDisclosure: { text: '1% trading fee · Full schedule', onPress: noop },
    })));
    expect(hasText(renderer, 'trading fee')).toBe(false);
    expect(hasText(renderer, 'Position unavailable')).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════
// 2. Lifecycle states visually distinct
// ═══════════════════════════════════════════════════════════════════
describe('AssetDetailDock — lifecycle state tones', () => {
  function badgeNode(renderer: TestRenderer.ReactTestRenderer, label: string) {
    return renderer.root.findAll((n) => {
      if ((n.type as unknown as string) !== 'Text') return false;
      const kids: unknown[] = [];
      const walk = (node: TestRenderer.ReactTestInstance | string | null) => {
        if (typeof node === 'string') { kids.push(node); return; }
        if (!node) return;
        if (Array.isArray(node.children)) for (const c of node.children) walk(c as TestRenderer.ReactTestInstance);
      };
      walk(n);
      return kids.join('').includes(label);
    })[0];
  }

  it('gives blocked attention states the warning tone', () => {
    const renderer = renderTree(React.createElement(AssetDetailDock, dockProps({
      holdingsError: true,
    })));
    const badge = badgeNode(renderer, 'Position unavailable');
    expect(badge).toBeDefined();
    expect(styleHasColor(badge, mockColors.warningText)).toBe(true);
  });

  it('gives the unverifiable-market state the warning tone', () => {
    const renderer = renderTree(React.createElement(AssetDetailDock, dockProps({
      orderBookError: true,
    })));
    const badge = badgeNode(renderer, 'Market unavailable');
    expect(badge).toBeDefined();
    expect(styleHasColor(badge, mockColors.warningText)).toBe(true);
  });

  it('keeps legitimate paused states neutral — tone is not alarm', () => {
    const renderer = renderTree(React.createElement(AssetDetailDock, dockProps({
      assetIsOpen: false,
    })));
    const badge = badgeNode(renderer, 'Trading paused');
    expect(badge).toBeDefined();
    expect(styleHasColor(badge, mockColors.textSecondary)).toBe(true);
    expect(styleHasColor(badge, mockColors.warningText)).toBe(false);
  });

  it('attention and paused tones are distinct from each other', () => {
    const attention = renderTree(React.createElement(AssetDetailDock, dockProps({
      holdingsError: true,
    })));
    const paused = renderTree(React.createElement(AssetDetailDock, dockProps({
      assetIsOpen: false,
    })));
    const attentionBadge = badgeNode(attention, 'Position unavailable');
    const pausedBadge = badgeNode(paused, 'Trading paused');
    expect(
      styleHasColor(attentionBadge, mockColors.warningText),
      'attention state carries warning',
    ).toBe(true);
    expect(
      styleHasColor(pausedBadge, mockColors.warningText),
      'paused state does not carry warning',
    ).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════
// 3. Order lifecycle stated honestly
// ═══════════════════════════════════════════════════════════════════
describe('AssetMarketSection — open order lifecycle states', () => {
  function makeOpenOrder(overrides: Partial<MarketHistoryItem> = {}): MarketHistoryItem {
    return {
      id: 'hist-1',
      channel: 'co-own',
      action: 'buy-units',
      referenceId: 'asset-1',
      amountGbp: 100,
      units: 10,
      filledUnits: 0,
      remainingUnits: 10,
      unitPriceGbp: 10,
      feeGbp: 1.5,
      status: 'open',
      orderType: 'limit',
      note: null,
      timestamp: '2026-09-07T10:00:00Z',
      orderId: 42,
      ...overrides,
    } as MarketHistoryItem;
  }

  function renderMarket(overrides: Record<string, unknown> = {}) {
    return renderTree(React.createElement(AssetMarketSection, {
      asset: makeAsset(),
      orderBook: null,
      orderBookStreaming: false,
      orderBookError: false,
      onRetryOrderBook: noop,
      bestBid: null,
      bestAsk: null,
      spreadGbp: null,
      depthStatusLabel: 'Live depth',
      reconciliationActive: false,
      isOffline: false,
      onOpenPriceAlert: noop,
      onSelectOrderBookLevel: noop,
      lifecycleState: 'secondaryTrading',
      ...overrides,
    }));
  }

  it('states the partially-filled lifecycle explicitly', async () => {
    const renderer = renderMarket({
      yourOpenOrders: [makeOpenOrder({ status: 'partially_filled', filledUnits: 7, remainingUnits: 3, units: 10 })],
    });
    await act(async () => {});
    expect(hasText(renderer, 'Partial fill')).toBe(true);
    expect(getAllText(renderer).join('')).toContain('3/10u');
  });

  it('does not mark a resting order as partially filled', async () => {
    const renderer = renderMarket({
      yourOpenOrders: [makeOpenOrder({ status: 'open' })],
    });
    await act(async () => {});
    expect(hasText(renderer, 'Partial fill')).toBe(false);
  });

  it('does not fabricate an order type the server did not send', async () => {
    const renderer = renderMarket({
      yourOpenOrders: [makeOpenOrder({ orderType: null })],
    });
    await act(async () => {});
    expect(hasText(renderer, 'Buy')).toBe(true);
    expect(getAllText(renderer).join('')).not.toContain('limit');
  });

  it('still states a limit type the server did send', async () => {
    const renderer = renderMarket({
      yourOpenOrders: [makeOpenOrder({ orderType: 'limit' })],
    });
    await act(async () => {});
    expect(getAllText(renderer).join('')).toContain('Buy · limit');
  });
});

// ═══════════════════════════════════════════════════════════════════
// 4. Chart leads its module — no duplicate heading
// ═══════════════════════════════════════════════════════════════════
describe('AssetOverviewSection — chart leads its module', () => {
  function renderOverview(overrides: Record<string, unknown> = {}) {
    return renderTree(React.createElement(AssetOverviewSection, {
      asset: makeAsset(),
      candleData: [{ t: 1, o: 10, h: 11, l: 9, c: 10, v: 5 }],
      candleRange: '1W',
      onCandleRangeChange: noop,
      chartType: 'line',
      showVolume: false,
      lastExecutionPriceGbp: 10,
      appraisedValuePerUnitGbp: 10,
      referenceVsAppraisalPct: null,
      onOpenDossier: noop,
      lifecycleState: 'secondaryTrading',
      ...overrides,
    }));
  }

  it('does not repeat the chart with a "Price history" section heading', async () => {
    const renderer = renderOverview();
    await act(async () => {});
    // The heading itself is gone; state copy that merely contains the
    // phrase ("Loading price history…") is legitimate context, not the
    // duplicate heading — assert against an exact-match node.
    const exactHeading = getAllText(renderer).some((t) => t.trim() === 'Price history');
    expect(exactHeading).toBe(false);
    // The chart itself still mounts.
    const chartStub = renderer.root.findAll((n) => (n.type as unknown as string) === 'CoOwnCandleChartStub');
    expect(chartStub.length).toBeGreaterThan(0);
  });

  it('keeps the premium/discount context the chart cannot state', async () => {
    const renderer = renderOverview({ referenceVsAppraisalPct: 5 });
    await act(async () => {});
    expect(hasText(renderer, 'premium')).toBe(true);
    expect(hasText(renderer, 'to appraisal')).toBe(true);
  });
});