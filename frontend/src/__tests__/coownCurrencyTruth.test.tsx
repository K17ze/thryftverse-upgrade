/**
 * Wave 10 — co-own currency-truth cluster.
 *
 * The audit finding: the co-own read model stores GBP (unit_price_gbp,
 * appraisal_value_gbp, custody_coverage_gbp, per_unit_gbp_minor, …), but a
 * family of surfaces wrote those figures with the 1ZE suffix — position
 * value, P&L, cost basis, distributions, the supply-sheet unit price, the
 * dossier appraisal, the price-chart footer, the leaderboard row, the value
 * strip. And the distribution status was tested as a raw string in two
 * places, reading a phantom 'paid' synonym as settled and letting unknown
 * statuses fall through to a guessed state.
 *
 * These tests pin the repair at the level the defect lived at:
 *  1. The view-model helpers — the canonical status vocabulary
 *     (packages/domain/coownDistributionLedger, the database's own CHECK set)
 *     and the corporate-action amount label.
 *  2. Render-level pairing — a GBP-backed column renders with the GBP
 *     formatter (£), a missing value renders the honest unavailable wording
 *     and no unit at all, and nothing in the repaired trees says 1ZE.
 *  3. The distribution vocabulary — known statuses render their canonical
 *     word; a status the product cannot name renders Unavailable and never
 *     Settled/Paid; the calendar mapping never guesses settled.
 *
 * Conventions follow coownFinancialReadability.test.tsx /
 * coownDistributionDepth.test.tsx (RN surface from setup.ts, theme +
 * commerce-barrel mocks, i18n side-effect import for real copy).
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// Side-effect import: initializes i18next so namespaced copy resolves when
// these components render outside the app bootstrap (same convention as
// DistributionHistoryScreen and the distribution-depth suite).
import '../i18n/i18n';

// ── Theme mock — the financial palette the repaired rows read. ──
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
  commerceTrust: '#215634',
  commerceTrustSubtle: '#e7f2ea',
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

// ── commerce/detail barrel mock: passthrough rows that keep the label/value
// text contract (same as the financial-readability suite). ──
vi.mock('../components/commerce/detail', () => {
  const React = require('react');
  return {
    CommerceDetailSection: ({ label, children }: { label?: string; children?: React.ReactNode }) =>
      React.createElement('View', null, label, children),
    CommerceDetailUnavailableInline: ({ title, body }: { title?: string; body?: string }) =>
      React.createElement('View', null, title, body),
    CommerceDetailDisclosureRow: ({ label, onPress }: { label?: string; onPress?: () => void }) =>
      React.createElement('Pressable', { onPress, accessibilityRole: 'button' }, label),
    CommerceDetailMetricRow: ({ label, value, subLabel, trailing }: {
      label?: string;
      value?: React.ReactNode;
      subLabel?: string;
      trailing?: React.ReactNode;
    }) => React.createElement('View', null, label, value, subLabel ?? null, trailing ?? null),
    CommerceDetailIdentity: ({ title }: { title?: string }) =>
      React.createElement('View', null, title),
    CommerceDetailSellerRow: ({ name }: { name?: string }) =>
      React.createElement('View', null, name),
    CommerceDetailStateDock: () => null,
  };
});

// ── co-own barrel mock: the sheet bodies the detail surfaces import from
// '../'. CoOwnSupplySheet captures the unit-price label the caller bound;
// CoOwnAssetDossier is the real component (light imports) so the appraisal
// and coverage rows render for real. ──
const capturedSupplySheet = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('../components/coown', async () => {
  const React = await import('react');
  const stub = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props);
  return {
    CoOwnCorporateActionRow: stub('CoOwnCorporateActionRow'),
    CoOwnFirstTradeGuide: stub('CoOwnFirstTradeGuide'),
    CoOwnRightsSheet: stub('CoOwnRightsSheet'),
    CoOwnRiskDisclosure: stub('CoOwnRiskDisclosure'),
    CoOwnSupplySheet: (props: Record<string, unknown>) => {
      capturedSupplySheet.current = props;
      return React.createElement('CoOwnSupplySheetCapture', null, String(props.unitPriceLabel ?? ''));
    },
    CoOwnOverflowSheet: stub('CoOwnOverflowSheet'),
    CoOwnPriceAlertForm: stub('CoOwnPriceAlertForm'),
    CoOwnAssetDossier: (await import('../components/coown/CoOwnAssetDossier')).CoOwnAssetDossier,
    CoOwnLeaderboardSkeleton: () => null,
    CoOwnStateCanvas: ({ title, subtitle }: { title?: string; subtitle?: string }) =>
      React.createElement('View', null, title, subtitle),
    CoOwnOfflineBanner: () => null,
  };
});

vi.mock('../components/coown/CoOwnDripToggle', () => ({ CoOwnDripToggle: () => null }));
vi.mock('../components/coown/CoOwnAssetProspectus', () => ({ CoOwnAssetProspectus: () => null }));
vi.mock('../components/BottomSheet', () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
  BottomSheet: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../components/product', () => ({ FullscreenMediaViewer: () => null }));
vi.mock('../components/ui/SaveToCollectionModal', () => ({ SaveToCollectionModal: () => null }));
vi.mock('../components/ShareSheet', () => ({ ShareSheet: () => null }));
vi.mock('../components/common/AppIcon', () => {
  const React = require('react');
  return { AppIcon: (props: Record<string, unknown>) => React.createElement('AppIcon', props) };
});
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/charts/Sparkline', () => ({ Sparkline: () => null }));
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return { AnimatedPressable: ({ children }: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, children) };
});
vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children }: { children: React.ReactNode }) => children,
  FlagshipHeader: () => null,
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ patterns: { refresh: vi.fn() }, medium: vi.fn(), success: vi.fn(), light: vi.fn() }),
}));
// Stable identities matter here: the leaderboard's load callback is keyed on
// `show`, so a fresh fn per render would re-run the fetch effect forever.
const toastShow = vi.hoisted(() => vi.fn());
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: toastShow }) }));
vi.mock('../lib/apiClient', () => ({ parseApiError: vi.fn((err: unknown) => ({ message: String(err) })) }));
vi.mock('../services/marketApi', () => ({
  listCoOwnAssetsPage: vi.fn(),
  // The price chart's execution fetch. Default: no history — the suite that
  // renders the chart overrides this with settled executions.
  listCoOwnExecutions: vi.fn(async () => ({
    ok: true as const,
    serverTimestamp: '2026-12-13T00:00:00Z',
    items: [] as unknown[],
  })),
}));
vi.mock('../../../packages/domain/coownScreener', () => ({
  collectCoOwnScreenerPages: vi.fn(async () => ({
    assets: [
      {
        id: 'asset-lb-1',
        title: 'Fractional Vault Asset',
        imageUrl: null,
        totalUnits: 100,
        availableUnits: 40,
        unitPriceGbp: 85,
        holders: 12,
        isOpen: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-09-01T00:00:00Z',
        marketMovePct24h: null,
        // Null keeps the 'All markets' volume metric at its '—' state, so the
        // only converted figure in the tree is the row's display-currency line
        // — the one this test is about.
        volume24hGbp: null,
      },
    ],
    windowMetrics: { items: [] },
  })),
}));

// The leaderboard reads the reader's display currency from context. The test
// drives it directly so the converted line's presence/absence is the only
// variable.
const leaderCurrency = vi.hoisted(() => ({ current: 'GBP' as string }));
const stableFormattedPrice = vi.hoisted(() => ({
  formatFromFiat: (value: number) => `conv:${value}`,
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    ...stableFormattedPrice,
    currencyCode: leaderCurrency.current,
    currencySymbol: '£',
    displayMode: 'fiat',
    fxRates: {},
  }),
}));

import { AssetOwnershipSection } from '../components/coown/asset-detail/AssetOwnershipSection';
import { AssetDetailModals } from '../components/coown/asset-detail/AssetDetailModals';
import { CoOwnValueStrip } from '../components/coown/CoOwnValueStrip';
import { CoOwnPriceChart } from '../components/coown/CoOwnPriceChart';
import { CoOwnDistributionCalendar } from '../components/coown/CoOwnDistributionCalendar';
import AssetLeaderboardScreen from '../screens/AssetLeaderboardScreen';
import {
  distributionStatusLabelKey,
  mapDistributionStatusForCalendar,
} from '../components/coown/asset-detail/distributionStatusDisplay';
import { corporateActionAmountLabel } from '../components/coown/asset-detail/corporateActionHelpers';
import { listCoOwnExecutions } from '../services/marketApi';
import type { CoOwnDistribution, MarketCoOwnAsset } from '../services/marketApi';

// ── Render helpers (same pattern as the existing coown suites) ──
function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

function findTextInstances(node: TestRenderer.ReactTestInstance | string | null): string[] {
  if (typeof node === 'string') return [node];
  if (!node) return [];
  const instances: string[] = [];
  const children = node.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      if (typeof child === 'string') instances.push(child);
      else if (child && typeof child === 'object')
        instances.push(...findTextInstances(child as TestRenderer.ReactTestInstance));
    }
  }
  return instances;
}

function getAllText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return findTextInstances(renderer.root);
}

function hasText(renderer: TestRenderer.ReactTestRenderer, text: string): boolean {
  return getAllText(renderer).some((t) => t.includes(text));
}

/** Flatten a Text node's style prop into the objects that carry colours. */
function styleObjects(node: TestRenderer.ReactTestInstance): Record<string, unknown>[] {
  const style = node.props.style;
  const list = Array.isArray(style) ? style : [style];
  return list.filter((entry) => entry && typeof entry === 'object') as Record<string, unknown>[];
}

