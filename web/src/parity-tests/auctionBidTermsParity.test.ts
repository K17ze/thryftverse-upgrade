import { beforeEach, describe, expect, it, vi } from 'vitest';
const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({ fetchJson: transport.fetchJson, parseApiError: vi.fn() }));
import { fetchAuctionBidTerms, type AuctionBidTerms } from '@/lib/api/services/auctions';
beforeEach(() => transport.fetchJson.mockReset());
describe('authoritative auction bid terms projection', () => {
  const lifecycles: AuctionBidTerms['auction']['lifecycle'][] = ['upcoming', 'live', 'ended', 'settled', 'cancelled'];
  it.each(lifecycles)('preserves server policy and viewer permissions for %s auctions', async (lifecycle) => {
    const terms: AuctionBidTerms = {
      ok: true,
      auction: { id: 'lot/one', lifecycle, status: lifecycle, startsAt: '2026-10-30T10:00:00Z', endsAt: '2026-10-30T11:00:00Z', currentBidGbp: 120, minIncrementGbp: 5, minimumNextBidGbp: 123.45, bidCount: 3 },
      reserve: { priceGbp: 150, met: false, status: 'not_met' },
      antiSniping: { enabled: true, windowSeconds: 37, extensionSeconds: 19, maxExtensions: 7, extensionsUsed: 2 },
      retraction: { closeWindowHours: 8, recentBidMinutes: 4, allowedReasons: ['wrong_amount'], viewer: { participant: true, canRetract: false, reason: 'window_closed', participationStartedAt: '2026-10-30T10:01:00Z', liveBidCount: 2 } },
      viewerRole: 'bidder',
    };
    const signal = new AbortController().signal;
    transport.fetchJson.mockResolvedValueOnce(terms);
    expect(await fetchAuctionBidTerms('lot/one', signal)).toEqual(terms);
    expect(transport.fetchJson).toHaveBeenCalledWith('/auctions/lot%2Fone/bid-terms', undefined, { signal });
  });
  it('does not fabricate permissions when the advisory projection is unavailable', async () => {
    transport.fetchJson.mockRejectedValueOnce(new Error('Unavailable'));
    expect(await fetchAuctionBidTerms('lot')).toBeNull();
    transport.fetchJson.mockResolvedValueOnce({ ok: false });
    expect(await fetchAuctionBidTerms('lot')).toBeNull();
  });
});
