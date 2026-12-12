import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { isPubliclyViewableListingStatus } from '../../../../packages/domain/listingStatus.js';

// ── Public bid/ask market-data book ────────────────────────────────────
//
// W27-B: StockX-style market transparency, scoped honestly.
//
// Thryftverse has no repeatable-catalog/SKU entity — listings are unique
// one-offs (the catalogue importer publishes ordinary listings; there is
// no shared product node to aggregate bids/asks across). A StockX aggregate
// book would therefore be 1-deep and dishonest, so this endpoint is the
// truthful per-listing equivalent: the current ask, the public bid side,
// and the listing's own sale history.
//
// Privacy contract — public aggregates only:
//   * Pending offers are private negotiations conducted in chat. The book
//     exposes ONLY their count (bid-depth signal) — never an amount,
//     timestamp, or identity.
//   * Auction bid rows already carry a public ledger posture
//     (/auctions/:id/bids publishes amount + time + retraction); the book
//     republishes amounts and timestamps but deliberately drops bidder_id
//     and username even though that endpoint emits them masked.
//   * Proxy ceilings (auction_bids.max_bid_gbp) and reserve prices are
//     never emitted — reserve is expressed as a met/not-met boolean only.
//   * Sale rows come from completed platform orders; an external
//     (off-platform) sale is reported as a fact without a fabricated price.
//
// Visibility: the book is served only for publicly-viewable listing
// statuses ('active', 'sold') — matching the listing-detail public posture.
// Draft, paused, deleted and risk-pending listings 404 so the endpoint
// cannot be used to probe their existence.
//
// The read is served entirely from readDb — this is a reporting surface,
// never a write path.

type ListingMarketRouteDependencies = {
  app: FastifyInstance;
  readDb: Pool;
};

/** Public listing statuses — the same gate GET /listings/:listingId applies, from the same source. */

/** Cap on the public bid ledger returned inline with the book. */
const RECENT_BID_LIMIT = 10;
/** Per-listing sales are 1-deep for one-offs; cap anyway for relist safety. */
const SALE_HISTORY_LIMIT = 10;

const paramsSchema = z.object({
  listingId: z.string().min(2).max(120),
});

