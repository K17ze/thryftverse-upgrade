/**
 * Listing lifecycle endpoints — sellflow-v2 BE2.
 *
 * eBay row-verb parity (GAP #4/#5/#9; R2 §2-§4; R4 #1/#5):
 *
 *   POST /listings/:id/relist    — seller-owned 'sold'/'paused' source →
 *     clone into a NEW listing (validateListingActivation decides
 *     'draft' vs the publish risk gate's 'active'/'risk_pending');
 *     relisted_from_id links the clone to the source; server-side
 *     listing_images + media_bindings copy; watchers/views/history are
 *     NOT copied (fieldsCopied / fieldsNotCopied tell the truth).
 *   POST /listings/:id/duplicate — seller-owned any non-deleted source →
 *     clone into 'draft' ("Sell similar" backend; NULL lineage).
 *   POST /listings/:id/schedule  — draft/scheduled → 'scheduled' with
 *     scheduled_at validated by BE1's validateScheduledAt (≤21d cap).
 *   POST /listings/:id/unschedule — 'scheduled' → 'draft', clears
 *     scheduled_at.
 *
 * Cross-dependency note (per brief): validateScheduledAt +
 * LISTING_AUTO_RELIST_MAX_LIMIT come from lib/listingCommerceFields.ts —
 * BE1's module. This file codes against those named exports; migration
 * 394 (relisted_from_id + listing_lifecycle_idempotency) is BE2's own.
 *
 * Idempotency: every POST accepts an optional `idempotencyKey` (min 4
 * chars) in the body. Claims land in listing_lifecycle_idempotency
 * inside the mutation transaction — the same claim-then-store pattern
 * index.ts runs against auction_transaction_idempotency (047). A replay
 * returns the stored response; a reused key with a different payload
 * 409s IDEMPOTENCY_PAYLOAD_MISMATCH.
 *
 * Auth: request.authUser populated by the global preHandler — these
 * routes enforce `seller_id = actor` (admin excepted) exactly like the
 * seller-hub command surface.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import {
  buildActivationValues,
  cloneListingRow,
  computeFieldsCopied,
  evaluatePublishGate,
  FIELDS_NOT_COPIED,
  loadListingForClone,
  loadListingImageUrls,
  recordPublishExecution,
  type ListingPublishRiskDecision,
  type ListingPublishRiskEvaluator,
  type ListingSourceRow,
} from '../lib/listingClone.js';
import { validateListingActivation } from '../lib/listingCategoryPolicy.js';
import { validateScheduledAt } from '../lib/listingCommerceFields.js';

// ── Types + schemas ──────────────────────────────────────────────────────

type LifecycleOperation = 'relist' | 'duplicate' | 'schedule' | 'unschedule';

export type ListingLifecycleRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  /**
   * Test seam — the publish-risk evaluator for relist activations.
   * Production leaves it unset; lib/listingClone lazily wires the real
   * 'listing.publish.requested' evaluation (same dependency set the
   * command service resolves).
   */
  evaluatePublishRisk?: ListingPublishRiskEvaluator;
  /**
   * Post-commit side-effect seam for a clone that landed 'active'
   * (saved-search alerts, shop-boost enrolment, search-index sync). The
   * default performs the real fan-out lazily; tests inject a recorder.
   */
  onListingActivated?: (input: {
    listingId: string;
    sellerId: string;
    request: { log: FastifyInstance['log'] };
  }) => void;
};

const paramsSchema = z.object({ listingId: z.string().min(1).max(160) });

const idempotencyKeySchema = z
  .string()
  .min(4)
  .max(160)
  .optional();

const relistBodySchema = z
  .object({ idempotencyKey: idempotencyKeySchema })
  .passthrough()
  .nullish();

const scheduleBodySchema = z.object({
  scheduledAt: z.unknown(),
  idempotencyKey: idempotencyKeySchema,
});

