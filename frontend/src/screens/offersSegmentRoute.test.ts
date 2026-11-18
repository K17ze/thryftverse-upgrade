import { describe, expect, it } from 'vitest';

import { resolveOffersSegmentForRouteChange } from './offersSegmentRoute';

describe('Offers route segment intent', () => {
  it('preserves a manually selected tab when offer data refreshes under the same route intent', () => {
    const transition = resolveOffersSegmentForRouteChange(
      'sent',
      { listingId: 'listing-1', segment: 'received' },
      { listingId: 'listing-1', segment: 'received' },
    );

    expect(transition).toEqual({ selection: 'sent', changed: false });
  });

  it('applies a requested tab when route intent changes', () => {
    const transition = resolveOffersSegmentForRouteChange(
      'received',
      { listingId: 'listing-1', segment: 'received' },
      { listingId: 'listing-1', segment: 'sent' },
    );

    expect(transition).toEqual({ selection: 'sent', changed: true });
  });

  it('resets to the default side when the listing scope changes without a segment', () => {
    const transition = resolveOffersSegmentForRouteChange(
      'sent',
      { listingId: 'listing-1', segment: 'sent' },
      { listingId: 'listing-2', segment: undefined },
    );

    expect(transition).toEqual({ selection: 'received', changed: true });
  });
});