export const registerListingMarketRoutes = ({
  app,
  readDb,
}: ListingMarketRouteDependencies) => {
  app.get('/listings/:listingId/market', async (request, reply) => {
    const { listingId } = paramsSchema.parse(request.params);

    const listingResult = await readDb.query<{
      status: string;
      price_gbp: number | string;
      original_price_gbp: number | string | null;
      sale_type: string | null;
      created_at: string;
    }>(
      `SELECT status, price_gbp, original_price_gbp, sale_type, created_at
       FROM listings
       WHERE id = $1
       LIMIT 1`,
      [listingId],
    );

    const listing = listingResult.rows[0];
    if (!listing || !isPubliclyViewableListingStatus(listing.status)) {
      reply.code(404);
      return { ok: false, error: 'Listing not found' };
    }

    const [offerCountResult, auctionResult, salesResult] = await Promise.all([
      // Bid depth on fixed-price listings: the count of live pending offers.
      // Amounts and identities stay private — pending offers are never
      // exposed individually on a public read.
      readDb.query<{ open_offer_count: string }>(
        `SELECT COUNT(*)::text AS open_offer_count
         FROM listing_offers
         WHERE listing_id = $1
           AND status = 'pending'
           AND expires_at > NOW()`,
        [listingId],
      ),
      // The listing's most recent auction, plus the total auction count so a
      // relisted item doesn't pretend this is its first run. Reserve is read
      // only to compute the public met/not-met flag — never emitted.
      readDb.query<{
        id: string;
        status: string;
        starts_at: string;
        ends_at: string;
        starting_bid_gbp: number | string;
        current_bid_gbp: number | string;
        buy_now_price_gbp: number | string | null;
        bid_count: number;
        reserve_price_gbp: number | string | null;
        settled_at: string | null;
        paid_at: string | null;
        auction_count: string;
      }>(
        `SELECT id, status, starts_at, ends_at,
                starting_bid_gbp, current_bid_gbp, buy_now_price_gbp,
                bid_count, reserve_price_gbp, settled_at, paid_at,
                (COUNT(*) OVER ())::text AS auction_count
         FROM auctions
         WHERE listing_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [listingId],
      ),
      // Platform sale history — completed money only. 'created' and
      // 'cancelled' orders never claimed funds so they are not sales.
      readDb.query<{
        subtotal_gbp: number | string;
        paid_at: string | null;
        created_at: string;
        auction_id: string | null;
      }>(
        `SELECT subtotal_gbp, paid_at, created_at, auction_id
         FROM orders
         WHERE listing_id = $1
           AND status IN ('paid', 'shipped', 'delivered', 'completed')
         ORDER BY COALESCE(paid_at, created_at) DESC
         LIMIT ${SALE_HISTORY_LIMIT}`,
        [listingId],
      ),
    ]);

    const auctionRow = auctionResult.rows[0] ?? null;

    // Public bid ledger for the current auction — amounts, timestamps and
    // the retraction flag only. Retracted rows stay visible (eBay parity:
    // bid history shows struck bids) but bidder identity and proxy ceilings
    // are never selected.
    const recentBidsResult = auctionRow
      ? await readDb.query<{
          amount_gbp: number | string;
          created_at: string;
          retracted_at: string | null;
        }>(
          `SELECT amount_gbp, created_at, retracted_at
           FROM auction_bids
           WHERE auction_id = $1
           ORDER BY created_at DESC, id DESC
           LIMIT ${RECENT_BID_LIMIT}`,
          [auctionRow.id],
        )
      : { rows: [] as Array<{ amount_gbp: number | string; created_at: string; retracted_at: string | null }> };

    const sales = salesResult.rows.map((row) => ({
      priceGbp: Number(row.subtotal_gbp),
      soldAt: row.paid_at ?? row.created_at,
      channel: (row.auction_id ? 'auction' : 'buy_now') as 'auction' | 'buy_now',
    }));

    const saleType = listing.sale_type ?? 'platform';
    const soldOffPlatform =
      listing.status === 'sold' && saleType === 'external' && sales.length === 0;

    return {
      ok: true,
      book: {
        listingId,
        currency: 'GBP',
        generatedAt: new Date().toISOString(),
        ask: {
          status: listing.status,
          priceGbp: Number(listing.price_gbp),
          originalPriceGbp:
            listing.original_price_gbp === null
              ? null
              : Number(listing.original_price_gbp),
          listedAt: listing.created_at,
        },
        bid: {
          openOfferCount: Number(offerCountResult.rows[0]?.open_offer_count ?? 0),
          auction: auctionRow
            ? {
                auctionId: auctionRow.id,
                status: auctionRow.status,
                currentBidGbp: Number(auctionRow.current_bid_gbp),
                bidCount: auctionRow.bid_count,
                startingBidGbp: Number(auctionRow.starting_bid_gbp),
                buyNowPriceGbp:
                  auctionRow.buy_now_price_gbp === null
                    ? null
                    : Number(auctionRow.buy_now_price_gbp),
                // Reserve posture only — the seller's floor is private.
                reserveMet:
                  auctionRow.reserve_price_gbp === null
                    ? null
                    : Number(auctionRow.current_bid_gbp) >=
                      Number(auctionRow.reserve_price_gbp),
                startsAt: auctionRow.starts_at,
                endsAt: auctionRow.ends_at,
                settledAt: auctionRow.settled_at,
                paidAt: auctionRow.paid_at,
              }
            : null,
          auctionCount: Number(auctionRow?.auction_count ?? 0),
          recentBids: recentBidsResult.rows.map((row) => ({
            amountGbp: Number(row.amount_gbp),
            createdAt: row.created_at,
            retracted: row.retracted_at !== null,
          })),
        },
        sales: {
          platformSaleCount: sales.length,
          lastSale: sales[0] ?? null,
          items: sales,
          soldOffPlatform,
        },
      },
    };
  });
};