const simpleBodySchema = z
  .object({ idempotencyKey: idempotencyKeySchema })
  .passthrough()
  .nullish();

/**
 * Statuses a manual relist may resurrect. 'sold' is the eBay canonical
 * case (Unsold/Ended relist); 'paused' covers a seller-hidden listing
 * whose owner wants a fresh row rather than a resume. Our enum carries
 * no 'ended' status — fixed-price listings never expire and auctions end
 * the AUCTION, not the listing (R4 §L) — so 'ended' is not a state we can
 * match; paused is its honest equivalent.
 */
const RELISTABLE_STATUSES: ReadonlySet<string> = new Set(['sold', 'paused']);

// ── Idempotency (claim-then-store — mirrors the auction 047 pattern) ────

interface LifecycleIdempotencyClaim {
  claimed: boolean;
  existing?: {
    responseStatus: number;
    responseBody: Record<string, unknown>;
    requestHash: string;
  };
}

async function claimLifecycleIdempotency(
  client: PoolClient,
  opts: {
    idempotencyKey: string;
    operation: LifecycleOperation;
    listingId: string;
    userId: string;
    requestHash: string;
  },
): Promise<LifecycleIdempotencyClaim> {
  const result = await client.query<{
    id: number;
    response_status: number;
    response_body: Record<string, unknown> | null;
    request_hash: string;
  }>(
    `
      INSERT INTO listing_lifecycle_idempotency
        (idempotency_key, operation_type, listing_id, user_id,
         request_hash, response_status, response_body)
      VALUES ($1, $2, $3, $4, $5, 200, '{}'::jsonb)
      ON CONFLICT (listing_id, user_id, operation_type, idempotency_key)
      DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
      RETURNING id, response_status, response_body, request_hash
    `,
    [opts.idempotencyKey, opts.operation, opts.listingId, opts.userId, opts.requestHash],
  );
  const row = result.rows[0];
  const isEmptyBody = !row.response_body || Object.keys(row.response_body).length === 0;
  if (isEmptyBody) return { claimed: true };
  return {
    claimed: false,
    existing: {
      responseStatus: row.response_status,
      responseBody: row.response_body ?? {},
      requestHash: row.request_hash,
    },
  };
}

async function storeLifecycleIdempotencyResponse(
  client: PoolClient,
  opts: {
    idempotencyKey: string;
    operation: LifecycleOperation;
    listingId: string;
    userId: string;
    responseStatus: number;
    responseBody: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `
      UPDATE listing_lifecycle_idempotency
         SET response_status = $2, response_body = $3::jsonb
       WHERE idempotency_key = $1
         AND listing_id = $4
         AND user_id = $5
         AND operation_type = $6
    `,
    [
      opts.idempotencyKey,
      opts.responseStatus,
      JSON.stringify(opts.responseBody),
      opts.listingId,
      opts.userId,
      opts.operation,
    ],
  );
}

