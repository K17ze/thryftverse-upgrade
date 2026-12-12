/**
 * Product-detail recommendation attribution.
 *
 * The defect this guards against is silent: product detail received a serve
 * identity from the backend, discarded it while mapping the response, and so could
 * never confirm an impression for anything it showed. Every hide or feedback
 * action on that screen therefore travelled as an unattributed interaction, and
 * the tuning pipeline could not tell which recommendation was rejected. Nothing in
 * the UI looked wrong. The signal was simply never produced.
 *
 * These cases assert behaviour at the point where the decision is made — a real
 * serve resolves to a real attribution, and an absent serve produces no request at
 * all rather than a plausible-looking one.
 */

import { describe, it, expect } from 'vitest';
import {
  buildPdpRecommendationServe,
} from '../platform/product/usePdpRecommendationImpressions';
import { confirmRecommendationImpressions } from '../platform/product/recommendationImpressions';
import { mergeSectionItems } from '../hooks/itemDetail/useContinueExploringFeed';

const SERVE = 'rec_2b7c1f0a-9d4e-4a11-8a2b-0f6c1d2e3a44';

function fetchStub() {
  const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
  (globalThis as { fetch?: unknown }).fetch = async (url: string, init?: RequestInit) => {
    calls.push({
      path: String(url),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
    });
    return {
      ok: true,
      status: 200,
      headers: new Map<string, string>([['content-type', 'application/json']]),
      text: async () => '{"ok":true}',
      json: async () => ({ ok: true }),
    };
  };
  return calls;
}

describe('product-detail recommendation serve attribution', () => {
  it('maps every recommended listing to the serve that produced it', () => {
    const serve = buildPdpRecommendationServe(
      { requestId: SERVE },
      [
        { key: 'complete_the_look', items: [{ id: 'listing-1' }, { id: 'listing-2' }] },
        { key: 'better_price', items: [{ id: 'listing-3' }] },
      ],
    );

    expect(serve.requestId).toBe(SERVE);
    expect(serve.serveByListing.get('listing-1')).toBe(SERVE);
    expect(serve.serveByListing.get('listing-3')).toBe(SERVE);
  });

  it('reports no serve when the response carried none, instead of inventing one', () => {
    const serve = buildPdpRecommendationServe(undefined, [{ key: 'similar_style', items: [{ id: 'x' }] }]);

    expect(serve.requestId).toBeNull();
    expect(serve.serveByListing.size).toBe(0);
  });

  it('treats a blank serve identity as absent rather than as attribution', () => {
    const serve = buildPdpRecommendationServe({ requestId: '   ' }, [{ key: 'same_brand', items: [{ id: 'x' }] }]);

    expect(serve.requestId).toBeNull();
  });
});

describe('recommendation impression confirmation', () => {
  it('confirms reached items against their own serve', async () => {
    const calls = fetchStub();

    const confirmed = await confirmRecommendationImpressions(
      [
        { listingId: 'listing-1', status: 'viewable' },
        { listingId: 'listing-2', status: 'rendered' },
      ],
      (listingId) => (listingId === 'listing-1' ? { requestId: SERVE } : null),
      { fallbackRequestId: 'rec_fallback0000000000000000000000000000' },
    );

    expect(confirmed).toBe(2);
    const bodies = calls.map((c) => c.body);
    const primary = bodies.find((b) => b.requestId === SERVE);
    const fallback = bodies.find((b) => b.requestId === 'rec_fallback0000000000000000000000000000');

    // Each entry is confirmed by the serve that emitted it, so the backend finds
    // the impression row it actually wrote.
    expect(primary).toBeTruthy();
    expect((primary!.entries as unknown[]).length).toBe(1);
    expect(fallback).toBeTruthy();
    expect(calls.every((c) => c.path.includes('/recommendations/impressions'))).toBe(true);
  });

  it('sends nothing at all when no serve can be resolved', async () => {
    const calls = fetchStub();

    const confirmed = await confirmRecommendationImpressions(
      [{ listingId: 'listing-9', status: 'viewable' }],
      () => null,
    );

    expect(confirmed).toBe(0);
    expect(calls.length).toBe(0);
  });

  it('does not claim confirmations that the transport could not deliver', async () => {
    fetchStub();
    (globalThis as { fetch?: unknown }).fetch = async () => ({
      ok: false,
      status: 503,
      headers: new Map<string, string>([['content-type', 'application/json']]),
      text: async () => '{"error":"unavailable"}',
      json: async () => ({ error: 'unavailable' }),
    });

    const confirmed = await confirmRecommendationImpressions(
      [{ listingId: 'listing-1', status: 'viewable' }],
      () => ({ requestId: SERVE }),
    );

    // A failed confirmation is not an impression. The screen stays usable; the
    // claim is simply not made.
    expect(confirmed).toBe(0);
  });

  it('confirms a continued feed against the page that actually served each item', async () => {
    const calls = fetchStub();
    const PAGE_TWO = 'rec_9a8b7c6d-0000-4000-8000-000000000002';

    // The "Explore more" rail accumulates items across separate requests. An item
    // first seen on page two has an impression row under page two's serve, so it
    // must be confirmed there — not against whichever request happened most recently.
    const serveByListing = new Map<string, string>([
      ['listing-1', SERVE],
      ['listing-2', PAGE_TWO],
      ['listing-3', PAGE_TWO],
    ]);

    const confirmed = await confirmRecommendationImpressions(
      [
        { listingId: 'listing-1', status: 'viewable' },
        { listingId: 'listing-2', status: 'viewable' },
        { listingId: 'listing-3', status: 'rendered' },
      ],
      (listingId) => {
        const requestId = serveByListing.get(listingId);
        return requestId ? { requestId } : null;
      },
    );

    expect(confirmed).toBe(3);
    expect(calls.length).toBe(2);
    const byServe = new Map(calls.map((c) => [String(c.body.requestId), (c.body.entries as Array<{ listingId: string }>).map((e) => e.listingId)]));
    expect(byServe.get(SERVE)).toEqual(['listing-1']);
    expect(byServe.get(PAGE_TWO)?.sort()).toEqual(['listing-2', 'listing-3']);
  });

  it('keeps a listing attributed to the page that first served it', () => {
    // A fresh serve can return a listing the person already saw. Deduplicating the
    // tile is not the same as re-attributing it: its impression row belongs to the
    // serve that first put it in front of them.
    const merged = mergeSectionItems(
      [{ id: 'listing-1', title: 'First' } as never],
      [{ id: 'listing-1', title: 'Again' } as never, { id: 'listing-2', title: 'New' } as never],
    );

    expect(merged.map((item) => item.id)).toEqual(['listing-1', 'listing-2']);
  });
});
