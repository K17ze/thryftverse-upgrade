/**
 * The closing band is one answer in both clients.
 *
 * Five places in this client used to decide it by hand: `countdownUrgency`, the detail clock's own
 * `URGENT_MS`/`FINAL_MS` pair (with a comment promising it matched the native bar and the hub tiles),
 * `TileMetadata`'s private `AUCTION_FINAL_MS`, `AuctionCard`'s imported hour, and `MyBidRow`'s local
 * `MIN`/`HOUR`. Six declarations of two numbers, kept in agreement by comments. They agreed except in
 * one case: every one of them compared a duration with `<`, so a negative duration — a lot whose clock
 * had run out while its lifecycle had not caught up — fell into the *final* band and got the loudest
 * treatment on the page.
 *
 * The thresholds and the band names are `packages/domain/auctionStatus.js`'s now, the same authority
 * the app's rails, countdown bar, payment banner and bid ledger read. Which tone or digit grammar a
 * band earns is still each surface's own choice; what they may not do is disagree about which band a
 * clock is in.
 */
import { describe, expect, it } from 'vitest';
import { countdownUrgency, toViewModel } from '@/lib/data/fixtures-auctions';
import type { AuctionMarketItem } from '@/lib/contracts/auction';
import {
  AUCTION_URGENCY_ENDING_SOON_MS,
  AUCTION_URGENCY_FINAL_MINUTES_MS,
  resolveAuctionUrgencyBand,
} from '../../../packages/domain/auctionStatus';

const NOW = Date.parse('2026-09-01T12:00:00.000Z');

const item = (startsAt: string, endsAt: string, serverLifecycle: string): AuctionMarketItem => ({
  id: 'auction_band_gate',
  listingId: 'listing_band_gate',
  sellerId: 'seller_1',
  title: 'Band gate',
  image: '',
  startsAt,
  endsAt,
  startingBid: 10,
  currentBid: 20,
  bidCount: 2,
  serverLifecycle,
});

describe('the closing band is the shared authority\'s', () => {
  const live = (msToEnd: number) =>
    toViewModel(
      item(
        new Date(NOW - 3 * 3_600_000).toISOString(),
        new Date(NOW + msToEnd).toISOString(),
        'live',
      ),
      NOW,
    );

  it.each([
    { label: '4 minutes', ms: 4 * 60_000, tone: 'final' },
    { label: 'exactly the final-five window', ms: AUCTION_URGENCY_FINAL_MINUTES_MS, tone: 'final' },
    { label: 'one millisecond outside it', ms: AUCTION_URGENCY_FINAL_MINUTES_MS + 1, tone: 'soon' },
    { label: 'exactly the closing window', ms: AUCTION_URGENCY_ENDING_SOON_MS, tone: 'soon' },
    { label: 'one millisecond outside it', ms: AUCTION_URGENCY_ENDING_SOON_MS + 1, tone: 'normal' },
    { label: 'three hours', ms: 3 * 3_600_000, tone: 'normal' },
  ])('a live lot %label reads as $tone', ({ ms, tone }) => {
    const vm = live(ms);
    expect(vm.lifecycle).toBe('live');
    expect(countdownUrgency(vm)).toBe(tone);
    // And the app would call it the same band.
    expect(resolveAuctionUrgencyBand(vm.msToEnd)).toBe(
      tone === 'final' ? 'finalMinutes' : tone === 'soon' ? 'endingSoon' : 'none',
    );
  });

  /* A clock that ran out is over, not urgent. This is the case six `<` comparisons got wrong in the
   * same direction. */
  it('a lot whose clock passed while its lifecycle lagged is not the loudest thing on the page', () => {
    const vm = live(-30 * 60_000);
    expect(vm.lifecycle).toBe('live');
    expect(countdownUrgency(vm)).toBe('normal');
  });

  it('a scheduled open is measured against its own clock', () => {
    const vm = toViewModel(
      item(
        new Date(NOW + 40 * 60_000).toISOString(),
        new Date(NOW + 3 * 3_600_000).toISOString(),
        'scheduled',
      ),
      NOW,
    );
    expect(vm.lifecycle).toBe('upcoming');
    expect(countdownUrgency(vm)).toBe('soon');
  });

  it('a closed lot has no urgency at all', () => {
    const vm = toViewModel(
      item(
        new Date(NOW - 4 * 3_600_000).toISOString(),
        new Date(NOW - 30 * 60_000).toISOString(),
        'awaiting_payment',
      ),
      NOW,
    );
    expect(vm.lifecycle).toBe('ended');
    expect(countdownUrgency(vm)).toBe('ended');
  });
});