const noop = () => {};

function makeDistribution(status: string): CoOwnDistribution {
  return {
    id: 'dist-1',
    assetId: 'asset-1',
    amountGbpMinor: 25000,
    unitsAtRecord: 100,
    perUnitGbpMinor: 250,
    distributionType: 'revenue_share',
    status,
    reference: null,
    createdAt: '2026-09-01T00:00:00Z',
    settledAt: '2026-09-10T00:00:00Z',
  };
}

function renderOwnership(overrides: Record<string, unknown> = {}) {
  return renderTree(React.createElement(AssetOwnershipSection, {
    isHolder: true,
    yourUnits: 5,
    viewerPct: 0.5,
    positionValueGbp: 1234.5,
    avgEntryPriceGbp: 10,
    unrealizedPnlGbp: 100,
    unrealizedPnlPct: null,
    yourSegmentPct: 0.5,
    otherHoldersSegmentPct: 0.2,
    availableSegmentPct: 0.3,
    availableUnits: 50,
    totalUnits: 100,
    onOpenRights: noop,
    lastDistribution: makeDistribution('settled'),
    lastDistributionAmount: 250,
    lastDistributionDate: '10 Sep 2026',
    lastDistributionPerUnit: 2.5,
    onNavigateToDistributionHistory: noop,
    corporateActions: null,
    onNavigateToCorporateAction: noop,
    onOpenBuyout: noop,
    ...overrides,
  }));
}

