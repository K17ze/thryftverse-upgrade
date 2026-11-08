import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { verifyAccessToken, type AuthenticatedUser } from '../lib/auth.js';
import {
  BID_RETRACTION_CLOSE_WINDOW_MS,
  BID_RETRACTION_REASONS,
  BID_RETRACTION_RECENT_BID_MS,
  evaluateBidRetractionWindow,
  resolveEffectiveBidIncrementGbp,
} from '../lib/auctionProxyBidding.js';
import { resolveCanonicalLifecycle } from '../lib/auctionClock.js';

// ── GET /auctions/:auctionId/bid-terms ──────────────────────────────────
//
// Additive read surface the bid sheet and auction detail consult before
// rendering action affordances. It projects three contract families the
// canonical detail payload does not compute for the client:
//
//   reserve      — eBay-style reserve state resolved server-side
//                  ('not_set' | 'met' | 'not_met') so no client
//                  reimplements the comparison or misreports a reserve
//                  auction as already winnable.
//   antiSniping  — the configured extension policy plus how many
//                  extensions have been consumed.
//   retraction   — the platform retraction policy constants (the same
//                  window POST .../bids/:bidId/retract enforces) and, for
//                  an authenticated bidder, whether their participation
//                  is retractable right now.
//
// Everything here is advisory: the write routes re-derive every rule
// inside the auction row lock. Auth is optional — anonymous viewers get
// the auction-level terms with viewer: null.

export type AuctionReserveStatus = 'not_set' | 'met' | 'not_met';

/**
 * Reserve state shared by every auction payload (GET /auctions,
 * GET /auctions/:auctionId, GET /auctions/:auctionId/bid-terms):
 * 'not_set' when the seller set no reserve — the auction is effectively
 * reserve-met so no client may gate the bid CTA on a phantom floor —
 * otherwise the standing price is compared against the seller's floor.
 * Second-price proxy ceilings do not count: reserve is judged on the
 * resolved current_bid, same as the settlement sweep's reserve_not_met
 * decision.
 */
export function resolveAuctionReserveStatus(input: {
  storedReservePriceGbp: number | null;
  currentBidGbp: number;
}): AuctionReserveStatus {
  if (input.storedReservePriceGbp === null) return 'not_set';
  return input.currentBidGbp >= input.storedReservePriceGbp ? 'met' : 'not_met';
}

// The lifecycle rule is imported from lib/auctionClock.ts. This file used to
// carry its own copy - "copied rather than imported to avoid an index<->routes
// module cycle", as the note here said. The cycle was real; the cost was a
// second implementation of one marketplace rule that nothing was obliged to keep
// honest, and it defaulted to the process clock. Under lib/ this route and
// index.ts read the same precedence under the same clock.

async function optionalAuthUser(request: FastifyRequest): Promise<AuthenticatedUser | null> {
  const header = request.headers.authorization;
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  if (!match) return null;
  return verifyAccessToken(match[1]);
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export type AuctionBidTermsRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
};