function lifecycleRequestHash(input: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

// ── Post-commit activation fan-out ───────────────────────────────────────
//
// A clone that landed 'active' triggers the same three side effects a
// freshly published listing does in index.ts: saved-search alert
// evaluation, shop-boost auto-enrolment, search-index sync. All lazy
// imports so this module stays worker-safe and test-light; every failure
// is logged, never thrown — the listing write is durable.

function defaultOnListingActivated(db: Pool) {
  return (input: {
    listingId: string;
    sellerId: string;
    request: { log: FastifyInstance['log'] };
  }) => {
    const { listingId, sellerId, request } = input;
    void (async () => {
      const [{ evaluateSavedSearchAlertsForListing }, { queueUserNotification }] =
        await Promise.all([
          import('./savedSearches.js'),
          import('../lib/workerRuntime.js'),
        ]);
      await evaluateSavedSearchAlertsForListing({
        db,
        listingId,
        queueNotification: queueUserNotification,
      });
    })().catch((matchError) => {
      request.log.error(
        { err: matchError, listingId },
        'Failed to evaluate saved-search alerts after lifecycle activation',
      );
    });
    void (async () => {
      const { enrolListingInActiveShopBoost } = await import('../lib/promotionServing.js');
      await enrolListingInActiveShopBoost(db, sellerId, listingId);
    })().catch((enrolError) => {
      request.log.error(
        { err: enrolError, listingId },
        'Failed to enrol lifecycle-activated listing in shop boost',
      );
    });
    void (async () => {
      const { syncSingleListing } = await import('../lib/searchSync.js');
      await syncSingleListing(db, listingId);
    })().catch((syncError) => {
      request.log.error(
        { err: syncError, listingId },
        'Failed to sync lifecycle-activated listing to search index',
      );
    });
    void (async () => {
      const { enqueueOutboxDrainJob } = await import('../lib/queues.js');
      await enqueueOutboxDrainJob('after_commit');
    })().catch((drainError) => {
      request.log.error(
        { err: drainError, listingId },
        'Failed to enqueue outbox drain after lifecycle activation',
      );
    });
  };
}

// ── Shared clone-response plumbing ───────────────────────────────────────

interface CloneResponseBody extends Record<string, unknown> {
  ok: true;
  listingId: string;
  status: string;
  fieldsCopied: string[];
  fieldsNotCopied: readonly string[];
  missingRequired?: string[];
}

export const registerListingLifecycleRoutes = ({
  app,
  db,
  evaluatePublishRisk,
  onListingActivated,
}: ListingLifecycleRouteDependencies): void => {
  const notifyActivated = onListingActivated ?? defaultOnListingActivated(db);

  const actorContext = (request: {
    authUser?: { userId: string; role?: string };
  }): { userId: string; isAdmin: boolean } | null => {
    if (!request.authUser) return null;
    return {
      userId: request.authUser.userId,
      isAdmin: request.authUser.role === 'admin',
    };
  };

  const canOperate = (source: ListingSourceRow, actor: { userId: string; isAdmin: boolean }) =>
    source.seller_id === actor.userId || actor.isAdmin;

  // ── POST /listings/:listingId/relist ─────────────────────────────────
  //
  // ended/sold/paused → NEW listing. 'ended' is not a status in our enum
  // (R4 §L) — 'paused' is the seller-hidden equivalent; 'sold' is the
  // canonical Unsold/Ended relist. Clone → activate if the content still
  // satisfies the category policy AND the publish risk gate allows, else
  // 'draft' (incomplete) or 'risk_pending' (held).
  app.post(
    '/listings/:listingId/relist',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const actor = actorContext(request);
      if (!actor) {
        reply.code(401);
        return { ok: false, error: 'Unauthorized' };
      }
      const { listingId } = paramsSchema.parse(request.params);
      const body = relistBodySchema.parse(request.body ?? {}) ?? {};

      // ── Preflight (unlocked): existence, ownership, status, activation
      //    readiness — the same gates run again on the locked row inside
      //    the transaction before anything writes. ──
      const preflight = await loadListingForClone(db, listingId);
      if (!preflight || preflight.status === 'deleted') {
        reply.code(404);
        return { ok: false, error: 'Listing not found' };
      }
      if (!canOperate(preflight, actor)) {
        reply.code(403);
        return {
          ok: false,
          error: 'Only the seller can relist this listing',
          code: 'FORBIDDEN_OWNERSHIP',
        };
      }
      if (!RELISTABLE_STATUSES.has(preflight.status)) {
        reply.code(409);
        return {
          ok: false,
          error: `A '${preflight.status}' listing cannot be relisted — relist applies to sold or paused listings`,
          code: 'LISTING_NOT_RELISTABLE',
          currentStatus: preflight.status,
        };
      }

      const imageUrls = await loadListingImageUrls(db, listingId);
      const activation = validateListingActivation(
        buildActivationValues(preflight, imageUrls),
      );

      // ── Publish risk gate (only when the clone would go public). Runs
      //    before the mutation transaction, matching the POST /listings
      //    ordering — a 'deny' refuses the relist outright. ──
      let cloneStatus: 'draft' | 'active' | 'risk_pending' = 'draft';
      let publishDecision: ListingPublishRiskDecision | null = null;
      if (activation.valid) {
        const gate = await evaluatePublishGate({
          db,
          evaluator: evaluatePublishRisk,
          listingId,
          sellerId: preflight.seller_id,
          priceGbp: Number(preflight.price_gbp ?? 0),
          headers: request.headers as Record<string, string | string[] | undefined>,
          ip: request.ip,
          context: { reason: 'relist', sourceListingId: listingId },
        });
        publishDecision = gate.decision;
        if (gate.outcome === 'deny') {
          await recordPublishExecution(db, publishDecision, listingId);
          reply.code(403);
          return {
            ok: false,
            error: 'Listing cannot be published',
            code: 'RISK_PUBLISH_DENIED',
          };
        }
        cloneStatus = gate.status;
      }

      const requestHash = lifecycleRequestHash({
        operation: 'relist',
        listingId,
        // Body carries only the idempotency key — the hash pins the
        // operation+target, so a reused key on a different listing or verb
        // mismatches.
      });

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const source = await loadListingForClone(client, listingId, { forUpdate: true });
        if (!source || source.status === 'deleted') {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Listing not found' };
        }
        if (!canOperate(source, actor)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return {
            ok: false,
            error: 'Only the seller can relist this listing',
            code: 'FORBIDDEN_OWNERSHIP',
          };
        }
        if (!RELISTABLE_STATUSES.has(source.status)) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: `A '${source.status}' listing cannot be relisted`,
            code: 'LISTING_NOT_RELISTABLE',
            currentStatus: source.status,
          };
        }

        if (body.idempotencyKey) {
          const claim = await claimLifecycleIdempotency(client, {
            idempotencyKey: body.idempotencyKey,
            operation: 'relist',
            listingId,
            userId: actor.userId,
            requestHash,
          });
          if (!claim.claimed) {
            if (claim.existing!.requestHash !== requestHash) {
              await client.query('ROLLBACK');
              reply.code(409);
              return {
                ok: false,
                error: 'idempotencyKey was already used with a different request body',
                code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
              };
            }
            await client.query('COMMIT');
            reply.code(claim.existing!.responseStatus);
            return claim.existing!.responseBody;
          }
        }

        // Re-validate on the locked row — a concurrent edit could have
        // emptied a required field since preflight. A now-incomplete
        // source clones to 'draft'; the risk outcome still stands for
        // complete sources.
        const lockedActivation = validateListingActivation(
          buildActivationValues(source, imageUrls),
        );
        const effectiveStatus = lockedActivation.valid ? cloneStatus : 'draft';

        const clone = await cloneListingRow(client, source, {
          targetStatus: effectiveStatus,
          relistedFromId: listingId,
          restoreQuantity: true,
        });
        const fieldsCopied = computeFieldsCopied(source);
        if (clone.mediaCopied > 0) fieldsCopied.push('media');

        const responseBody: CloneResponseBody = {
          ok: true,
          listingId: clone.listingId,
          status: clone.status,
          fieldsCopied,
          fieldsNotCopied: FIELDS_NOT_COPIED,
          ...(lockedActivation.missingRequired.length > 0
            ? { missingRequired: lockedActivation.missingRequired }
            : {}),
        };

        await appendDomainEvent(client, {
          aggregateType: 'listing',
          aggregateId: clone.listingId,
          eventType: 'listing.relisted',
          actorId: actor.userId,
          correlationId: request.id,
          deduplicationKey: `listing.relisted:${clone.listingId}`,
          payload: {
            sourceListingId: listingId,
            listingId: clone.listingId,
            status: clone.status,
            fieldsCopied,
          },
        });

        if (body.idempotencyKey) {
          await storeLifecycleIdempotencyResponse(client, {
            idempotencyKey: body.idempotencyKey,
            operation: 'relist',
            listingId,
            userId: actor.userId,
            responseStatus: 201,
            responseBody,
          });
        }

        await client.query('COMMIT');

        if (clone.status === 'active') {
          notifyActivated({
            listingId: clone.listingId,
            sellerId: source.seller_id,
            request,
          });
          // Buyers who asked about the SOURCE listing are the only audience
          // for a relist — they requested exactly this event. Fire-and-forget
          // like the activation fan-out: the clone write is durable, and a
          // notification failure is logged, never thrown.
          void (async () => {
            const [{ notifyInterestedBuyersOfRelist }, { queueUserNotification }] =
              await Promise.all([
                import('./listingInterest.js'),
                import('../lib/workerRuntime.js'),
              ]);
            await notifyInterestedBuyersOfRelist({
              db,
              sourceListingId: listingId,
              cloneListingId: clone.listingId,
              title: preflight.title,
              priceGbp: Number(preflight.price_gbp ?? 0),
              imageUrl: preflight.image_url,
              sellerId: source.seller_id,
              queueNotification: queueUserNotification,
            });
          })().catch((interestError) => {
            request.log.error(
              { err: interestError, listingId, cloneId: clone.listingId },
              'Failed to notify interested buyers after relist',
            );
          });
        }
        await recordPublishExecution(db, publishDecision, clone.listingId);

        reply.code(201);
        return responseBody;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  );

  // ── POST /listings/:listingId/duplicate ──────────────────────────────
  //
  // "Sell similar" backend (GAP #4): any non-deleted seller-owned listing
  // → clone into 'draft'. No lineage (sell-similar claims no continuity),
  // no activation gate — a draft is private until published through the
  // normal paths which re-run every check.
  app.post(
    '/listings/:listingId/duplicate',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const actor = actorContext(request);
      if (!actor) {
        reply.code(401);
        return { ok: false, error: 'Unauthorized' };
      }
      const { listingId } = paramsSchema.parse(request.params);
      const body = simpleBodySchema.parse(request.body ?? {}) ?? {};

      const preflight = await loadListingForClone(db, listingId);
      if (!preflight || preflight.status === 'deleted') {
        reply.code(404);
        return { ok: false, error: 'Listing not found' };
      }
      if (!canOperate(preflight, actor)) {
        reply.code(403);
        return {
          ok: false,
          error: 'Only the seller can duplicate this listing',
          code: 'FORBIDDEN_OWNERSHIP',
        };
      }

      const requestHash = lifecycleRequestHash({ operation: 'duplicate', listingId });

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const source = await loadListingForClone(client, listingId, { forUpdate: true });
        if (!source || source.status === 'deleted') {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Listing not found' };
        }
        if (!canOperate(source, actor)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return {
            ok: false,
            error: 'Only the seller can duplicate this listing',
            code: 'FORBIDDEN_OWNERSHIP',
          };
        }

        if (body.idempotencyKey) {
          const claim = await claimLifecycleIdempotency(client, {
            idempotencyKey: body.idempotencyKey,
            operation: 'duplicate',
            listingId,
            userId: actor.userId,
            requestHash,
          });
          if (!claim.claimed) {
            if (claim.existing!.requestHash !== requestHash) {
              await client.query('ROLLBACK');
              reply.code(409);
              return {
                ok: false,
                error: 'idempotencyKey was already used with a different request body',
                code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
              };
            }
            await client.query('COMMIT');
            reply.code(claim.existing!.responseStatus);
            return claim.existing!.responseBody;
          }
        }

        const clone = await cloneListingRow(client, source, {
          targetStatus: 'draft',
          relistedFromId: null,
        });
        const fieldsCopied = computeFieldsCopied(source);
        if (clone.mediaCopied > 0) fieldsCopied.push('media');

        const responseBody: CloneResponseBody = {
          ok: true,
          listingId: clone.listingId,
          status: 'draft',
          fieldsCopied,
          fieldsNotCopied: FIELDS_NOT_COPIED,
        };

        await appendDomainEvent(client, {
          aggregateType: 'listing',
          aggregateId: clone.listingId,
          eventType: 'listing.duplicated',
          actorId: actor.userId,
          correlationId: request.id,
          deduplicationKey: `listing.duplicated:${clone.listingId}`,
          payload: {
            sourceListingId: listingId,
            listingId: clone.listingId,
            fieldsCopied,
          },
        });

        if (body.idempotencyKey) {
          await storeLifecycleIdempotencyResponse(client, {
            idempotencyKey: body.idempotencyKey,
            operation: 'duplicate',
            listingId,
            userId: actor.userId,
            responseStatus: 201,
            responseBody,
          });
        }

        await client.query('COMMIT');
        reply.code(201);
        return responseBody;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  );

  // ── POST /listings/:listingId/schedule ───────────────────────────────
  //
  // draft → 'scheduled' + scheduled_at (eBay ≤21d cap via BE1's
  // validateScheduledAt). Re-scheduling an already-scheduled listing
  // moves the go-live — the schedule write is an upsert, matching eBay's
  // editable-while-queued grammar (R2 §4).
  app.post(
    '/listings/:listingId/schedule',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const actor = actorContext(request);
      if (!actor) {
        reply.code(401);
        return { ok: false, error: 'Unauthorized' };
      }
      const { listingId } = paramsSchema.parse(request.params);
      const body = scheduleBodySchema.parse(request.body ?? {});

      const scheduled = validateScheduledAt(body.scheduledAt);
      if (!scheduled.ok) {
        reply.code(422);
        return {
          ok: false,
          error: scheduled.error.message,
          code: scheduled.error.code,
          field: scheduled.error.field,
        };
      }

      const requestHash = lifecycleRequestHash({
        operation: 'schedule',
        listingId,
        scheduledAt: scheduled.value,
      });

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const source = await loadListingForClone(client, listingId, { forUpdate: true });
        if (!source || source.status === 'deleted') {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Listing not found' };
        }
        if (!canOperate(source, actor)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return {
            ok: false,
            error: 'Only the seller can schedule this listing',
            code: 'FORBIDDEN_OWNERSHIP',
          };
        }
        if (!['draft', 'scheduled'].includes(source.status)) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: `A '${source.status}' listing cannot be scheduled — only drafts can be scheduled`,
            code: 'LISTING_NOT_SCHEDULABLE',
            currentStatus: source.status,
          };
        }

        if (body.idempotencyKey) {
          const claim = await claimLifecycleIdempotency(client, {
            idempotencyKey: body.idempotencyKey,
            operation: 'schedule',
            listingId,
            userId: actor.userId,
            requestHash,
          });
          if (!claim.claimed) {
            if (claim.existing!.requestHash !== requestHash) {
              await client.query('ROLLBACK');
              reply.code(409);
              return {
                ok: false,
                error: 'idempotencyKey was already used with a different request body',
                code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
              };
            }
            await client.query('COMMIT');
            reply.code(claim.existing!.responseStatus);
            return claim.existing!.responseBody;
          }
        }

        await client.query(
          `UPDATE listings
              SET status = 'scheduled', scheduled_at = $2,
                  version = version + 1, updated_at = NOW()
            WHERE id = $1`,
          [listingId, scheduled.value],
        );

        // Honesty on the wire: scheduling does not require the draft to
        // be publishable yet (the sweep re-validates and skips on
        // failure), but the seller deserves to know NOW whether this
        // listing will actually activate when due.
        const imageUrls = await loadListingImageUrls(client, listingId);
        const readiness = validateListingActivation(
          buildActivationValues(source, imageUrls),
        );

        const responseBody: Record<string, unknown> = {
          ok: true,
          listingId,
          status: 'scheduled',
          scheduledAt: scheduled.value,
          activationReady: readiness.valid,
          ...(readiness.missingRequired.length > 0
            ? { missingRequired: readiness.missingRequired }
            : {}),
        };

        await appendDomainEvent(client, {
          aggregateType: 'listing',
          aggregateId: listingId,
          eventType: 'listing.scheduled',
          actorId: actor.userId,
          correlationId: request.id,
          deduplicationKey: `listing.scheduled:${listingId}:${scheduled.value}`,
          payload: {
            listingId,
            scheduledAt: scheduled.value,
            activationReady: readiness.valid,
          },
        });

        if (body.idempotencyKey) {
          await storeLifecycleIdempotencyResponse(client, {
            idempotencyKey: body.idempotencyKey,
            operation: 'schedule',
            listingId,
            userId: actor.userId,
            responseStatus: 200,
            responseBody,
          });
        }

        await client.query('COMMIT');
        return responseBody;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  );

  // ── POST /listings/:listingId/unschedule ─────────────────────────────
  //
  // 'scheduled' → 'draft', clears scheduled_at. Any other status 409s —
  // unscheduling something that was never queued is not a no-op we
  // pretend succeeded.
  app.post(
    '/listings/:listingId/unschedule',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const actor = actorContext(request);
      if (!actor) {
        reply.code(401);
        return { ok: false, error: 'Unauthorized' };
      }
      const { listingId } = paramsSchema.parse(request.params);
      const body = simpleBodySchema.parse(request.body ?? {}) ?? {};

      const requestHash = lifecycleRequestHash({ operation: 'unschedule', listingId });

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const source = await loadListingForClone(client, listingId, { forUpdate: true });
        if (!source || source.status === 'deleted') {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Listing not found' };
        }
        if (!canOperate(source, actor)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return {
            ok: false,
            error: 'Only the seller can unschedule this listing',
            code: 'FORBIDDEN_OWNERSHIP',
          };
        }
        if (source.status !== 'scheduled') {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: `Listing is not scheduled (current status: '${source.status}')`,
            code: 'LISTING_NOT_SCHEDULED',
            currentStatus: source.status,
          };
        }

        if (body.idempotencyKey) {
          const claim = await claimLifecycleIdempotency(client, {
            idempotencyKey: body.idempotencyKey,
            operation: 'unschedule',
            listingId,
            userId: actor.userId,
            requestHash,
          });
          if (!claim.claimed) {
            if (claim.existing!.requestHash !== requestHash) {
              await client.query('ROLLBACK');
              reply.code(409);
              return {
                ok: false,
                error: 'idempotencyKey was already used with a different request body',
                code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
              };
            }
            await client.query('COMMIT');
            reply.code(claim.existing!.responseStatus);
            return claim.existing!.responseBody;
          }
        }

        await client.query(
          `UPDATE listings
              SET status = 'draft', scheduled_at = NULL,
                  version = version + 1, updated_at = NOW()
            WHERE id = $1`,
          [listingId],
        );

        const responseBody: Record<string, unknown> = {
          ok: true,
          listingId,
          status: 'draft',
          scheduledAt: null,
        };

        await appendDomainEvent(client, {
          aggregateType: 'listing',
          aggregateId: listingId,
          eventType: 'listing.unscheduled',
          actorId: actor.userId,
          correlationId: request.id,
          deduplicationKey: `listing.unscheduled:${listingId}:${randomUUID()}`,
          payload: { listingId },
        });

        if (body.idempotencyKey) {
          await storeLifecycleIdempotencyResponse(client, {
            idempotencyKey: body.idempotencyKey,
            operation: 'unschedule',
            listingId,
            userId: actor.userId,
            responseStatus: 200,
            responseBody,
          });
        }

        await client.query('COMMIT');
        return responseBody;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  );
};