// ═══════════════════════════════════════════════════════════════════
// A. View-model helpers — the canonical distribution vocabulary
// ═══════════════════════════════════════════════════════════════════
describe('distribution status vocabulary (view model)', () => {
  it('maps every canonical status to an existing label key', () => {
    expect(distributionStatusLabelKey('settled')).toBe('ownership.distStatus.settled');
    expect(distributionStatusLabelKey('scheduled')).toBe('ownership.distStatus.scheduled');
    expect(distributionStatusLabelKey('pending')).toBe('ownership.distStatus.pending');
    expect(distributionStatusLabelKey('reversed')).toBe('distributions.summary.reversed');
    expect(distributionStatusLabelKey('reinvested')).toBe('distributions.statuses.reinvested');
    expect(distributionStatusLabelKey('reinvest_failed')).toBe('distributions.statuses.reinvestFailed');
    expect(distributionStatusLabelKey('retained_cash')).toBe('distributions.statuses.retainedCash');
  });

  it('normalises case and padding the way the ledger module does', () => {
    expect(distributionStatusLabelKey(' SETTLED ')).toBe('ownership.distStatus.settled');
  });

  it('returns null for a status outside the canonical set — including the phantom paid synonym', () => {
    // 'paid' is not in the database's CHECK set (migration 279). The old raw
    // test read it as settled; the vocabulary must refuse to name it.
    expect(distributionStatusLabelKey('paid')).toBeNull();
    expect(distributionStatusLabelKey('processed')).toBeNull();
    expect(distributionStatusLabelKey('')).toBeNull();
    expect(distributionStatusLabelKey(undefined)).toBeNull();
    expect(distributionStatusLabelKey(null)).toBeNull();
  });

  it('maps the calendar union directly and never guesses settled for an unknown row', () => {
    expect(mapDistributionStatusForCalendar('scheduled')).toBe('scheduled');
    expect(mapDistributionStatusForCalendar('pending')).toBe('pending');
    expect(mapDistributionStatusForCalendar('settled')).toBe('settled');
    expect(mapDistributionStatusForCalendar('reversed')).toBe('reversed');
    // A completed payout that settled as units — the backend's income ledger
    // counts it as received.
    expect(mapDistributionStatusForCalendar('reinvested')).toBe('settled');
    // The terminal dead-lettered rows state their own canonical statuses. They
    // used to fold into 'pending', which implied payment was forthcoming for
    // money that was never going to be paid as a distribution — a failed
    // reinvestment leg or a skipped leg retained as cash. The calendar's status
    // union now carries them so the badge says the true word.
    expect(mapDistributionStatusForCalendar('reinvest_failed')).toBe('reinvest_failed');
    expect(mapDistributionStatusForCalendar('retained_cash')).toBe('retained_cash');
    // Declared but not credited, the legacy synonym, and anything the product
    // cannot name: the documented fail-closed choice — pending wording, never
    // a settled/paid claim.
    expect(mapDistributionStatusForCalendar('paid')).toBe('pending');
    expect(mapDistributionStatusForCalendar('something_new')).toBe('pending');
  });
});

