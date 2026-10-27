/**
 * toOrderPreviews — the Seller Hub work rail must lead with the earliest
 * confirmed dispatch deadline, not just active-before-terminal recency.
 * This is the client-side mirror of the server's sort=work ordering and the
 * same ordering used when the hub reads fixture or cached payloads that
 * never saw the SQL ORDER BY.
 */
import { describe, expect, it } from 'vitest';
import { toOrderPreviews } from '../components/seller/hubViewModels';
import type { CommerceUserOrder } from '../services/commerceApi';

function order(partial: Partial<CommerceUserOrder> & { id: string }): CommerceUserOrder {
  return {
    buyerId: 'b',
    sellerId: 's',
    listingId: 'l',
    listingTitle: partial.id,
    listingImageUrl: null,
    status: 'paid',
    totalGbp: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
    shipByDate: null,
    ...partial,
  } as CommerceUserOrder;
}

describe('toOrderPreviews dispatch-deadline ordering', () => {
  it('orders dispatchable work by earliest ship-by, overdue first', () => {
    const previews = toOrderPreviews([
      order({ id: 'later', shipByDate: '2026-01-10T00:00:00.000Z' }),
      order({ id: 'overdue', shipByDate: '2026-01-02T00:00:00.000Z' }),
      order({ id: 'undated' }),
    ]);
    expect(previews.map((p) => p.id)).toEqual(['overdue', 'later', 'undated']);
  });

  it('keeps dispatched and delivered orders out of the deadline queue', () => {
    const previews = toOrderPreviews([
      order({ id: 'in-transit', status: 'in_transit', shipByDate: '2020-01-01T00:00:00.000Z' }),
      order({ id: 'delivered', status: 'delivered', shipByDate: '2020-01-01T00:00:00.000Z' }),
      order({ id: 'to-ship', status: 'paid', shipByDate: '2026-02-01T00:00:00.000Z' }),
      order({ id: 'awaiting-payment', status: 'created' }),
    ]);
    // The paid order's real deadline leads; a dispatched order's stale
    // ship-by date must not float it above work the seller can still act on.
    expect(previews.map((p) => p.id)).toEqual(['to-ship', 'in-transit', 'awaiting-payment', 'delivered']);
  });

  it('sorts settled history newest-first within its bucket', () => {
    const previews = toOrderPreviews([
      order({ id: 'old-done', status: 'completed', createdAt: '2026-01-01T00:00:00.000Z' }),
      order({ id: 'work', status: 'paid', shipByDate: '2026-03-01T00:00:00.000Z' }),
      order({ id: 'new-done', status: 'delivered', createdAt: '2026-02-01T00:00:00.000Z' }),
    ]);
    expect(previews.map((p) => p.id)).toEqual(['work', 'new-done', 'old-done']);
  });
});
