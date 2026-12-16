import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { AuthenticatedUser } from '../lib/auth.js';
import { recordConsumerReport } from '../lib/safetyCaseService.js';
import { isPubliclyViewableListingStatus } from '../../../../packages/domain/listingStatus.js';
import { claimAnalyticsWindow, viewerDedupeKey } from '../lib/analyticsDedupe.js';
import { sanitizeTrafficSource } from '../lib/trafficSources.js';

// ── Listing interaction endpoints ──────────────────────────────────
//
// This module previously also exported registerListingRoutes — a dead
// mirror of the listing routes registered inline in index.ts. It was
// removed; mounting it would have crashed boot on duplicate
// registrations. This registrar exposes ONLY the endpoints that have no
// inline equivalent in index.ts, and is safe to mount alongside the
// inline listing routes without collisions. The frontend fires the
// interaction endpoints from the item-detail surface
// (trackListingView / trackListingInteraction) to feed the
// `interactions` table behind seller analytics. The report endpoint was
// moved here from index.ts so the report write could be bridged into the
// safety case graph atomically and exercised by route tests.

type ListingInteractionRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  readDb: Pool;
  optionalAuthenticate: (
    request: {
      headers: Record<string, string | string[] | undefined>;
      authUser?: AuthenticatedUser;
    },
    requestPath: string
  ) => Promise<void>;
  ensureUserExists: (userId: string) => Promise<void>;
};

export const registerListingInteractionRoutes = ({
  app,
  db,
  readDb,
  optionalAuthenticate,
  ensureUserExists,
}: ListingInteractionRouteDependencies) => {

// ── POST /listings/:listingId/view — record a listing view interaction ──
// Feeds the `interactions` table so seller analytics (views, conversion
// rate, top performers) have real data. Deduped server-side: one counted
// view per viewer per listing per 24h window (lib/analyticsDedupe.ts).
// Self-views (seller viewing own listing) are skipped.
app.post('/listings/:listingId/view', async (request, reply) => {
  const paramsSchema = z.object({ listingId: z.string().min(2) });
  const { listingId } = paramsSchema.parse(request.params);

  // Optional auth — anonymous views are still useful for aggregate counts.
  await optionalAuthenticate(request, '/listings/:listingId/view');
  const viewerUserId = (request as any).authUser?.userId as string | undefined;

  const bodySchema = z.object({
    idempotencyKey: z.string().min(4).max(200).optional(),
    qualified: z.boolean().optional(),
    // Client-declared traffic origin (migration 407). Deliberately unbounded
    // at the schema layer: ANY string is accepted and then sanitised against
    // the allow-list in lib/trafficSources.ts — an unrecognised value is
    // stored as NULL (the honest "origin unknown"), never a rejected write.
    // An analytics field must not be able to fail the viewing flow.
    source: z.string().optional(),
  });
  const body = bodySchema.parse(request.body ?? {});
  const source = sanitizeTrafficSource(body.source);

  // Verify the listing exists and is public
  const listingResult = await readDb.query<{ seller_id: string; status: string }>(
    `SELECT seller_id, status FROM listings WHERE id = $1 LIMIT 1`,
    [listingId],
  );
  if (!listingResult.rows[0]) {
    reply.code(404);
    return { ok: false, error: 'Listing not found' };
  }

  // Skip self-views — a seller viewing their own listing is not a
  // meaningful engagement signal for their analytics.
  if (viewerUserId && viewerUserId === listingResult.rows[0].seller_id) {
    return { ok: true, recorded: false, reason: 'self_view' };
  }

  // Only record views for public listings — the same gate the detail route applies,
  // so an interaction is never recorded for a row no buyer can be served.
  if (!isPubliclyViewableListingStatus(listingResult.rows[0].status)) {
    return { ok: true, recorded: false, reason: 'not_public' };
  }

  // Server-side dedupe window (lib/analyticsDedupe.ts): one counted view
  // per listing per viewer per 24h fixed window. This is the anti-
  // inflation guarantee — the previous `view_${id}_${Date.now()}_${random}`
  // default key was unique per call, so the interactions unique index
  // could never conflict and every PDP re-open counted. A view is not a
  // unique visitor: distinct viewers all count, and a returning viewer is
  // re-admitted once the window expires. Deduped views deliberately do
  // NOT write an interactions row — the seller-analytics readers count
  // those rows, so writing them would keep the inflation alive.
  const viewerKey = viewerDedupeKey(
    viewerUserId,
    request.ip,
    request.headers['x-forwarded-for'],
  );
  const counted = await claimAnalyticsWindow(db, {
    viewerKey,
    subjectType: 'listing_view',
    subjectId: listingId,
  });
  if (!counted) {
    // The call succeeded; the counter did not move. Reported honestly
    // instead of a blanket recorded:true.
    return { ok: true, recorded: false, reason: 'deduped' };
  }

  // Anonymous views record with a NULL user_id — still counted in
  // aggregate analytics. (A synthetic 'anon_<ip>' id used to be inserted
  // here, but interactions.user_id references users(id) so every insert
  // FK-violated and the endpoint lied about recorded:true.) Authed
  // viewers are existence-checked first — a JWT without a users row
  // fails the write path and reports recorded:false rather than lying.
  //
  // A client-supplied idempotency key still collapses accidental retries
  // via the interactions unique index; with no key the column stays NULL
  // (no unique-index dedupe — the server window above is the guarantee).
  const action = body.qualified ? 'qualified_detail_view' : 'view';
  const idempotencyKey = body.idempotencyKey ?? null;

  try {
    if (viewerUserId) {
      await ensureUserExists(viewerUserId);
    }
    const inserted = await db.query(
      `INSERT INTO interactions (user_id, listing_id, action, strength, idempotency_key, source, created_at)
       VALUES ($1, $2, $3, 1.0, $4, $5, NOW())
       ON CONFLICT DO NOTHING`,
      [viewerUserId ?? null, listingId, action, idempotencyKey, source],
    );
    if (!(inserted.rowCount ?? 0)) {
      // Same client key as an earlier write in this window (e.g. a retry
      // storm that beat the window claim): the row already exists, so
      // this call did not record a new view.
      return { ok: true, recorded: false, reason: 'deduped' };
    }
  } catch {
    // Best-effort — analytics must never break the viewing flow — but the
    // caller gets the truth: the write failed, so recorded is false.
    return { ok: true, recorded: false, reason: 'write_failed' };
  }

  return { ok: true, recorded: true };
});

// ── POST /listings/:listingId/interact — record a like/save/share ──
// Feeds the `interactions` table for seller analytics engagement metrics.
app.post('/listings/:listingId/interact', async (request, reply) => {
  const paramsSchema = z.object({ listingId: z.string().min(2) });
  const { listingId } = paramsSchema.parse(request.params);

  await optionalAuthenticate(request, '/listings/:listingId/interact');
  const userId = (request as any).authUser?.userId as string | undefined;

  if (!userId) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }

  const bodySchema = z.object({
    action: z.enum(['like', 'save', 'share']),
    idempotencyKey: z.string().min(4).max(200).optional(),
  });
  const body = bodySchema.parse(request.body ?? {});

  // Verify the listing exists
  const listingResult = await readDb.query<{ seller_id: string; status: string }>(
    `SELECT seller_id, status FROM listings WHERE id = $1 LIMIT 1`,
    [listingId],
  );
  if (!listingResult.rows[0]) {
    reply.code(404);
    return { ok: false, error: 'Listing not found' };
  }

  // Skip self-interactions
  if (userId === listingResult.rows[0].seller_id) {
    return { ok: true, recorded: false, reason: 'self_interaction' };
  }

  // The interactions CHECK constraint (migration 143) has no 'like' —
  // likes are stored as 'wishlist', which is what seller analytics count
  // (sellers.ts). Map the public vocabulary onto the stored one so a
  // 'like' write actually lands instead of CHECK-violating into the catch.
  const storedAction = body.action === 'like' ? 'wishlist' : body.action;
  // Same defect class as the view endpoint's old random default key: a
  // unique-per-call key can never conflict, so the (user_id,
  // idempotency_key) unique index never deduped. With no client key the
  // column stays NULL — a stable client key (the like path sends
  // `like_${id}`) now actually dedupes via the index.
  const idempotencyKey = body.idempotencyKey ?? null;

  try {
    await ensureUserExists(userId);
    await db.query(
      `INSERT INTO interactions (user_id, listing_id, action, strength, idempotency_key, created_at)
       VALUES ($1, $2, $3, 1.0, $4, NOW())
       ON CONFLICT DO NOTHING`,
      [userId, listingId, storedAction, idempotencyKey],
    );
  } catch {
    // Best-effort — but report the failure honestly.
    return { ok: true, recorded: false, reason: 'write_failed' };
  }

  return { ok: true, recorded: true };
});

