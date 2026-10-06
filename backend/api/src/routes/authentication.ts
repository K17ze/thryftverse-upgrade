/**
 * Read surface for the physical authentication pipeline
 * (lib/authenticationPipeline.ts).
 *
 * Two routes:
 *   GET /orders/:orderId/authentication        — party-gated (buyer, seller,
 *                                                admin) status of the order's
 *                                                verification request.
 *   GET /authentication/certificates/:id       — public certificate lookup by
 *                                                the certificate id carried on
 *                                                an issued badge.
 *
 * Storage reality (no `authentication_requests` table exists):
 *   - `orders.verification_requested` is the durable record that a buyer
 *     asked for verification at checkout.
 *   - The pipeline's working state lives in Redis only: requests under
 *     `auth:request:auth_order_{orderId}` (90-day TTL refreshed per write),
 *     certificates under `auth:certificate:{certificateId}` (1-year TTL).
 *   The order endpoint therefore reports `requested` from Postgres and the
 *   live pipeline state from Redis, and is explicit when the durable flag is
 *   set but the Redis record is absent (post-commit create failure or TTL
 *   expiry) — it never claims a check is in flight when no record exists.
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  getAuthenticationRequestForOrder,
  getRequestTtlMs,
  verifyAuthenticationBadge,
  type AuthenticationRequest,
  type AuthenticationStatus,
} from '../lib/authenticationPipeline.js';
import {
  getVerificationRecordForOrder,
  verificationTablesAvailable,
  type VerificationRecordRow,
} from '../lib/verificationRecord.js';

type AuthenticationRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  redis: Redis;
};

const orderIdParamsSchema = z.object({
  orderId: z.string().min(4).max(64),
});

const certificateIdParamsSchema = z.object({
  certificateId: z.string().min(4).max(64),
});

type AuthUser = { userId?: string; role?: string };

function authUserOf(request: FastifyRequest): AuthUser | undefined {
  return (request as FastifyRequest & { authUser?: AuthUser }).authUser;
}

/** What both order parties are allowed to see — no internal actor ids,
 *  no audit notes, and the AI triage stays labelled preliminary. */
function publicRequestView(request: AuthenticationRequest) {
  return {
    id: request.id,
    listingId: request.listingId,
    tier: request.tier,
    status: request.status,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    completedAt: request.completedAt ?? null,
    aiTriage: request.aiTriageResult
      ? {
          confidenceScore: request.aiTriageResult.confidenceScore,
          recommendation: request.aiTriageResult.recommendation,
          isPreliminary: true,
          triagedAt: request.aiTriageResult.triagedAt,
        }
      : null,
    expertReview: request.expertReview
      ? {
          verdict: request.expertReview.verdict,
          completedAt: request.expertReview.completedAt || null,
        }
      : null,
    labReport: request.labReport
      ? {
          result: request.labReport.result,
          submittedAt: request.labReport.submittedAt,
        }
      : null,
    badge: request.badge
      ? {
          type: request.badge.type,
          certificateId: request.badge.certificateId,
          authenticator: request.badge.authenticator,
          method: request.badge.method,
          confidenceLevel: request.badge.confidenceLevel,
          issuedAt: request.badge.issuedAt,
          expiresAt: request.badge.expiresAt ?? null,
        }
      : null,
  };
}

