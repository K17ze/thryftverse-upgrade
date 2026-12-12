import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuctionRulesSheet } from '../components/auction/AuctionRulesSheet';
import { resolveAuctionTermsSurfaceCopy } from '../utils/auctionCopyResolution';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#767676',
      textInverse: '#ffffff',
      border: '#dddddd',
      borderSubtle: '#eeeeee',
      brand: '#111111',
    },
  }),
}));

// The sheet is a bottom sheet: the drawer chrome is not what these tests are about, and rendering the
// real one would test the drawer instead of what it draws.
vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const termsState = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('../components/auction/AuctionBidTermsContext', () => ({
  useAuctionBidTerms: () => termsState.current,
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}` }),
}));

/**
 * A bid-terms read, varied only in the anti-sniping fields the sheet renders. `enabled` is a required
 * field of the contract and the two windows are nullable, so the middle case is a state the API is
 * allowed to return rather than a defensive branch.
 */
function bidTerms(antiSniping: {
  enabled: boolean;
  windowSeconds: number | null;
  extensionSeconds: number | null;
  maxExtensions?: number | null;
}) {
  return {
    ok: true,
    auction: {
      id: 'auction-1',
      lifecycle: { state: 'live', canBid: true, canWatch: true },
      status: 'live',
      startsAt: '2026-11-01T10:00:00Z',
      endsAt: '2026-11-02T10:00:00Z',
      currentBidGbp: 40,
      minIncrementGbp: 2,
      minimumNextBidGbp: 42,
      bidCount: 3,
    },
    viewerRole: 'bidder',
    reserve: { priceGbp: null, met: false, status: 'not_met' },
    antiSniping: {
      enabled: antiSniping.enabled,
      windowSeconds: antiSniping.windowSeconds,
      extensionSeconds: antiSniping.extensionSeconds,
      maxExtensions: antiSniping.maxExtensions ?? null,
      extensionsUsed: 0,
    },
    retraction: {
      closeWindowHours: 24,
      recentBidMinutes: 10,
      allowedReasons: [],
      canRetract: false,
      retractionWindowEndsAt: null,
    },
  };
}

function renderSheet() {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<AuctionRulesSheet visible onDismiss={vi.fn()} />);
  });
  return { rendered: JSON.stringify(renderer.toJSON()), unmount: () => act(() => renderer.unmount()) };
}

describe('the auction rules sheet', () => {
  beforeEach(() => {
    termsState.current = null;
  });

  it('is called the same thing as the row that opens it', () => {
    const { rendered, unmount } = renderSheet();
    // The detail’s disclosure row resolves its accessible name from the same entry the sheet renders as
    // its own heading. A control and its destination cannot be spelled two different ways.
    expect(rendered).toContain(resolveAuctionTermsSurfaceCopy().rulesLabel);
    unmount();
  });

  it('states a declared window exactly as it was declared', () => {
    termsState.current = bidTerms({ enabled: true, windowSeconds: 3600, extensionSeconds: 900 });
    const { rendered, unmount } = renderSheet();
    // 3600s is a one-hour window, not “1h 0m”: a policy window carries one unit, because the second unit
    // would claim a minute nobody measured.
    expect(rendered).toContain('a bid in the last 1h adds 15m to the close');
    expect(rendered).not.toContain('1h 0m');
    expect(rendered).not.toContain('Extended bidding is off');
    unmount();
  });

  it('does not call a policy that is on “off” because a number is missing', () => {
    termsState.current = bidTerms({ enabled: true, windowSeconds: null, extensionSeconds: null });
    const { rendered, unmount } = renderSheet();
    expect(rendered).toContain('Extended bidding is on');
    expect(rendered).not.toContain('Extended bidding is off');
    // Naming the policy without inventing the window it applies to.
    expect(rendered).not.toContain('adds');
    unmount();
  });

  it('says the close does not move when the lot actually says so', () => {
    termsState.current = bidTerms({ enabled: false, windowSeconds: 3600, extensionSeconds: 900 });
    const { rendered, unmount } = renderSheet();
    expect(rendered).toContain('Extended bidding is off');
    expect(rendered).not.toContain('Extended bidding is on');
    unmount();
  });
});
