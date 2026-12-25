import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  BUMP_PRICING,
  createListingBump,
  getActiveBumpForListing,
  getLatestBumpForListing,
  settleBumpLifecycle,
  type ListingBumpRow,
} from '../lib/listingBumps.js';

// ---------------------------------------------------------------------------
// Listing Bump routes (migration 423).
//
//   POST /listings/:id/bump    — one-off paid re-surfacing (auth, owner)
//   GET  /listings/:id/bump    — owner bump state + the pricing table
//   GET  /seller/bump-pricing  — the fee table, so no UI ever hardcodes it
//
// The bump is the one-off counterpart of the daily-fee Sponsored placements
// (routes/promotions.ts, migration 301): it puts the listing back at the top
// of the discovery feed for a fixed window and stamps an honest "Bumped"
// marker for exactly that window. Charge + row commit in one transaction —
// a bump that cannot pay is never created.
// ---------------------------------------------------------------------------

type ListingBumpRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
};

const bumpCreateSchema = z.object({
  durationDays: z.union([z.literal(1), z.literal(3), z.literal(7)]).default(7),
  /** Optional client replay key — a retried POST returns the original bump. */
  idempotencyKey: z.string().min(8).max(120).optional(),
});

const bumpParamsSchema = z.object({
  id: z.string().min(1).max(120),
});

function toBumpPayload(row: ListingBumpRow) {
  return {
    id: row.id,
    listingId: row.listing_id,
    sellerId: row.seller_id,
    priceMinor: Number(row.price_minor),
    durationDays: Number(row.duration_days),
    chargedAt: row.charged_at,
    expiresAt: row.expires_at,
    status: row.status,
  };
}

function pricingPayload() {
  return BUMP_PRICING.map((p) => ({
    durationDays: p.durationDays,
    priceMinor: p.priceMinor,
    priceGbp: (p.priceMinor / 100).toFixed(2),
  }));
}

export const registerListingBumpRoutes = ({
  app,
  db,
}: ListingBumpRouteDependencies): void => {
  app.get('/seller/bump-pricing', async (_request, reply) => {
    // The fee table is public — a seller sees the price BEFORE auth-gating
    // any action, same posture as the help/fees surfaces.
    reply.send({ ok: true, pricing: pricingPayload() });
  });

  app.post('/listings/:id/bump', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const sellerId = request.authUser.userId;

    const params = bumpParamsSchema.safeParse(request.params);
    if (!params.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid listing id' };
    }

    let body: z.infer<typeof bumpCreateSchema>;
    try {
      body = bumpCreateSchema.parse(request.body ?? {});
    } catch (err) {
      reply.code(400);
      const first = err instanceof z.ZodError ? err.issues[0]?.message : undefined;
      return {
        ok: false,
        error:
          first ??
          `Expected { durationDays ${BUMP_PRICING.map((p) => p.durationDays).join('|')} (default 7) }`,
      };
    }

    // Lazy expiry settle first — a stale 'active' status never lets an
    // expired bump block the new one or serve a boost.
    await settleBumpLifecycle(db);

    const outcome = await createListingBump(db, {
      listingId: params.data.id,
      sellerId,
      durationDays: body.durationDays,
      idempotencyKey: body.idempotencyKey ?? null,
    });

    switch (outcome.status) {
      case 'charged':
      case 'replayed': {
        const payload = toBumpPayload(outcome.bump);
        return outcome.status === 'replayed'
          ? { ok: true, bump: payload, replayed: true }
          : { ok: true, bump: payload };
      }
      case 'listing_not_found':
        reply.code(404);
        return { ok: false, error: 'Listing not found' };
      case 'not_owner':
        reply.code(403);
        return { ok: false, error: 'You can only bump your own listings' };
      case 'listing_not_bumpable':
        reply.code(409);
        return {
          ok: false,
          code: 'LISTING_NOT_BUMPABLE',
          error: `Only active listings can be bumped (current status: ${outcome.listingStatus})`,
        };
      case 'seller_restricted':
        reply.code(403);
        return {
          ok: false,
          code: 'SELLER_RESTRICTED',
          error: 'Your account cannot run paid placements right now',
        };
      case 'already_active':
        reply.code(409);
        return {
          ok: false,
          code: 'BUMP_ALREADY_ACTIVE',
          error: 'This listing already has an active bump',
          bump: toBumpPayload(outcome.bump),
        };
      case 'insufficient_balance':
        reply.code(402);
        return {
          ok: false,
          code: 'INSUFFICIENT_BALANCE',
          error:
            'Your available balance cannot cover the bump fee. ' +
            'The bump was not created.',
          availableMinor: outcome.availableMinor,
          requiredMinor: outcome.requiredMinor,
        };
    }
  });

  app.get('/listings/:id/bump', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const sellerId = request.authUser.userId;

    const params = bumpParamsSchema.safeParse(request.params);
    if (!params.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid listing id' };
    }

    // Owner gate BEFORE any state read — bump history is seller-private.
    const listingResult = await db.query<{ seller_id: string }>(
      `SELECT seller_id FROM listings WHERE id = $1`,
      [params.data.id]
    );
    const listing = listingResult.rows[0];
    if (!listing) {
      reply.code(404);
      return { ok: false, error: 'Listing not found' };
    }
    if (listing.seller_id !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only view bump state for your own listings' };
    }

    await settleBumpLifecycle(db);
    const active = await getActiveBumpForListing(db, params.data.id);
    const latest = await getLatestBumpForListing(db, params.data.id);

    reply.send({
      ok: true,
      active: active ? toBumpPayload(active) : null,
      latest: latest ? toBumpPayload(latest) : null,
      pricing: pricingPayload(),
    });
  });
};