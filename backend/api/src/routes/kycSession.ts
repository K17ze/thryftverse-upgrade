/**
 * Legacy consumer KYC session route — POST /compliance/kyc-session.
 *
 * Extracted from index.ts so the ordering contract is unit-testable:
 *
 *   1. auth → 2. body schema → 3. provider readiness → 4. provider session
 *      → 5. ONE transaction (profile update + case + event) → 6. audit
 *
 * The previous inline ordering marked `user_compliance_profiles.kyc_status
 * = 'pending'` and wrote a `session_started` audit event BEFORE checking
 * `isKycProviderReady()` and BEFORE the provider session existed. A 503
 * therefore left the profile permanently "pending" with no case — the
 * app's status surfaces rendered a fabricated "in review" state that no
 * webhook could ever resolve.
 *
 * The capture checkmarks are honest for the same reason: creating a hosted
 * session does not submit a document or pass a liveness check — the Stripe
 * hosted flow does that. `document_status`/`liveness_status` stay
 * 'unsubmitted' until a signed provider webhook (processing → submitted /
 * pending, verified → approved / passed, requires_input → rejected /
 * failed) reports what actually happened. Already-terminal values
 * ('approved' / 'passed') are preserved across a re-verification attempt.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import { getOrCreateComplianceProfile } from '../lib/compliance.js';
import { toJsonString } from '../lib/workerHelpers.js';

export interface KycProviderSessionResult {
  provider: 'stripe_identity';
  providerSessionId: string;
  verificationUrl: string;
}

export interface KycSessionRouteDependencies {
  app: FastifyInstance;
  db: Pool;
  isKycProviderReady: () => boolean;
  createKycProviderSession: (input: {
    caseId: string;
    userId: string;
    requireLiveness: boolean;
  }) => Promise<KycProviderSessionResult>;
  cancelKycProviderSession: (providerSessionId: string) => Promise<void>;
  createComplianceId: (prefix: string) => string;
  resolveRequestUserAgent: (request: {
    headers: Record<string, string | string[] | undefined>;
  }) => string | null;
  resolveRequestIpAddress: (request: {
    ip: string;
    headers: Record<string, string | string[] | undefined>;
  }) => string;
  appendComplianceAudit: (
    request: FastifyRequest,
    input: {
      eventType: string;
      actorUserId?: string | null;
      subjectUserId?: string | null;
      payload?: Record<string, unknown>;
    },
  ) => Promise<void>;
}

const kycSessionBodySchema = z.object({
  legalName: z.string().trim().min(2).max(180).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  countryCode: z.string().trim().min(2).max(3).default('GB'),
});

export function registerKycSessionRoutes(deps: KycSessionRouteDependencies) {
  const {
    app,
    db,
    isKycProviderReady,
    createKycProviderSession,
    cancelKycProviderSession,
    createComplianceId,
    resolveRequestUserAgent,
    resolveRequestIpAddress,
    appendComplianceAudit,
  } = deps;

  app.post('/compliance/kyc-session', async (request, reply) => {
    const authUser = (request as FastifyRequest & {
      authUser?: { userId?: string; role?: string };
    }).authUser;
    if (!authUser?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const body = kycSessionBodySchema.parse(request.body ?? {});
    const userId = authUser.userId;

    // Provider readiness is checked BEFORE any durable write. Marking the
    // profile 'pending' ahead of this point left users stuck "in review"
    // forever when the provider was not configured — a fabricated status.
    if (!isKycProviderReady()) {
      reply.code(503);
      return {
        ok: false,
        error: 'KYC provider is unavailable',
        code: 'KYC_PROVIDER_NOT_CONFIGURED',
      };
    }

    const vendor = config.kycDefaultVendor;
    const caseId = createComplianceId('kyc_case');
    const userAgent = resolveRequestUserAgent(request);
    const ipAddress = resolveRequestIpAddress(request);

    let providerSession: KycProviderSessionResult;
    try {
      providerSession = await createKycProviderSession({
        caseId,
        userId,
        requireLiveness: true,
      });
    } catch (error) {
      request.log.error(
        { err: error, userId },
        'Failed creating KYC provider session',
      );
      reply.code(503);
      return {
        ok: false,
        error: 'KYC provider is temporarily unavailable',
        code: 'KYC_PROVIDER_UNAVAILABLE',
      };
    }
    const kycVendorRef = providerSession.providerSessionId;

    // The session now provably exists — the durable writes can claim
    // 'pending' truthfully. document_status/liveness_status stay
    // 'unsubmitted': hosted capture has not happened yet; only the signed
    // provider webhook may advance them.
    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Ensure the profile row exists so the UPDATE below always lands —
      // the previous code could write 0 rows and still report pending.
      await getOrCreateComplianceProfile(client, userId);

      await client.query(
        `
          UPDATE user_compliance_profiles
          SET
            legal_name = COALESCE($2, legal_name),
            date_of_birth = COALESCE($3::date, date_of_birth),
            country_code = COALESCE($4, country_code),
            kyc_status = 'pending',
            kyc_vendor = $5,
            kyc_vendor_ref = $6,
            document_status = CASE
              WHEN document_status = 'approved' THEN document_status
              ELSE 'unsubmitted'
            END,
            liveness_status = CASE
              WHEN liveness_status = 'passed' THEN liveness_status
              ELSE 'unsubmitted'
            END,
            trading_enabled = FALSE,
            metadata = metadata || $7::jsonb,
            updated_at = NOW()
          WHERE user_id = $1
        `,
        [
          userId,
          body.legalName ?? null,
          body.dateOfBirth ?? null,
          body.countryCode,
          vendor,
          kycVendorRef,
          toJsonString({
            latestKycCaseId: caseId,
            initiatedAt: new Date().toISOString(),
          }),
        ]
      );

      await client.query(
        `
          INSERT INTO kyc_cases (
            id,
            user_id,
            vendor,
            vendor_case_ref,
            status,
            kyc_level,
            required_checks,
            document_status,
            liveness_status,
            sanctions_status,
            payload
          )
          VALUES ($1, $2, $3, $4, 'pending', 'basic', $5::jsonb, 'unsubmitted', 'unsubmitted', 'unknown', $6::jsonb)
        `,
        [
          caseId,
          userId,
          vendor,
          kycVendorRef,
          toJsonString(['document', 'liveness']),
          toJsonString({
            requestedBy: userId,
            userAgent,
            ipAddress,
          }),
        ]
      );

      await client.query(
        `
          INSERT INTO kyc_verification_events (
            user_id,
            case_id,
            event_type,
            status,
            vendor,
            vendor_ref,
            payload,
            ip_address,
            user_agent
          )
          VALUES ($1, $2, 'session_created', 'pending', $3, $4, $5::jsonb, $6, $7)
        `,
        [
          userId,
          caseId,
          vendor,
          kycVendorRef,
          toJsonString({ requiredChecks: ['document', 'liveness'] }),
          ipAddress,
          userAgent,
        ]
      );

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      try {
        await cancelKycProviderSession(providerSession.providerSessionId);
      } catch (cancellationError) {
        request.log.error(
          { err: cancellationError, providerSessionId: providerSession.providerSessionId },
          'Failed cancelling orphaned KYC provider session'
        );
      }
      throw error;
    } finally {
      client.release();
    }

    // The audit event fires only once the session provably exists —
    // 'session_started' after a provider failure would be a fabricated
    // compliance record.
    await appendComplianceAudit(request, {
      eventType: 'compliance.kyc.session_started',
      subjectUserId: userId,
      payload: {
        caseId,
        vendor,
        legalName: body.legalName,
        countryCode: body.countryCode,
      },
    });

    reply.header('Cache-Control', 'no-store');
    return {
      ok: true,
      session: {
        id: caseId,
        verificationUrl: providerSession.verificationUrl,
        vendor,
        status: 'pending',
      },
    };
  });
}