describe('corporate action amount label (view model)', () => {
  it('writes the per-unit value in GBP — the column stores GBP minor units', () => {
    const label = corporateActionAmountLabel({
      id: 'ca-1', assetId: 'asset-1', actionType: 'distribution',
      title: 'Revenue share', description: null,
      perUnitValueGbpMinor: 1240, status: 'executed',
      recordDate: null, exDate: null, payableDate: null,
      votingDeadline: null, createdAt: '2026-09-01T00:00:00Z',
    } as never);
    expect(label).toBe('+£12.40');
    expect(label).not.toContain('1ZE');
  });

  it('keeps the sign and fails closed when the column is absent', () => {
    const negative = corporateActionAmountLabel({
      perUnitValueGbpMinor: -50,
    } as never);
    expect(negative).toContain('£0.50');
    expect(negative).toMatch(/[-−]/);
    expect(corporateActionAmountLabel({ perUnitValueGbpMinor: null } as never)).toBeUndefined();
  });
});

// ═══════════════════════════════════════════════════════════════════
// B. AssetOwnershipSection — GBP figures and the distribution chip
// ═══════════════════════════════════════════════════════════════════
describe('AssetOwnershipSection — money figures bind to the GBP columns', () => {
  it('renders position value, P&L, cost basis and distributions in £, never 1ZE', () => {
    const renderer = renderOwnership({
      realizedPnlGbp: -25,
      activeBuyoutOfferPriceGbp: 90,
    });
    // The P&L badge draws its sign and its amount as two text children, so
    // the joined stream (no separator) is what carries the signed figure.
    const all = getAllText(renderer).join('');
    // Position hero (unit_price_gbp-derived mark × units).
    expect(all).toContain('£1,234.50');
    // Unrealised P&L badge — signed, GBP.
    expect(all).toContain('+£100.00');
    // Cost basis — avg entry (GBP) × units.
    expect(all).toContain('£50.00');
    // Realised P&L — holdings contract GBP column.
    expect(all).toContain('−£25.00');
    // Buyout offer — activeBuyoutOffer.priceGbp.
    expect(all).toContain('£90.00');
    // Distributions — per_unit_gbp_minor / amount_gbp_minor are GBP minor units.
    expect(all).toContain('£2.50 per unit');
    expect(all).toContain('£250.00 total distribution');
    // The defect this wave repairs: none of these sterling figures may carry
    // the 1ZE suffix.
    expect(all).not.toContain('1ZE');
  });

  it('renders the next scheduled per-unit distribution in GBP', () => {
    const renderer = renderOwnership({
      distributionCalendarEntries: [
        {
          id: 'cal-1',
          date: '2026-12-20T00:00:00Z',
          perUnitGbp: 1.75,
          totalPoolGbp: 175,
          status: 'scheduled',
          payableDate: '2026-12-20T00:00:00Z',
        },
      ],
    });
    expect(hasText(renderer, '£1.75 per unit')).toBe(true);
    expect(getAllText(renderer).join(' ')).not.toContain('1ZE');
  });

  it('fails closed: a missing figure renders the unavailable wording and no unit', () => {
    const renderer = renderOwnership({
      positionValueGbp: null,
      avgEntryPriceGbp: null,
      unrealizedPnlGbp: null,
      lastDistributionPerUnit: null,
      lastDistributionAmount: null,
    });
    const all = getAllText(renderer).join(' ');
    expect(hasText(renderer, 'Value unavailable')).toBe(true);
    expect(hasText(renderer, 'Unavailable')).toBe(true);
    expect(hasText(renderer, 'Amount unavailable')).toBe(true);
    // No guessed figure and no unit of any kind for the missing values.
    expect(all).not.toContain('1ZE');
    expect(all).not.toContain('£');
  });

  it('the settled chip says Settled in the success tone', () => {
    const renderer = renderOwnership({ lastDistribution: makeDistribution('settled') });
    const settledChips = renderer.root.findAll((node) =>
      (node.type as unknown as string) === 'Text'
      && findTextInstances(node).join('') === 'Settled'
      && styleObjects(node).some((style) => style.color === mockColors.successText));
    expect(settledChips.length).toBeGreaterThan(0);
  });

  it('a scheduled distribution says Scheduled and keeps the warning tone', () => {
    const renderer = renderOwnership({ lastDistribution: makeDistribution('scheduled') });
    const all = getAllText(renderer).join(' ');
    expect(hasText(renderer, 'Scheduled')).toBe(true);
    const warningChip = renderer.root.findAll((node) =>
      (node.type as unknown as string) === 'Text'
      && findTextInstances(node).join('') === 'Scheduled'
      && styleObjects(node).some((style) => style.color === mockColors.warningText));
    expect(warningChip.length).toBeGreaterThan(0);
    expect(all).not.toContain('Settled');
  });

  it('canonical DRIP statuses render their own words, not a settled claim', () => {
    const reinvested = renderOwnership({ lastDistribution: makeDistribution('reinvested') });
    expect(hasText(reinvested, 'Reinvested')).toBe(true);
    expect(getAllText(reinvested).join(' ')).not.toContain('Settled');

    const retained = renderOwnership({ lastDistribution: makeDistribution('retained_cash') });
    expect(hasText(retained, 'Retained as cash')).toBe(true);
    expect(getAllText(retained).join(' ')).not.toContain('Settled');
  });

  it('an unknown status renders Unavailable — never Settled or Paid', () => {
    // The legacy 'paid' synonym is outside the database's CHECK set; the old
    // raw test rendered it as Settled. An unknown status must not inherit
    // that claim.
    for (const status of ['paid', 'processed', 'something_new']) {
      const renderer = renderOwnership({ lastDistribution: makeDistribution(status) });
      const all = getAllText(renderer).join(' ');
      expect(hasText(renderer, 'Unavailable')).toBe(true);
      expect(all).not.toContain('Settled');
      expect(all).not.toContain('Paid');
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// C. CoOwnValueStrip — the trade screen's GBP quotes
// ═══════════════════════════════════════════════════════════════════
describe('CoOwnValueStrip — GBP read-model quotes carry the GBP unit', () => {
  it('draws last/bid/ask/spread/NAV with £ and says GBP in the summary', () => {
    const renderer = renderTree(
      React.createElement(CoOwnValueStrip, {
        last: { price: 120, ageSeconds: 3600 },
        bid: { price: 118, size: 3 },
        ask: { price: 122, size: 2 },
        spread: 4,
        nav: { pricePerUnit: 100, valuedAt: 'Valued 12 Oct', method: 'Independent appraisal' },
      }),
    );
    // The cells are GBP (last execution, appraisal per unit — every asset
    // price column in the co-own contract is *_gbp).
    expect(hasText(renderer, '120.00 £')).toBe(true);
    expect(hasText(renderer, '118.00 £')).toBe(true);
    expect(hasText(renderer, '122.00 £')).toBe(true);
    expect(hasText(renderer, '4.00 £')).toBe(true);
    expect(hasText(renderer, '100.00 £')).toBe(true);
    expect(getAllText(renderer).join(' ')).not.toContain('1ZE');

    // The spoken summary names the unit the way the order book's GBP frames
    // do — the valueStrip keys it replaces asserted "1ZE" on a sterling number.
    const summary = renderer.root.findAll(
      (node) => typeof node.props.accessibilityLabel === 'string'
        && (node.props.accessibilityLabel as string).startsWith('Value strip.'),
    )[0];
    const label = summary.props.accessibilityLabel as string;
    expect(label).toContain('Last trade 120.00 GBP');
    expect(label).not.toContain('1ZE');
  });

  it('the no-age last cell also says GBP', () => {
    const renderer = renderTree(
      React.createElement(CoOwnValueStrip, { last: { price: 120, ageSeconds: null } }),
    );
    const summary = renderer.root.findAll(
      (node) => typeof node.props.accessibilityLabel === 'string'
        && (node.props.accessibilityLabel as string).startsWith('Value strip.'),
    )[0];
    expect(summary.props.accessibilityLabel).toContain('Last trade 120.00 GBP');
  });
});

// ═══════════════════════════════════════════════════════════════════
// D. AssetDetailModals — supply-sheet label, dossier appraisal, fees
// ═══════════════════════════════════════════════════════════════════
describe('AssetDetailModals — sheet figures bind to their GBP columns', () => {
  function makeModalAsset(overrides: Record<string, unknown> = {}): MarketCoOwnAsset {
    return {
      id: 'asset-1',
      listingId: 'listing-1',
      issuerId: 'issuer-1',
      title: 'Fractional Vault Asset',
      imageUrl: null,
      totalUnits: 100,
      availableUnits: 40,
      unitPriceGbp: 85,
      settlementMode: 'ONEZE',
      isOpen: true,
      holders: 12,
      volume24hGbp: null,
      marketSnapshot: null,
      issuer: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
      custodianName: 'Vault Co',
      custodyCoverageGbp: 5000,
      appraisalValueGbp: 8500,
      appraisalValuedAt: null,
      appraisalValuer: null,
      feeSchedule: {
        managementFeePct: null,
        performanceFeePct: null,
        platformFeePct: null,
        sourcingFeeGbp: 12.5,
      },
      tradingFeeRate: null,
      rights: null,
      ...overrides,
    } as unknown as MarketCoOwnAsset;
  }

  function renderModals(asset: MarketCoOwnAsset) {
    return renderTree(React.createElement(AssetDetailModals, {
      asset,
      images: [],
      fullscreenIndex: 0,
      onActiveFullscreenIndexChange: noop,
      fullscreenVisible: false,
      guideVisible: false,
      pendingTradeSide: null,
      rightsSheetVisible: false,
      riskDisclosureVisible: false,
      supplySheetVisible: true,
      overflowVisible: false,
      dossierSheetVisible: true,
      prospectusSheetVisible: false,
      priceAlertVisible: false,
      alertTargetPrice: '',
      alertCondition: 'above',
      alertSubmitting: false,
      yourUnits: 5,
      totalUnits: 100,
      availableUnits: 40,
      allocatedPct: 60,
      viewerPct: 5,
      feePct: '1%',
      rightsRows: [],
      isWatched: false,
      social: {
        collectionModalVisible: false,
        closeCollectionPicker: noop,
        shareVisible: false,
        closeShare: noop,
        isLiked: false,
        openShare: noop,
      },
      onCloseSheet: noop,
      onClearPendingTradeSide: noop,
      onGuideComplete: noop,
      onGuideContinueToTrade: noop,
      onToggleFav: noop,
      onToggleWatch: noop,
      onClosePriceAlert: noop,
      onAlertTargetPriceChange: noop,
      onAlertConditionChange: noop,
      onCreatePriceAlert: noop,
      onNavigateOrderHistory: noop,
      onNavigatePriceAlerts: noop,
      onNavigateIssue: noop,
      onOpenDiligence: noop,
      onOpenRiskDisclosure: noop,
    }));
  }

  it('the supply sheet receives the unit price in GBP', () => {
    capturedSupplySheet.current = null;
    renderModals(makeModalAsset());
    expect(capturedSupplySheet.current).not.toBeNull();
    expect(capturedSupplySheet.current!.unitPriceLabel).toBe('£85.00');
    expect(String(capturedSupplySheet.current!.unitPriceLabel)).not.toContain('1ZE');
  });

  it('the dossier renders the appraisal in GBP and the coverage in £', () => {
    const renderer = renderModals(makeModalAsset());
    const all = getAllText(renderer).join(' ');
    // appraisal_value_gbp is GBP major units. The notation changed deliberately:
    // every other surface for this column renders formatCoOwnGbp ('£8,500.00'),
    // while the dossier's CoOwnNumericText currency-code unit drew '8,500.00 GBP'
    // — one column speaking two notations. One column, one notation across
    // surfaces: the £ form now, on the value (and the range, same column).
    expect(hasText(renderer, '£8,500.00')).toBe(true);
    expect(all).not.toContain('8,500.00 GBP');
    // custody_coverage_gbp — GBP.
    expect(hasText(renderer, '£5,000.00')).toBe(true);
    // The sourcing fee column is GBP (sourcing_fee_gbp).
    expect(hasText(renderer, '£12.50')).toBe(true);
    expect(all).not.toContain('1ZE');
  });

  it('a missing appraisal renders no unit at all', () => {
    const renderer = renderModals(makeModalAsset({ appraisalValueGbp: null, custodyCoverageGbp: null }));
    const all = getAllText(renderer).join(' ');
    expect(all).not.toContain('8,500.00');
    expect(all).not.toContain('1ZE');
  });
});

// ═══════════════════════════════════════════════════════════════════
// E. AssetLeaderboardScreen — the row price
// ═══════════════════════════════════════════════════════════════════
describe('AssetLeaderboardScreen — the row price is the stored GBP price', () => {
  async function renderLeaderboard(): Promise<TestRenderer.ReactTestRenderer> {
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(AssetLeaderboardScreen));
    });
    // Let the screener promise chain settle.
    await act(async () => {});
    return renderer!;
  }

  it('writes unit_price_gbp in £ — not with the 1ZE suffix it used to carry', async () => {
    leaderCurrency.current = 'GBP';
    const renderer = await renderLeaderboard();
    const all = getAllText(renderer).join(' ');
    expect(hasText(renderer, '£85.00')).toBe(true);
    expect(all).not.toContain('1ZE');
    // The reader's display currency is the stored currency: the converted
    // line would restate the same figure, so it is not drawn.
    expect(all).not.toContain('conv:');
  });

  it('shows the converted line only when the display currency differs from GBP', async () => {
    leaderCurrency.current = 'USD';
    const renderer = await renderLeaderboard();
    const all = getAllText(renderer).join(' ');
    // The stored price still reads as GBP…
    expect(hasText(renderer, '£85.00')).toBe(true);
    // …and the reader's display currency appears beside it.
    expect(all).toContain('conv:85');
    expect(all).not.toContain('1ZE');
    leaderCurrency.current = 'GBP';
  });
});

// ═══════════════════════════════════════════════════════════════════
// F. CoOwnPriceChart — the screen-reader sentence names the series' currency
// ═══════════════════════════════════════════════════════════════════
describe('CoOwnPriceChart — the a11y summary names GBP, never 1ZE', () => {
  it('the spoken summary opens with the GBP last-trade clause', async () => {
    vi.mocked(listCoOwnExecutions).mockResolvedValue({
      ok: true,
      serverTimestamp: '2026-12-13T00:00:00Z',
      items: [
        { id: 1, assetId: 'asset-1', units: 1, unitPriceGbp: 85, notionalGbp: 85, executedAt: new Date(Date.now() - 7_200_000).toISOString() },
        { id: 2, assetId: 'asset-1', units: 1, unitPriceGbp: 86, notionalGbp: 86, executedAt: new Date(Date.now() - 3_600_000).toISOString() },
      ],
    });
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(CoOwnPriceChart, {
        assetId: 'asset-1',
        unitPriceGbp: 86,
      }));
    });
    // Let the execution fetch settle so the populated tree renders.
    await act(async () => {});
    const summary = renderer!.root.findAll(
      (node) => typeof node.props.accessibilityLabel === 'string'
        && (node.props.accessibilityLabel as string).startsWith('Last trade'),
    )[0];
    expect(summary).toBeDefined();
    const label = summary.props.accessibilityLabel as string;
    // The series is settled executions' unit_price_gbp — the sentence names GBP.
    // The key it used to read (priceChart.summaryOpen) welded "1ZE" into its
    // copy over this same sterling series.
    expect(label).toContain('Last trade 86.00 GBP');
    expect(label).not.toContain('1ZE');
    // The trade-count clause still rides along, drawn as a grouped count.
    expect(label).toContain('2 trades in range');
  });
});