export const registerAuctionBidTermsRoutes = ({
  app,
  db,
}: AuctionBidTermsRouteDependencies) => {
  app.get('/auctions/:auctionId/bid-terms', async (request, reply) => {
    const { auctionId } = z
      .object({ auctionId: z.string().min(2).max(120) })
      .parse(request.params);
    const viewer = await optionalAuthUser(request);

    const auctionResult = await db.query<{
      id: string;
      seller_id: string;
      starts_at: string;
      ends_at: string;
      status: string;
      current_bid_gbp: number | string;
      min_increment_gbp: number | string;
      bid_count: number;
      reserve_price_gbp: number | string | null;
      cancelled_at: string | null;
      settled_at: string | null;
      winner_bidder_id: string | null;
      anti_sniping_enabled: boolean | null;
      anti_sniping_window_seconds: number | null;
      anti_sniping_extension_seconds: number | null;
      anti_sniping_max_extensions: number | null;
      extension_count: number | null;
      /** The database's own instant for this read - see the SELECT below. */
      db_now: string;
    }>(
      `SELECT id, seller_id, starts_at::text, ends_at::text, status,
              current_bid_gbp::text, min_increment_gbp::text, bid_count,
              reserve_price_gbp::text, cancelled_at::text, settled_at::text,
              winner_bidder_id,
              anti_sniping_enabled, anti_sniping_window_seconds,
              anti_sniping_extension_seconds, anti_sniping_max_extensions,
              extension_count,
              -- The clock this read thinks in, carried on the same statement
              -- that read the lot: every lifecycle, window and 'can this bid be
              -- retracted' answer below is measured under it, not under this
              -- Node process's clock (lib/auctionClock.ts).
              NOW()::text AS db_now
       FROM auctions
       WHERE id = $1
       LIMIT 1`,
      [auctionId],
    );

    const auction = auctionResult.rows[0];
    if (!auction) {
      reply.code(404);
      return { ok: false, error: 'Auction not found' };
    }

    const lifecycle = resolveCanonicalLifecycle({
      cancelledAt: auction.cancelled_at,
      settledAt: auction.settled_at,
      winnerBidderId: auction.winner_bidder_id,
      startsAt: auction.starts_at,
      endsAt: auction.ends_at,
      // The same instant this statement read the lot under. An advisory read
      // that answers "is this live / can this bid be withdrawn" from a host
      // clock while the write routes answer from Postgres's is how a bidder was
      // offered a Retract row and then refused (lib/auctionClock.ts).
      now: new Date(auction.db_now),
    }).lifecycle;
    const currentBidGbp = Number(auction.current_bid_gbp);
    const sellerMinIncrementGbp = Number(auction.min_increment_gbp) || 0.01;
    const reservePriceGbp =
      auction.reserve_price_gbp === null ? null : Number(auction.reserve_price_gbp);
    const viewerIsSeller = viewer?.userId === auction.seller_id;

    // The enforced step is the larger of the seller's configured floor and
    // the price-scaled tier at the standing price (lib/auctionProxyBidding
    // resolveEffectiveBidIncrementGbp). Projecting it here keeps the bid
    // sheet's minimum honest; the write route resolves the same function
    // under the row lock.
    const effectiveIncrementGbp = resolveEffectiveBidIncrementGbp({
      currentBidGbp,
      sellerMinIncrementGbp,
    });

    // Reserve posture via the shared resolver — GET /auctions and
    // GET /auctions/:auctionId project the identical status/met pair.
    const reserveStatus = resolveAuctionReserveStatus({
      storedReservePriceGbp: reservePriceGbp,
      currentBidGbp,
    });

    // Viewer retraction eligibility — same inputs the retract route
    // evaluates: lifecycle must be live and the bidder's whole
    // participation is bound by their OLDEST live non-auto row.
    let viewerTerms:
      | {
          participant: boolean;
          canRetract: boolean;
          reason:
            | 'allowed'
            | 'window_closed'
            | 'auction_not_live'
            | 'no_live_bids';
          participationStartedAt: string | null;
          liveBidCount: number;
        }
      | null = null;

    if (viewer) {
      const participation = await db.query<{
        participation_started_at: string | null;
        live_bid_count: number;
      }>(
        `SELECT MIN(created_at)::text AS participation_started_at,
                COUNT(*)::int AS live_bid_count
         FROM auction_bids
         WHERE auction_id = $1
           AND bidder_id = $2
           AND retracted_at IS NULL`,
        [auctionId, viewer.userId],
      );
      const liveBidCount = participation.rows[0]?.live_bid_count ?? 0;
      const participationStartedAt =
        participation.rows[0]?.participation_started_at ?? null;

      if (liveBidCount === 0) {
        viewerTerms = {
          participant: false,
          canRetract: false,
          reason: 'no_live_bids',
          participationStartedAt: null,
          liveBidCount: 0,
        };
      } else if (lifecycle !== 'live') {
        viewerTerms = {
          participant: true,
          canRetract: false,
          reason: 'auction_not_live',
          participationStartedAt,
          liveBidCount,
        };
      } else {
        // The retract route binds the OLDEST non-auto row; a fresh minimum
        // bid inside the close window cannot launder a stale participation.
        const oldestManual = await db.query<{ created_at: string }>(
          `SELECT created_at::text
           FROM auction_bids
           WHERE auction_id = $1
             AND bidder_id = $2
             AND retracted_at IS NULL
             AND is_auto = FALSE
           ORDER BY created_at ASC, id ASC
           LIMIT 1`,
          [auctionId, viewer.userId],
        );
        const window = evaluateBidRetractionWindow({
          endsAt: auction.ends_at,
          bidCreatedAt: oldestManual.rows[0]?.created_at ?? new Date(0),
          // Same instant the lot was read under, as above.
          now: new Date(auction.db_now),
        });
        viewerTerms = {
          participant: true,
          canRetract: window === 'allowed',
          reason: window,
          participationStartedAt,
          liveBidCount,
        };
      }
    }

    return {
      ok: true,
      auction: {
        id: auction.id,
        lifecycle,
        status: auction.status,
        startsAt: auction.starts_at,
        endsAt: auction.ends_at,
        currentBidGbp,
        // The effective enforced step at the standing price — the bid
        // sheet renders its increment chips from this so they can never
        // promise a step the route will refuse.
        minIncrementGbp: effectiveIncrementGbp,
        minimumNextBidGbp: roundTo(currentBidGbp + effectiveIncrementGbp, 2),
        bidCount: auction.bid_count,
      },
      reserve: {
        // G-01: the reserve FIGURE is seller-only at the wire — the same
        // gate GET /auctions, GET /auctions/:id and the watchlist payload
        // apply (merge patch in I-auct-MERGE-NOTES). Bidders still get the
        // met/not_met/status trio so the 'Reserve not met' state renders
        // honestly without revealing the number.
        priceGbp: viewerIsSeller ? reservePriceGbp : null,
        met: reserveStatus !== 'not_met',
        status: reserveStatus,
      },
      antiSniping: {
        enabled: auction.anti_sniping_enabled === true,
        windowSeconds: auction.anti_sniping_window_seconds,
        extensionSeconds: auction.anti_sniping_extension_seconds,
        maxExtensions: auction.anti_sniping_max_extensions,
        extensionsUsed: Number(auction.extension_count ?? 0),
      },
      retraction: {
        // Policy constants — client copy must render from these, never a
        // locally assumed window, so the rules text can never drift from
        // the enforced window in the retract route.
        closeWindowHours: BID_RETRACTION_CLOSE_WINDOW_MS / 3_600_000,
        recentBidMinutes: BID_RETRACTION_RECENT_BID_MS / 60_000,
        allowedReasons: [...BID_RETRACTION_REASONS],
        viewer: viewerTerms,
      },
      viewerRole: !viewer
        ? 'anonymous'
        : viewerIsSeller
          ? 'seller'
          : viewerTerms?.participant
            ? 'bidder'
            : 'spectator',
    };
  });
};
