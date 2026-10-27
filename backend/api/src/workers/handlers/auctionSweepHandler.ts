/**
 * Expired-auction sweep handler.
 *
 * T20 lifecycle closure: enforces reserve price at settlement, gates
 * listing-sold + ledger on payment confirmation, and handles payment
 * deadline expiry with second-chance offers to the next-highest bidder.
 *
 * Four sweep passes per invocation:
 *   0. Fold pending pre-bids on lots whose starts_at has passed —
 *      absentee commitments enter the live ledger in commitment order
 *   1. End expired auctions (ends_at <= NOW, status in live/upcoming)
 *      → reserve_not_met | awaiting_payment
 *   2. Expire overdue payments (status = awaiting_payment, deadline passed)
 *      → second_chance to next bidder | payment_expired + relist
 *   3. Expire unanswered second-chance offers (status = payment_expired,
 *      second_chance_offered_to IS NOT NULL, deadline passed)
 *      → second_chance to the next eligible bidder | relist
 *      Without pass 3 an ignored or declined offer stranded the listing in
 *      'paused' forever — pass 2 never looked at payment_expired rows.
 *
 * T2/R3 transport boundary: NOTHING inside the multi-pass transaction
 * publishes realtime or queues notifications directly. Every emit is an
 * `auction_outbox` row written through the SAME client, so a ROLLBACK in a
 * later pass takes the staged notifications with it. The committed rows are
 * delivered by `drainAuctionOutboxAfterCommit` right after COMMIT (latency)
 * and by the next scheduled sweep tick (crash recovery); consumers dedupe
 * on the notification idempotency key / realtime seq envelope.
 */
import { db } from '../../db/pool.js';
import { recordAuctionSettlement } from '../../lib/metrics.js';
import { appendAuctionOutboxEvent } from '../../lib/auctionOutbox.js';
import { drainAuctionOutboxAfterCommit } from './auctionOutboxDrainHandler.js';
import { foldDueAuctionPreBids } from '../../lib/auctionPreBids.js';
import { readDatabaseNow } from '../../lib/auctionClock.js';

export type AuctionSweepHandlerDeps = {
  /** Uses shared db singleton + worker runtime helpers. */
};

/**
 * Payment deadline for the initial winner (72h). Exported because the seller
 * routes grant the same window when they accept a bid below reserve
 * (routes/auctions.ts); a policy value that lives in two files drifts.
 */
export const PAYMENT_DEADLINE_HOURS = 72;
/** Payment deadline for a second-chance winner (24h). */
export const SECOND_CHANCE_DEADLINE_HOURS = 24;

type SweepClient = {
  query: <T = any>(text: string, values?: any[]) => Promise<{ rows: T[]; rowCount?: number }>;
};

/**
 * Advance a second-chance chain: offer the item to the next-highest
 * eligible bidder, or relist when no eligible bidder remains.
 *
 * `excludeBidderId` is the participant who just failed the chain — the
 * winner who didn't pay, a decliner, or an offer recipient who let the
 * deadline lapse. They are appended to `second_chance_declined_ids` so no
 * later pass can re-offer to them (which would loop the same bidders
 * forever while the listing stayed paused).
 *
 * Exported for the POST /auctions/:id/second-chance/decline route, which
 * performs the identical advance inline instead of waiting for the sweep.
 *
 * Emits NOTHING directly — realtime fan-out and user notifications are
 * staged as `auction_outbox` rows on `client`, so they commit or roll back
 * with the advance. The caller drains the outbox after COMMIT.
 */
