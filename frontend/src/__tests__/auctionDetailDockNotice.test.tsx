/**
 * The dock's anti-snipe notice — the extension policy rides the dock's
 * designed notice slot, stated beside the commitment action it concerns,
 * and only while the server projects an extension.
 *
 * REA grounding (eBay 6.280.0.4, sha256 799f3f3b…): the bid flow states the
 * extension policy as a sentence beside the bid control
 * (`txn_bid_bidding_extended_notice_minutes`, "Bids placed in the last %1$d
 * minutes reset the time to %2$d minutes"; the item page keeps its own
 * education bullet `vi_pages_extended_bidding_education_bullet_minutes`) —
 * policy stated where the commitment happens, never a coloured urgency
 * ornament. The screen used to float the line above the dock region; the
 * dock now owns it inside its own surface.
 *
 * The shared dock is captured at its prop boundary — this test pins what the
 * auction dock DECIDES to hand the shared shell, not the shell's own
 * rendering (its geometry is covered where it lives).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { AuctionDetailDock } from '../components/auctiondetail/AuctionDetailDock';
import type { AuctionDetailPresentation } from '../hooks/auctiondetail/useAuctionDetailPresentation';
import type { AuctionDetail } from '../services/marketApi';

const captured = vi.hoisted(() => ({ dockProps: null as Record<string, unknown> | null }));

vi.mock('../components/commerce/detail', () => ({
  CommerceDetailStateDock: (props: Record<string, unknown>) => {
    captured.dockProps = props;
    return null;
  },
}));
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { warningText: '#b25000', textPrimary: '#111111' } }),
}));
vi.mock('../i18n/useAppTranslation', () => ({
  // Key-echo translation: the assertion pins WHICH string the dock selects,
  // not the copy that string resolves to in any one locale.
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
}));
vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}` }),
}));
vi.mock('../utils/haptics', () => ({
  haptics: { tap: vi.fn(), press: vi.fn(), selection: vi.fn() },
}));

const auction = {
  id: 'auction-1',
  title: 'Test lot',
  bidCount: 12,
  watcherCount: 3,
  currentBidGbp: 40,
  minimumNextBidGbp: 0,
  buyNowPriceGbp: null,
  buyerProtection: true,
  isWatched: false,
  listingId: 'listing-1',
  endsAt: '2026-11-01T14:00:00Z',
  startsAt: '2026-11-01T12:00:00Z',
} as unknown as AuctionDetail;

const derived = (extensionState: string) => ({
  isTerminal: false,
  isPostEnd: false,
  viewerState: 'outbid',
  isSeller: false,
  isSecondChanceRecipient: false,
  presentation: null,
  isReserveNotMet: false,
  isAwaitingPayment: false,
  isPaymentExpired: false,
  isSecondChanceOffered: false,
  isUpcoming: false,
  isLive: true,
  showBidControls: true,
  stateAction: {
    primary: { type: 'placeBid', label: 'Bid again' },
    secondary: { type: 'none', label: null },
  },
  buyNowAvailable: false,
  auctionFulfilment: null,
  terminalPrimaryText: null,
  terminalEquivalentText: null,
  minimumNextBidLockup: null,
  paymentDeadlineCountdown: null,
  priceText: '£40.00',
  priceEquivalentText: null,
  priceLabel: 'Current bid',
  liveMsToEnd: 7_200_000,
  liveMsToStart: 0,
  auctionMediaItems: [],
  extensionState,
}) as unknown as AuctionDetailPresentation;

const renderDock = (extensionState: string) => {
  captured.dockProps = null;
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <AuctionDetailDock
        auction={auction}
        derived={derived(extensionState)}
        transactions={{
          isSubmittingBid: false,
          isSubmittingPreBid: false,
          watchToggling: false,
          isBuyNowLoading: false,
          isPayLoading: false,
          isAcceptHighestBidLoading: false,
          isAcceptSecondChanceLoading: false,
          isDeclineSecondChanceLoading: false,
          openBidSheet: vi.fn(),
          openPreBidSheet: vi.fn(),
          toggleWatch: vi.fn(),
          openBuyNowSheet: vi.fn(),
          acceptHighestBid: vi.fn(),
          payNow: vi.fn(),
          acceptSecondChance: vi.fn(),
          declineSecondChance: vi.fn(),
        }}
        onOpenSellerActions={vi.fn()}
      />,
    );
  });
  return renderer;
};

describe('auction dock anti-snipe notice', () => {
  it('states the extension policy in the dock notice slot while the server projects one', () => {
    const renderer = renderDock('may_extend');
    const notice = captured.dockProps?.notice as React.ReactElement | undefined;
    expect(notice).toBeDefined();
    // The notice selects the existing risk-terms string — no invented copy.
    expect((notice!.props as { children?: unknown }).children).toBe('auction.finalWindowNotice');
    // The live-bidder dock's own contract is untouched by the notice.
    expect(captured.dockProps?.value).toBe('£40.00');
    const primary = captured.dockProps?.primaryAction as { label?: string } | undefined;
    expect(primary?.label).toBe('Bid again');
    act(() => renderer.unmount());
  });

  it('carries no notice when no extension is projected', () => {
    const renderer = renderDock('none');
    expect(captured.dockProps?.notice).toBeUndefined();
    // The dock still renders the live-bidder contract.
    expect(captured.dockProps?.value).toBe('£40.00');
    act(() => renderer.unmount());
  });
});