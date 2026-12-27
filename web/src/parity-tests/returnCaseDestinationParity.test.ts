/**
 * returnCaseDestinationParity.test.ts — the approved-return destination
 * (mobile round 16, eBay primary-return-address grammar) reaches the web.
 *
 * The mobile card has stated WHERE an approved return goes back — the
 * seller's declared return address (migration 436), carried by the same
 * case read — since round 16. The web card did not: a buyer with an
 * approved case on the web could not see the destination, the exact fact
 * the mobile surface states. This pins the web's half of the grammar,
 * rule for rule as the mobile card states it:
 *   1. buyer-facing and approved-only — that is the state where a
 *      destination is needed;
 *   2. a declared address renders under 'Return to';
 *   3. an undeclared seller gets the honest pending line — never a
 *      fabricated destination (§11 fail-closed);
 *   4. the wire carries the fact end-to-end: the mapper passes the
 *      address through verbatim and nulls an absent one.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, afterEach } from 'vitest';

import { ReturnCaseCard } from '@/components/orders/ReturnCaseCard';
import { fetchReturnCaseById } from '@/lib/api/services/commerce';
import type { ReturnCase } from '@/lib/contracts/domain';

const ADDRESS = {
  name: 'Returns Desk',
  street: '14 Brick Lane',
  city: 'London',
  postcode: 'E1 6QL',
};

function baseCase(overrides: Partial<ReturnCase> = {}): ReturnCase {
  return {
    id: 'rc_destination',
    orderId: 'ord_destination',
    status: 'approved',
    reasonCategory: 'damaged',
    reasonLabel: 'Arrived damaged',
    requestedAmountGbp: null,
    sellerReturnAddress: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderCard(returnCase: ReturnCase, isBuyer: boolean): string {
  return renderToStaticMarkup(
    createElement(ReturnCaseCard, {
      returnCase,
      isBuyer,
      onStepIn: () => undefined,
      onAction: () => undefined,
    }),
  );
}

describe('the approved-return destination renders exactly as the mobile card states it', () => {
  it('shows the declared address to the buyer on an approved case', () => {
    const html = renderCard(baseCase({ sellerReturnAddress: ADDRESS }), true);
    expect(html).toContain('Return to');
    expect(html).toContain('Returns Desk, 14 Brick Lane, London, E1 6QL');
  });

  it('shows the honest pending line when the seller declared none', () => {
    const html = renderCard(baseCase({ sellerReturnAddress: null }), true);
    // renderToStaticMarkup escapes the apostrophe as &#x27; — the assertion
    // pins the escaped form so it tracks the rendered contract.
    expect(html).toContain('The seller hasn&#x27;t provided a return address yet.');
    // Fail-closed: no fabricated destination, no empty 'Return to' heading.
    expect(html).not.toContain('Return to');
  });

  it('stays silent for the seller reader — the block is buyer-facing', () => {
    const html = renderCard(baseCase({ sellerReturnAddress: ADDRESS }), false);
    expect(html).not.toContain('Return to');
    expect(html).not.toContain('Brick Lane');
  });

  it('stays silent outside the approved state — the destination is not the decision there', () => {
    const html = renderCard(
      baseCase({ status: 'requested', sellerReturnAddress: ADDRESS }),
      true,
    );
    expect(html).not.toContain('Return to');
    expect(html).not.toContain('Brick Lane');
  });
});

describe('the wire carries the destination end-to-end', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
  });

  it('the mapper passes the address through verbatim and nulls an absent one', async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000';
    const payloads: Record<string, unknown> = {
      rc_with: {
        ok: true,
        returnCase: {
          id: 'rc_with',
          orderId: 'ord_1',
          status: 'approved',
          reason: 'damaged',
          createdAt: '2026-12-01T00:00:00.000Z',
          sellerReturnAddress: ADDRESS,
        },
      },
      rc_without: {
        ok: true,
        returnCase: {
          id: 'rc_without',
          orderId: 'ord_2',
          status: 'approved',
          reason: 'damaged',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      },
    };
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input instanceof URL ? input : (input as Request).url ?? input);
      const id = url.includes('rc_without') ? 'rc_without' : 'rc_with';
      return Response.json(payloads[id]);
    });
    const withAddress = await fetchReturnCaseById('rc_with');
    expect(withAddress?.sellerReturnAddress).toEqual(ADDRESS);
    const withoutAddress = await fetchReturnCaseById('rc_without');
    expect(withoutAddress?.sellerReturnAddress ?? null).toBeNull();
  });
});