export async function advanceSecondChanceOffer(input: {
  client: SweepClient;
  auction: { id: string; listing_id: string; seller_id: string; title: string };
  excludeBidderId?: string | null;
  reason: string;
  /** The participant who triggered this advance (decline route actor). */
  actorId?: string | null;
}): Promise<{ outcome: 'offered' | 'relisted'; offeredToBidderId?: string; paymentDeadlineAt?: string }> {
  const { client, auction, reason } = input;
  const actorId = input.actorId ?? null;

  // Record the participant who just dropped out of the chain.
  if (input.excludeBidderId) {
    await client.query(
      `UPDATE auctions
       SET second_chance_declined_ids =
             array_append(COALESCE(second_chance_declined_ids, '{}'), $2),
           updated_at = NOW()
       WHERE id = $1
         AND NOT ($2 = ANY(COALESCE(second_chance_declined_ids, '{}')))`,
      [auction.id, input.excludeBidderId],
    );
  }

  // Re-read the exclusion set so the next-bidder query sees every bidder
  // who already declined, ignored, or failed to pay.
  const state = await client.query<{ second_chance_declined_ids: string[] | null }>(
    `SELECT second_chance_declined_ids FROM auctions WHERE id = $1`,
    [auction.id],
  );
  const excluded = state.rows[0]?.second_chance_declined_ids ?? [];

  const nextBidder = await client.query<{
    id: number;
    bidder_id: string;
    amount_gbp: string;
  }>(
    // Winner ordering rule shared with the live bid route and the sweep:
    // highest amount wins, ties go to the NEWEST row (id DESC) — proxy
    // defence rows share a created_at with the bid that triggered them,
    // and the incumbent's defence row must outrank the tied challenger.
    `
      SELECT id, bidder_id, amount_gbp::text
      FROM auction_bids
      WHERE auction_id = $1
        AND retracted_at IS NULL
        AND NOT (bidder_id = ANY($2::text[]))
      ORDER BY amount_gbp DESC, id DESC
      LIMIT 1
    `,
    [auction.id, excluded],
  );

  const next = nextBidder.rows[0] ?? null;

  if (next) {
    // This value lands in the same column the expiry scans read
    // (`payment_deadline_at <= NOW()`, later in this file), and the same
    // instant is printed into the buyer's notification ("Respond by …").
    // Ask the database for it: inside this transaction `NOW()` is the one
    // instant every pass of the sweep is already deciding under, so the offer
    // cannot be written already-expired from the database's point of view -
    // which is how a second-chance buyer on a host whose clock runs ahead
    // received the offer and then got SECOND_CHANCE_EXPIRED on their first
    // accept (lib/auctionClock.ts).
    const sweepNow = await readDatabaseNow(client);
    const secondChanceDeadline = new Date(
      sweepNow.getTime() + SECOND_CHANCE_DEADLINE_HOURS * 3600_000,
    ).toISOString();
    // current_bid_gbp moves to the OFFERED bidder's amount — it is the
    // settlement price, and leaving the flaked winner's higher bid would
    // overcharge the second-chance buyer (or wedge settlement on an
    // amount mismatch) when they accept.
    await client.query(
      `
        UPDATE auctions
        SET status = 'payment_expired',
            second_chance_offered_to = $2,
            winner_bidder_id = $3,
            winner_bid_id = $4,
            current_bid_gbp = $6,
            payment_deadline_at = $5,
            updated_at = NOW()
        WHERE id = $1
      `,
      [auction.id, next.bidder_id, next.bidder_id, next.id, secondChanceDeadline, Number(next.amount_gbp)],
    );

    await appendAuctionOutboxEvent(client, {
      aggregateId: auction.id,
      eventType: 'auction.second_chance_offered',
      // Per-offer occurrence: offering to a different bidder is a new event.
      deduplicationKey: `rt:auction.second_chance_offered:${auction.id}:${next.bidder_id}`,
      actorId,
      delivery: {
        delivery: 'realtime',
        topic: `auction:${auction.id}`,
        type: 'auction.second_chance_offered',
        event: {
          auctionId: auction.id,
          listingId: auction.listing_id,
          secondChanceBidderId: next.bidder_id,
          paymentDeadlineAt: secondChanceDeadline,
          reason,
        },
        seq: true,
        version: 1,
      },
    });

    await appendAuctionOutboxEvent(client, {
      aggregateId: auction.id,
      eventType: 'auction_won',
      deduplicationKey: `nt:auction-sc-offer-${auction.id}-${next.bidder_id}`,
      actorId,
      delivery: {
        delivery: 'notification',
        notification: {
          userId: next.bidder_id,
          title: 'Second chance offer',
          body: `The winner of ${auction.title} didn't pay. You can purchase it for £${Number(next.amount_gbp).toFixed(2)}. Respond by ${new Date(secondChanceDeadline).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.`,
          eventType: 'auction_won',
          payload: {
            auctionId: auction.id,
            listingId: auction.listing_id,
            event: 'auction_second_chance',
            paymentDeadlineAt: secondChanceDeadline,
          },
          route: { screen: 'AuctionDetail', params: { auctionId: auction.id } },
          idempotencyKey: `auction-sc-offer-${auction.id}-${next.bidder_id}`,
          metadata: { reason },
        },
      },
    });

    await appendAuctionOutboxEvent(client, {
      aggregateId: auction.id,
      eventType: 'auction_sold_awaiting_payment',
      deduplicationKey: `nt:auction-sc-offer-seller-${auction.id}-${next.bidder_id}`,
      actorId,
      delivery: {
        delivery: 'notification',
        notification: {
          userId: auction.seller_id,
          title: 'Payment expired — second chance offered',
          body: `The winner of ${auction.title} didn't pay. We've offered it to the next bidder.`,
          eventType: 'auction_sold_awaiting_payment',
          payload: { auctionId: auction.id, event: 'auction_second_chance_seller' },
          route: { screen: 'AuctionDetail', params: { auctionId: auction.id } },
          idempotencyKey: `auction-sc-offer-seller-${auction.id}-${next.bidder_id}`,
          metadata: { reason },
        },
      },
    });

    return { outcome: 'offered', offeredToBidderId: next.bidder_id, paymentDeadlineAt: secondChanceDeadline };
  }

  // No eligible bidder remains — relist the item.
  await client.query(
    `
      UPDATE auctions
      SET status = 'payment_expired',
          winner_bidder_id = NULL,
          winner_bid_id = NULL,
          second_chance_offered_to = NULL,
          updated_at = NOW()
      WHERE id = $1
    `,
    [auction.id],
  );
  await client.query(
    `UPDATE listings SET status = 'active', pause_source = NULL, updated_at = NOW()
     WHERE id = $1 AND status = 'paused' AND pause_source = 'auction'`,
    [auction.listing_id],
  );

  await appendAuctionOutboxEvent(client, {
    aggregateId: auction.id,
    eventType: 'auction.payment_expired',
    // Relist is terminal for the chain — one emission per auction.
    deduplicationKey: `rt:auction.payment_expired:${auction.id}`,
    actorId,
    delivery: {
      delivery: 'realtime',
      topic: `auction:${auction.id}`,
      type: 'auction.payment_expired',
      event: {
        auctionId: auction.id,
        listingId: auction.listing_id,
        reason,
      },
      seq: true,
      version: 1,
    },
  });

  await appendAuctionOutboxEvent(client, {
    aggregateId: auction.id,
    eventType: 'auction_payment_expired',
    deduplicationKey: `nt:auction-sc-relist-${auction.id}`,
    actorId,
    delivery: {
      delivery: 'notification',
      notification: {
        userId: auction.seller_id,
        title: reason === 'second_chance_declined'
          ? 'Second chance declined — item relisted'
          : 'Payment expired — item relisted',
        body: reason === 'second_chance_declined'
          ? `The next bidder declined the second-chance offer for ${auction.title} and there are no other bidders. Your listing has been reactivated.`
          : `The winner of ${auction.title} didn't pay and there are no other bidders. Your listing has been reactivated.`,
        eventType: 'auction_payment_expired',
        payload: { auctionId: auction.id, event: 'auction_payment_expired_relist' },
        route: { screen: 'AuctionDetail', params: { auctionId: auction.id } },
        idempotencyKey: `auction-sc-relist-${auction.id}`,
        metadata: { reason },
      },
    },
  });

  return { outcome: 'relisted' };
}

