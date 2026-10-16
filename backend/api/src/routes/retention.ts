import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { getRetentionPolicies, runRetentionSweep } from '../lib/retentionEngine.js';
import { buildDataRetentionDisclosure } from '../lib/retentionDisclosure.js';
import { runMediaGarbageCollection } from '../lib/mediaGc.js';

type RetentionRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  createApiError: (code: string, message: string, details?: Record<string, unknown>) => Error;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

function ensureAdmin(
  request: FastifyRequest,
  createApiError: RetentionRouteDependencies['createApiError'],
): void {
  if (!request.authUser || request.authUser.role !== 'admin') {
    throw createApiError('FORBIDDEN', 'Admin access required');
  }
}

export const registerRetentionRoutes = ({
  app,
  db,
  createApiError,
  resolveAuthenticatedUserId,
}: RetentionRouteDependencies) => {
  /**
   * The retention schedule, for the person it applies to.
   *
   * The policies below are admin-only today, so a person could read about their own retention only in
   * wording a screen had written for them. This route returns the same rows the daily sweep enforces,
   * unchanged, so the app's privacy screens can state the schedule instead of describing it from memory.
   * It is authenticated and deliberately not admin-gated: it is the person's own data.
   */
  app.get('/users/me/data-retention', async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const policies = await getRetentionPolicies(db);

    const disclosure = buildDataRetentionDisclosure(policies);

    request.log.debug?.({ userId, policyCount: disclosure.items.length }, 'me.dataRetention.served');

    return { ok: true as const, ...disclosure };
  });

  app.get('/admin/retention/policies', async (request) => {
    ensureAdmin(request, createApiError);
    resolveAuthenticatedUserId(request);

    const policies = await getRetentionPolicies(db);

    return {
      ok: true,
      policies,
    };
  });

  app.post('/admin/retention/sweep', async (request) => {
    ensureAdmin(request, createApiError);
    resolveAuthenticatedUserId(request);

    const sweepResults = await runRetentionSweep(db);
    const gcResults = await runMediaGarbageCollection(db);

    return {
      ok: true,
      sweepResults,
      mediaGc: gcResults,
    };
  });
};
