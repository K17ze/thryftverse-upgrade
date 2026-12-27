/**
 * orderDeliveryNoteParity.test.ts — the delivery-note read-back (mobile
 * round 4, TikTok DeliveryInstruction grammar) reaches the web order
 * surfaces.
 *
 * The note has been a persisted, party-visible fact since round 4
 * (migration 431): both parties read it so neither acts on a memory of
 * what was asked. The web typed the field at checkout creation but never
 * read it back — an order placed on mobile with a note showed none on
 * the web. This pins the read-back half:
 *   1. the mapper carries `deliveryNote` through verbatim and nulls an
 *      absent one (never an empty string);
 *   2. the desktop facts rail states the note to BOTH parties when the
 *      order carries one;
 *   3. absent → nothing renders (§11: a missing note states nothing).
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, afterEach } from 'vitest';

import { OrderInstrumentFactsRail } from '@/components/orders/OrderInstrumentFactsRail';
import { fetchOrderById } from '@/lib/api/services/commerce';
import type { CommerceOrder } from '@/lib/contracts/domain';

const NOTE = 'Leave with the neighbour at number 12.';

function order(deliveryNote: string | null): CommerceOrder {
  return {
    id: 'ord_note',
    listingId: 'listing_note',
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    status: 'paid',
    totalPrice: 25,
    createdAt: '2026-12-01T00:00:00.000Z',
    deliveryNote,
  };
}

function renderRail(o: CommerceOrder, isBuyer: boolean): string {
  return renderToStaticMarkup(
    createElement(OrderInstrumentFactsRail, {
      order: o,
      isBuyer,
      enrichment: {},
      onCopyOrderNumber: () => undefined,
    }),
  );
}

describe('the delivery note reaches both order surfaces', () => {
  it('the facts rail states the note to the buyer when the order carries one', () => {
    const html = renderRail(order(NOTE), true);
    expect(html).toContain('Delivery note');
    expect(html).toContain(NOTE);
  });

  it('the facts rail states the note to the seller too — both parties read it', () => {
    const html = renderRail(order(NOTE), false);
    expect(html).toContain('Delivery note');
    expect(html).toContain(NOTE);
  });

  it('renders nothing when the order carries no note', () => {
    const html = renderRail(order(null), true);
    expect(html).not.toContain('Delivery note');
  });
});

describe('the order read-back carries the note end-to-end', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
  });

  it('the mapper passes the note through verbatim and nulls an absent one', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000';
    const payloads: Record<string, unknown> = {
      ord_with: {
        ok: true,
        order: {
          id: 'ord_with',
          listingId: 'listing_1',
          buyerId: 'buyer_1',
          sellerId: 'seller_1',
          status: 'paid',
          totalGbp: 10,
          createdAt: '2026-12-01T00:00:00.000Z',
          deliveryNote: NOTE,
        },
      },
      ord_without: {
        ok: true,
        order: {
          id: 'ord_without',
          listingId: 'listing_2',
          buyerId: 'buyer_1',
          sellerId: 'seller_1',
          status: 'paid',
          totalGbp: 10,
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      },
    };
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof URL ? input : (input as Request).url ?? input);
      const id = url.includes('ord_without') ? 'ord_without' : 'ord_with';
      return Response.json(payloads[id]);
    });
    const withNote = await fetchOrderById('ord_with');
    expect(withNote?.deliveryNote).toBe(NOTE);
    const withoutNote = await fetchOrderById('ord_without');
    expect(withoutNote?.deliveryNote ?? null).toBeNull();
  });
});