export function registerAuthenticationRoutes({
  app,
  db,
  redis,
}: AuthenticationRouteDependencies) {
  app.get('/orders/:orderId/authentication', async (request, reply) => {
    // The global preHandler authenticates non-public routes; this check keeps
    // the route honest when mounted without that hook (e.g. in tests).
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { orderId } = orderIdParamsSchema.parse(request.params);

    const orderResult = await db.query<{
      buyer_id: string;
      seller_id: string;
      verification_requested: boolean | null;
    }>(
      `SELECT buyer_id, seller_id, verification_requested
       FROM orders
       WHERE id = $1
       LIMIT 1`,
      [orderId]
    );

    if (!orderResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Order not found' };
    }

    const order = orderResult.rows[0];
    const isParty =
      actor.role === 'admin' ||
      actor.userId === order.buyer_id ||
      actor.userId === order.seller_id;
    if (!isParty) {
      reply.code(403);
      return { ok: false, error: 'Forbidden: order access denied' };
    }

    const requested = order.verification_requested === true;
    if (!requested) {
      return {
        ok: true,
        authentication: {
          requested: false,
          status: 'not_requested' as const,
          request: null,
        },
      };
    }

    // O3: the durable VerificationRecord (migration 355) is the artefact of
    // record — the Redis pipeline remains working state only. When a record
    // exists the response reports 'durable' persistence and the record id;
    // absent a record (pre-355 orders, or a create that the SLA sweep has
    // not yet healed) the response stays honestly 'ephemeral'.
    let verificationRecord: VerificationRecordRow | null = null;
    try {
      if (await verificationTablesAvailable(db)) {
        verificationRecord = await getVerificationRecordForOrder(db, orderId);
      }
    } catch (error) {
      request.log.warn(
        { err: error, orderId },
        'Verification record lookup failed — falling back to pipeline state'
      );
    }

    // The durable flag is set — read the live pipeline record. A Redis
    // outage must not fail the endpoint: report the request as recorded
    // with no live state rather than 500ing on an order surface.
    let pipelineRequest: AuthenticationRequest | null = null;
    let recordExpiresAt: string | null = null;
    try {
      pipelineRequest = await getAuthenticationRequestForOrder(redis, orderId);
      if (pipelineRequest) {
        const ttlMs = await getRequestTtlMs(redis, pipelineRequest.id);
        recordExpiresAt =
          ttlMs === null ? null : new Date(Date.now() + ttlMs).toISOString();
      }
    } catch (error) {
      request.log.warn(
        { err: error, orderId },
        'Authentication pipeline state unavailable — returning durable flag only'
      );
    }

    return {
      ok: true,
      authentication: {
        requested: true,
        // 'request_pending' = the checkout flag is durable but no live
        // pipeline record exists (create failed post-commit or the Redis
        // record hit its 90-day TTL). Not a fabricated "in progress".
        status: (pipelineRequest?.status ?? 'request_pending') as
          | AuthenticationStatus
          | 'request_pending',
        request: pipelineRequest ? publicRequestView(pipelineRequest) : null,
        verificationRecord: verificationRecord
          ? {
              id: verificationRecord.id,
              path: verificationRecord.path,
              status: verificationRecord.status,
              verdict: verificationRecord.verdict,
            }
          : null,
        storage: {
          persistence: verificationRecord ? 'durable' : 'ephemeral',
          verificationRecordId: verificationRecord?.id ?? null,
          recordExpiresAt,
        },
      },
    };
  });

  // Public certificate verification. Registered as a public route in
  // index.ts isPublicRoute — the certificateId is the unguessable
  // capability (CERT-<12 hex of sha256>) printed on the verification URL.
  app.get(
    '/authentication/certificates/:certificateId',
    async (request, reply) => {
      const { certificateId } = certificateIdParamsSchema.parse(request.params);

      let result: Awaited<ReturnType<typeof verifyAuthenticationBadge>>;
      try {
        result = await verifyAuthenticationBadge(redis, certificateId);
      } catch (error) {
        request.log.warn(
          { err: error, certificateId },
          'Certificate verification read failed'
        );
        reply.code(503);
        return { ok: false, error: 'Certificate verification unavailable' };
      }

      // O3: the durable VerificationRecord is the source of truth once it
      // exists (spec §5 — the certificate lookup re-bases on Postgres
      // rather than the Redis-only store). Certificate payloads never got
      // a Postgres table of their own, so on a Redis miss resolve the id
      // against verification_records.certificate_id and return only what
      // the row itself evidences — never fabricated badge fields
      // (confidence, authenticator) the record cannot prove.
      if (!result.valid) {
        let recordCertificate: Record<string, unknown> | null = null;
        try {
          if (await verificationTablesAvailable(db)) {
            const recordResult = await db.query<{
              id: string;
              order_id: string | null;
              listing_id: string;
              status: string;
              verdict: string | null;
              method: string | null;
              authenticity_result: string | null;
              verdict_recorded_at: string | null;
            }>(
              `SELECT id, order_id, listing_id, status, verdict, method,
                      authenticity_result, verdict_recorded_at::text
               FROM verification_records
               WHERE certificate_id = $1
               LIMIT 1`,
              [certificateId]
            );
            const record = recordResult.rows[0];
            // Only a completed-positive record backs a public certificate —
            // a differs/rejected record never vouches for the item.
            if (record && record.status === 'verified') {
              recordCertificate = {
                certificateId,
                type: 'ORDER_VERIFICATION',
                listingId: record.listing_id,
                orderId: record.order_id,
                verdict: record.verdict,
                authenticityResult: record.authenticity_result,
                method: record.method,
                issuedAt: record.verdict_recorded_at,
                source: 'verification_record',
                certificateUrl: `https://thryftverse.com/verify/${certificateId}`,
              };
            }
          }
        } catch (error) {
          request.log.warn(
            { err: error, certificateId },
            'Certificate record fallback read failed'
          );
        }

        if (!recordCertificate) {
          reply.code(404);
          return { ok: false, error: result.error ?? 'Certificate not found' };
        }

        return { ok: true, certificate: recordCertificate };
      }

      return { ok: true, certificate: result.certificate };
    }
  );
}