// ═══════════════════════════════════════════════════════════════════
// G. CoOwnDistributionCalendar — dead-lettered rows say what happened
// ═══════════════════════════════════════════════════════════════════
describe('CoOwnDistributionCalendar — terminal statuses state their true word', () => {
  it('renders reinvest_failed and retained_cash with the canonical words, never Pending or Settled', () => {
    const renderer = renderTree(
      React.createElement(CoOwnDistributionCalendar, {
        entries: [
          { id: 'cal-failed', date: '2026-09-20T00:00:00Z', perUnitGbp: 0.5, totalPoolGbp: 500, status: 'reinvest_failed' },
          { id: 'cal-retained', date: '2026-09-21T00:00:00Z', perUnitGbp: 0.5, totalPoolGbp: 500, status: 'retained_cash' },
        ],
      })
    );
    const all = getAllText(renderer).join(' ');
    // The canonical words — the same the ledger rows and the ownership chip
    // render through the catalogue keys.
    expect(hasText(renderer, 'Reinvest failed')).toBe(true);
    expect(hasText(renderer, 'Retained as cash')).toBe(true);
    // The defect this repairs: both rows used to fold into 'pending' and read
    // as payment forthcoming for money that was never going to be paid as a
    // distribution. Neither may claim Settled either.
    expect(all).not.toContain('Pending');
    expect(all).not.toContain('Settled');
    // The row's spoken label carries the same true word.
    const labels = renderer.root.findAll(
      (node) => typeof node.props.accessibilityLabel === 'string',
    ).map((node) => node.props.accessibilityLabel as string);
    expect(labels.some((l) => l.includes('Reinvest failed'))).toBe(true);
    expect(labels.some((l) => l.includes('Retained as cash'))).toBe(true);
  });
});