// ── POST /listings/:listingId/report — consumer report → safety notice ──
// Moved here verbatim-in-contract from the inline index.ts handler. The
// report row and its safety notice now persist atomically via
// recordConsumerReport so a consumer report always enters the safety
// pipeline; the response additionally returns the notice id.
app.post('/listings/:listingId/report', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ listingId: z.string().min(2) });
  const bodySchema = z.object({
    reason: z.enum([
      'spam', 'inappropriate', 'counterfeit', 'unresponsive', 'harassment',
      'off_platform', 'hate_speech', 'prohibited', 'scam', 'misinformation',
      'privacy', 'impersonation', 'minor_safety', 'other',
    ]),
    details: z.string().trim().max(500).optional(),
    // Client-supplied dedupe key (migration 294): a retried submission
    // resolves the original report row instead of double-filing.
    idempotencyKey: z.string().min(2).max(200).optional(),
    // Native attaches uploaded evidence URIs. listing_reports.details is
    // CHECK-constrained to 500 chars, so URIs travel in the notice's
    // subject snapshot (JSONB, ops-visible) instead of folding into
    // details the way conversation/user reports do.
    evidence_uris: z.array(z.string().trim().min(1).max(2000)).max(6).optional(),
  });
  const { listingId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body);
  const listingResult = await db.query<{ seller_id: string; title: string; status: string }>(
    `SELECT seller_id, title, status FROM listings WHERE id = $1 LIMIT 1`,
    [listingId]
  );
  if (!listingResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Listing not found' };
  }
  if (listingResult.rows[0].seller_id === request.authUser.userId) {
    reply.code(403);
    return { ok: false, error: 'You cannot report your own listing' };
  }
  const listing = listingResult.rows[0];
  const reportId = `listing_report_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const { reportId: effectiveReportId, noticeId } = await recordConsumerReport(db, {
    kind: 'listing',
    reportId,
    reporterId: request.authUser.userId,
    subjectId: listingId,
    reason: payload.reason,
    details: payload.details ?? null,
    idempotencyKey: payload.idempotencyKey ?? null,
    subjectSnapshot: {
      sellerId: listing.seller_id,
      title: listing.title,
      status: listing.status,
      ...(payload.evidence_uris?.length
        ? { evidenceUris: payload.evidence_uris }
        : {}),
    },
  });
  reply.code(201);
  return { ok: true, reportId: effectiveReportId, noticeId };
});

};