export async function sweepExpiredAuctions(reason: 'interval' | 'manual'): Promise<number> {
  const client = await db.connect();
  let processed = 0;

  try {
    await client.query('BEGIN');

    // ── Pass 0: Fold due pre-bids into live ledgers ──
    // Scheduled lots that have opened (starts_at <= NOW()) carry their
    // pending absentee commitments into auction_bids in commitment
    // order — BEFORE pass 1 crowns anything, so a lot that opened and
    // closed inside one sweep gap still settles against the folded book.
    processed += await sweepPreBidFolds(client);

    // ── Pass 1: End expired auctions ──
    processed += await sweepEndedAuctions(client, reason);

    // ── Pass 2: Expire overdue payments ──
    processed += await sweepOverduePayments(client, reason);

    // ── Pass 3: Expire unanswered second-chance offers ──
    processed += await sweepExpiredSecondChanceOffers(client, reason);

    await client.query('COMMIT');

    if (processed === 0) {
      recordAuctionSettlement('no_action');
    } else {
      recordAuctionSettlement('settled');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    recordAuctionSettlement('failed');
    throw error;
  } finally {
    client.release();
  }

  // The settlement committed — now deliver what the transaction staged
  // in auction_outbox. Runs outside the tx lifecycle (never throws): a
  // drain failure leaves rows 'pending' for the next scheduled sweep tick,
  // and the processing lease reclaims rows a crashed drainer left claimed.
  // Drains on EVERY tick (even processed === 0) so rows orphaned by a
  // crashed earlier commit — or staged by the second-chance routes —
  // still flow.
  await drainAuctionOutboxAfterCommit('auction_sweep');
  return processed;
}

// ── Pass 0: Fold pending pre-bids on lots whose starts_at has passed ──

async function sweepPreBidFolds(client: SweepClient): Promise<number> {
  const due = await client.query<{ id: string; min_increment_gbp: string | null }>(
    `
      SELECT a.id, a.min_increment_gbp::text
      FROM auctions a
      WHERE a.starts_at <= NOW()
        AND a.cancelled_at IS NULL
        AND a.settled_at IS NULL
        AND a.winner_bidder_id IS NULL
        AND EXISTS (
          SELECT 1 FROM auction_prebids pb
          WHERE pb.auction_id = a.id
            AND pb.cancelled_at IS NULL
            AND pb.folded_at IS NULL
        )
      ORDER BY a.starts_at ASC
      FOR UPDATE OF a SKIP LOCKED
    `,
  );

  if (!due.rowCount) return 0;

  let count = 0;
  for (const auction of due.rows) {
    const folded = await foldDueAuctionPreBids(client, {
      auctionId: auction.id,
      minIncrementGbp: Number(auction.min_increment_gbp) || 0.01,
    });
    if (folded.rowsWritten === 0) continue;
    count += folded.foldedPreBids;

    // Public truth only — the folded book (price + count) is live-ledger
    // data; the pending count reads 0 from here on. Staged in the outbox
    // on `client` — a rollback in a later pass retracts the emit.
    const foldedEvent = {
      auctionId: auction.id,
      foldedPreBids: folded.foldedPreBids,
      currentBidGbp: folded.currentBidGbp,
      bidCount: folded.bidCount,
    };
    await appendAuctionOutboxEvent(client, {
      aggregateId: auction.id,
      eventType: 'auction.prebid.folded',
      deduplicationKey: `rt:auction.prebid.folded:${auction.id}:auction`,
      delivery: {
        delivery: 'realtime',
        topic: `auction:${auction.id}`,
        type: 'auction.prebid.folded',
        event: foldedEvent,
        seq: true,
        version: 1,
      },
    });
    await appendAuctionOutboxEvent(client, {
      aggregateId: auction.id,
      eventType: 'auction.prebid.folded',
      deduplicationKey: `rt:auction.prebid.folded:${auction.id}:auctions.market`,
      delivery: {
        delivery: 'realtime',
        topic: 'auctions.market',
        type: 'auction.prebid.folded',
        event: foldedEvent,
        seq: true,
        version: 1,
      },
    });
  }
  return count;
}

// ── Pass 1: End auctions whose ends_at has passed ──

async function sweepEndedAuctions(
  client: SweepClient,
  reason: 'interval' | 'manual',
): Promise<number> {
  const expiring = await client.query<{
    id: string;
    listing_id: string;
    seller_id: string;
    title: string;
    reserve_price_gbp: string | null;
  }>(
    `
      SELECT a.id, a.listing_id, a.seller_id, l.title, a.reserve_price_gbp::text
      FROM auctions a
      INNER JOIN listings l ON l.id = a.listing_id
      WHERE a.ends_at <= NOW()
        AND a.status IN ('live', 'upcoming')
        AND a.cancelled_at IS NULL
        AND a.settled_at IS NULL
      ORDER BY a.ends_at ASC
      FOR UPDATE SKIP LOCKED
    `,
  );

  if (!expiring.rowCount) return 0;

  let count = 0;
  for (const auction of expiring.rows) {
    const topBid = await client.query<{
      id: number;
      bidder_id: string;
      amount_gbp: string;
      auction_sequence: number;
    }>(
      `
        SELECT id, bidder_id, amount_gbp::text, auction_sequence
        FROM auction_bids
        WHERE auction_id = $1
          -- Retracted rows are dead ledger — a retracted bid can never win.
          AND retracted_at IS NULL
        -- Tie rule: equal amounts resolve to the NEWEST row (id DESC),
        -- matching the live leader read in the bid route so settlement
        -- crowns the bidder clients actually saw leading.
        ORDER BY amount_gbp DESC, id DESC
        LIMIT 1
      `,
      [auction.id],
    );

    const top = topBid.rows[0] ?? null;
    const topBidGbp = top ? Number(top.amount_gbp) : 0;
    const reserveGbp = auction.reserve_price_gbp !== null ? Number(auction.reserve_price_gbp) : null;

    // Reserve not met (or no bids at all with a reserve): no winner.
    const reserveNotMet = reserveGbp !== null && topBidGbp < reserveGbp;
    const noBids = !top;

    if (reserveNotMet || noBids) {
      // Mark as reserve_not_met and reactivate the listing.
      await client.query(
        `
          UPDATE auctions
          SET status = 'reserve_not_met', winner_bidder_id = NULL, winner_bid_id = NULL,
              updated_at = NOW()
          WHERE id = $1
        `,
        [auction.id],
      );
      await client.query(
        `UPDATE listings SET status = 'active', pause_source = NULL, updated_at = NOW()
         WHERE id = $1 AND status = 'paused' AND pause_source = 'auction'`,
        [auction.listing_id],
      );

      await appendAuctionOutboxEvent(client, {
        aggregateId: auction.id,
        eventType: 'auction.reserve_not_met',
        // reserve_not_met is terminal for this auction — one emission.
        deduplicationKey: `rt:auction.reserve_not_met:${auction.id}`,
        delivery: {
          delivery: 'realtime',
          topic: `auction:${auction.id}`,
          type: 'auction.reserve_not_met',
          event: {
            auctionId: auction.id,
            listingId: auction.listing_id,
            topBidGbp: top ? topBidGbp : null,
            reserveGbp,
            reason,
          },
          seq: true,
          version: 1,
        },
      });

      // Notify seller
      await appendAuctionOutboxEvent(client, {
        aggregateId: auction.id,
        eventType: 'auction_reserve_not_met',
        deduplicationKey: `nt:auction-reserve-not-met-seller-${auction.id}`,
        delivery: {
          delivery: 'notification',
          notification: {
            userId: auction.seller_id,
            title: 'Reserve not met',
            body: top
              ? `${auction.title} ended at £${topBidGbp.toFixed(2)} — below your reserve of £${reserveGbp!.toFixed(2)}. Relist or accept the highest bid.`
              : `${auction.title} ended with no bids. You can relist it.`,
            eventType: 'auction_reserve_not_met',
            payload: { auctionId: auction.id, listingId: auction.listing_id, event: 'auction_reserve_not_met' },
            route: { screen: 'AuctionDetail', params: { auctionId: auction.id } },
            idempotencyKey: `auction-reserve-not-met-seller-${auction.id}`,
            metadata: { reason },
          },
        },
      });

      // Notify all bidders that the auction ended without a sale
      if (top) {
        const allBidders = await client.query<{ bidder_id: string }>(
          `SELECT DISTINCT bidder_id FROM auction_bids WHERE auction_id = $1 AND retracted_at IS NULL`,
          [auction.id],
        );
        for (const row of allBidders.rows) {
          await appendAuctionOutboxEvent(client, {
            aggregateId: auction.id,
            eventType: 'auction_reserve_not_met',
            deduplicationKey: `nt:auction-reserve-not-met-bidder-${auction.id}-${row.bidder_id}`,
            delivery: {
              delivery: 'notification',
              notification: {
                userId: row.bidder_id,
                title: 'Auction ended',
                body: `${auction.title} ended. Reserve not met — the item was not sold.`,
                eventType: 'auction_reserve_not_met',
                payload: { auctionId: auction.id, event: 'auction_reserve_not_met_bidder' },
                route: { screen: 'AuctionDetail', params: { auctionId: auction.id } },
                idempotencyKey: `auction-reserve-not-met-bidder-${auction.id}-${row.bidder_id}`,
                metadata: { reason },
              },
            },
          });
        }
      }
      count += 1;
      continue;
    }

    // Reserve met (or no reserve): set winner and await payment.
    // The winner's payment window is measured by the database, not by this
    // worker: pass 2 expires it with `payment_deadline_at <= NOW()`, so a
    // window built from the process clock is 72 hours plus or minus whatever
    // this host is off by, and a winner who paid inside the window they were
    // told could find the win already released.
    const sweepNow = await readDatabaseNow(client);
    const paymentDeadline = new Date(
      sweepNow.getTime() + PAYMENT_DEADLINE_HOURS * 3600_000,
    ).toISOString();
    await client.query(
      `
        UPDATE auctions
        SET status = 'awaiting_payment',
            winner_bidder_id = $2,
            winner_bid_id = $3,
            payment_deadline_at = $4,
            updated_at = NOW()
        WHERE id = $1
      `,
      [auction.id, top!.bidder_id, top!.id, paymentDeadline],
    );

    // Do NOT mark listing as sold — payment must be confirmed first.
    // Do NOT post ledger entries — deferred to payment confirmation.

    // Keyed by the winning bid id — a second-chance accept later emits the
    // same event type for a DIFFERENT bid row and must not dedupe against
    // this emission.
    await appendAuctionOutboxEvent(client, {
      aggregateId: auction.id,
      eventType: 'auction.awaiting_payment',
      deduplicationKey: `rt:auction.awaiting_payment:${auction.id}:${top!.id}`,
      delivery: {
        delivery: 'realtime',
        topic: `auction:${auction.id}`,
        type: 'auction.awaiting_payment',
        event: {
          auctionId: auction.id,
          listingId: auction.listing_id,
          winnerBidderId: top!.bidder_id,
          winnerAmountGbp: topBidGbp,
          paymentDeadlineAt: paymentDeadline,
          auctionSequence: top!.auction_sequence,
          reason,
        },
        seq: true,
        version: 1,
      },
    });

    // Notify winner — keyed per winner so outbox replays collapse on the
    // notification_events idempotency upsert rather than double-notifying.
    await appendAuctionOutboxEvent(client, {
      aggregateId: auction.id,
      eventType: 'auction_won',
      deduplicationKey: `nt:auction-won-${auction.id}-${top!.bidder_id}`,
      delivery: {
        delivery: 'notification',
        notification: {
          userId: top!.bidder_id,
          title: 'You won the auction',
          body: `You won ${auction.title} at £${topBidGbp.toFixed(2)}. Pay by ${new Date(paymentDeadline).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} to complete your purchase.`,
          eventType: 'auction_won',
          payload: {
            auctionId: auction.id,
            listingId: auction.listing_id,
            event: 'auction_won',
            paymentDeadlineAt: paymentDeadline,
          },
          route: { screen: 'AuctionDetail', params: { auctionId: auction.id } },
          idempotencyKey: `auction-won-${auction.id}-${top!.bidder_id}`,
          metadata: { reason },
        },
      },
    });

    // Notify seller
    await appendAuctionOutboxEvent(client, {
      aggregateId: auction.id,
      eventType: 'auction_sold_awaiting_payment',
      deduplicationKey: `nt:auction-awaiting-payment-seller-${auction.id}`,
      delivery: {
        delivery: 'notification',
        notification: {
          userId: auction.seller_id,
          title: 'Auction sold — awaiting payment',
          body: `${auction.title} sold at £${topBidGbp.toFixed(2)}. Awaiting buyer payment.`,
          eventType: 'auction_sold_awaiting_payment',
          payload: { auctionId: auction.id, listingId: auction.listing_id, event: 'auction_sold_awaiting_payment' },
          route: { screen: 'AuctionDetail', params: { auctionId: auction.id } },
          idempotencyKey: `auction-awaiting-payment-seller-${auction.id}`,
          metadata: { reason },
        },
      },
    });

    count += 1;
  }

  return count;
}

// ── Pass 2: Expire overdue payments and offer second-chance ──

async function sweepOverduePayments(
  client: SweepClient,
  reason: 'interval' | 'manual',
): Promise<number> {
  const overdue = await client.query<{
    id: string;
    listing_id: string;
    seller_id: string;
    title: string;
    winner_bidder_id: string;
    winner_bid_id: number;
  }>(
    `
      SELECT a.id, a.listing_id, a.seller_id, l.title,
             a.winner_bidder_id, a.winner_bid_id
      FROM auctions a
      INNER JOIN listings l ON l.id = a.listing_id
      WHERE a.status = 'awaiting_payment'
        AND a.payment_deadline_at <= NOW()
        AND a.cancelled_at IS NULL
        AND a.settled_at IS NULL
      ORDER BY a.payment_deadline_at ASC
      FOR UPDATE SKIP LOCKED
    `,
  );

  if (!overdue.rowCount) return 0;

  let count = 0;
  for (const auction of overdue.rows) {
    // The winner who failed to pay is recorded in second_chance_declined_ids
    // so no later pass re-offers to them, then the chain advances to the
    // next-highest eligible bidder — or relists when bidders are exhausted.
    await advanceSecondChanceOffer({
      client,
      auction,
      excludeBidderId: auction.winner_bidder_id,
      reason,
    });
    count += 1;
  }

  return count;
}

// ── Pass 3: Expire unanswered second-chance offers ──
// An offer lives in status 'payment_expired' with second_chance_offered_to
// set; when the 24h deadline lapses without an accept, the recipient joins
// the declined set and the chain advances to the next eligible bidder — or
// the listing is relisted when no eligible bidder remains.

async function sweepExpiredSecondChanceOffers(
  client: SweepClient,
  reason: 'interval' | 'manual',
): Promise<number> {
  const expired = await client.query<{
    id: string;
    listing_id: string;
    seller_id: string;
    title: string;
    second_chance_offered_to: string;
  }>(
    `
      SELECT a.id, a.listing_id, a.seller_id, l.title,
             a.second_chance_offered_to
      FROM auctions a
      INNER JOIN listings l ON l.id = a.listing_id
      WHERE a.status = 'payment_expired'
        AND a.second_chance_offered_to IS NOT NULL
        AND a.payment_deadline_at <= NOW()
        AND a.cancelled_at IS NULL
        AND a.settled_at IS NULL
      ORDER BY a.payment_deadline_at ASC
      FOR UPDATE OF a SKIP LOCKED
    `,
  );

  if (!expired.rowCount) return 0;

  let count = 0;
  for (const auction of expired.rows) {
    await advanceSecondChanceOffer({
      client,
      auction,
      excludeBidderId: auction.second_chance_offered_to,
      reason,
    });
    count += 1;
  }

  return count;
}
