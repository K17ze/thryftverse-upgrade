/**
 * The auction launch picker's piece source.
 *
 * The picker used to be sourced from `useBackendData().listings` — the app-wide
 * listings context, which is fed by the buyer home feed (`GET /feed/home`): a
 * ranked, paginated discovery projection. Ranking, dedupe and pagination can
 * silently drop a seller's own piece from it, so a seller could open Create
 * Auction, see an empty or partial piece list, and conclude they owned nothing
 * they could auction. The picker must read the seller's OWN inventory
 * (`GET /seller/listings`, owner-scoped server-side) and must never offer a
 * piece the acting seller cannot auction.
 *
 * This holds three things:
 *  1. the selection rule keeps only the acting seller's eligible rows —
 *     another seller's row is refused even if a payload carried it;
 *  2. the case the feed model lost: pieces absent from the buyer feed still
 *     appear when the read is the owner-scoped one;
 *  3. the screen's source guard — CreateAuctionScreen no longer derives the
 *     picker from the buyer-feed context and reads the owner-scoped endpoint.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

import { selectPickerListings } from '../components/auction/create/auctionDraft';
import type { AuctionPickerPiece } from '../components/auction/create/auctionDraft';

function makePiece(overrides: Partial<AuctionPickerPiece> & { id: string; sellerId: string }): AuctionPickerPiece {
  return {
    title: `Piece ${overrides.id}`,
    brand: null,
    images: [],
    price: 120,
    status: 'active',
    ...overrides,
  };
}

const SELLER = 'seller_me';
const OTHER = 'seller_other';

describe('the auction picker lists only the acting seller’s auctionable pieces', () => {
  it('keeps the acting seller’s eligible rows and refuses every other seller’s rows', () => {
    const rows = [
      makePiece({ id: 'l_mine', sellerId: SELLER }),
      makePiece({ id: 'l_theirs', sellerId: OTHER }),
      makePiece({ id: 'l_theirs_2', sellerId: OTHER }),
    ];
    const selected = selectPickerListings(rows, SELLER);
    expect(selected.map((l) => l.id)).toEqual(['l_mine']);
  });

  it('refuses statuses the lot engine would reject, whatever the source says', () => {
    const rows = [
      makePiece({ id: 'l_active', sellerId: SELLER, status: 'active' }),
      makePiece({ id: 'l_sold', sellerId: SELLER, status: 'sold' }),
      makePiece({ id: 'l_paused', sellerId: SELLER, status: 'paused' }),
      makePiece({ id: 'l_draft', sellerId: SELLER, status: 'draft' }),
      makePiece({ id: 'l_deleted', sellerId: SELLER, status: 'deleted' }),
      makePiece({ id: 'l_risk', sellerId: SELLER, status: 'risk_pending' }),
    ];
    const selected = selectPickerListings(rows, SELLER);
    expect(selected.map((l) => l.id)).toEqual(['l_active']);
  });

  it('a piece the buyer feed dropped is still listed when the read is owner-scoped', () => {
    // The exact loss the feed-sourced picker had: the home feed ranked the
    // seller's own piece out (empty context), so the picker showed nothing.
    const buyerFeedRows: AuctionPickerPiece[] = [makePiece({ id: 'l_theirs', sellerId: OTHER })];
    expect(selectPickerListings(buyerFeedRows, SELLER)).toEqual([]);

    // The owner-scoped read answers the real question — what the caller owns —
    // and the same selection rule surfaces the piece the feed never served.
    const ownerScopedRows = [
      ...buyerFeedRows,
      makePiece({ id: 'l_unranked', sellerId: SELLER }),
      makePiece({ id: 'l_second', sellerId: SELLER }),
    ];
    expect(selectPickerListings(ownerScopedRows, SELLER).map((l) => l.id))
      .toEqual(['l_unranked', 'l_second']);
  });

  it('without an acting seller, nothing is offered — no row is anyone’s piece yet', () => {
    const rows = [makePiece({ id: 'l_mine', sellerId: SELLER })];
    expect(selectPickerListings(rows, undefined)).toEqual([]);
    expect(selectPickerListings(rows, null)).toEqual([]);
  });
});

describe('CreateAuctionScreen sources the picker from the owner-scoped read', () => {
  const source = readFileSync(
    new URL('../screens/CreateAuctionScreen.tsx', import.meta.url),
    'utf8',
  );

  it('no longer derives the picker from the buyer-feed listings context', () => {
    // The regression this guards: re-wiring the picker to useBackendData()
    // (or any feed-scoped listings array) silently loses the seller's own
    // pieces whenever the feed's ranking or pagination drops them.
    expect(source).not.toMatch(/useBackendData\(/);
    expect(source).not.toMatch(/listings\.filter\(/);
  });

  it('reads the seller’s own inventory endpoint and maps it through the shared mapper', () => {
    expect(source).toContain("'/seller/listings'");
    expect(source).toContain('mapBackendListingToListing');
  });

  it('applies the shared owner + eligibility selection rule to the picker options', () => {
    expect(source).toContain('selectPickerListings');
    // The sheet receives the selected options, not the raw payload rows.
    expect(source).toContain('listings={pickerListings}');
  });

  it('re-reads the inventory on focus so a piece listed elsewhere appears', () => {
    expect(source).toContain('useFocusEffect');
    expect(source).toContain('reloadInventory');
  });
});