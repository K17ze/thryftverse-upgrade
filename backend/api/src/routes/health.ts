import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import type { AuthenticatedUser } from '../lib/auth.js';
import { config } from '../config.js';
import {
  databasePoolSnapshot,
  type DatabasePoolSnapshot,
} from '../db/pool.js';
import {
  metricsContentType,
  observeDatabasePool,
  observeRedisConnection,
  renderMetrics,
} from '../lib/metrics.js';
import { assertKeyServiceConnectivity } from '../lib/keyService.js';
import { assertS3BucketConnectivity } from '../lib/s3.js';
import { getSloReport } from '../lib/sloTracker.js';
import { getConfiguredClusters } from '../lib/countryCapabilities.js';
import { createSearchAdapter } from '../lib/searchAdapter.js';

type HealthRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  readDb: Pool;
  replicaConfigured: boolean;
  redis: Redis;
  docsAuthHook: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  ensureSecurityAdminAccess: (
    request: { headers: Record<string, string | string[] | undefined>; authUser?: AuthenticatedUser },
    reply: { code: (statusCode: number) => unknown },
  ) => { ok: false; error: string } | null;
};

export const registerHealthRoutes = ({
  app,
  db,
  readDb,
  replicaConfigured,
  redis,
  docsAuthHook,
  ensureSecurityAdminAccess,
}: HealthRouteDependencies) => {
  app.get('/health', async () => {
    const [{ now }] = (await db.query<{ now: string }>('SELECT NOW() AS now')).rows;
    const redisPing = await redis.ping();

    return {
      ok: true,
      service: 'thryftverse-api',
      now,
      redis: redisPing,
    };
  });

  // Liveness — just confirms the process is alive (no dependency checks).
  app.get('/health/live', async () => ({ ok: true, service: 'thryftverse-api', timestamp: new Date().toISOString() }));

  // Readiness — checks all dependencies. Returns 503 if any are down.
  app.get('/health/ready', async (_request, reply) => {
    const checks: Record<string, string> = {};
    let allHealthy = true;

    try {
      const result = await db.query('SELECT 1');
      if (result.rowCount !== null) checks.database = 'ok';
      else { checks.database = 'degraded'; allHealthy = false; }
    } catch {
      checks.database = 'down';
      allHealthy = false;
    }

    try {
      const pong = await redis?.ping();
      checks.redis = pong === 'PONG' ? 'ok' : 'degraded';
      if (pong !== 'PONG') allHealthy = false;
    } catch {
      checks.redis = 'down';
      allHealthy = false;
    }

    // Search: 'ok' when the configured backend serves; 'degraded' when the
    // shared backend is configured but unreachable (fallback serves) or
    // production is running the opted-in process-local index. Degraded
    // still answers queries, so it does not fail readiness — but it must be
    // visible here rather than hidden behind a green check.
    try {
      const adapter = createSearchAdapter();
      const info = adapter.retrievalInfo();
      const healthy = await adapter.health();
      if (!healthy || info.degraded === true) {
        checks.search = 'degraded';
      } else if (config.nodeEnv === 'production' && info.backend === 'in_memory') {
        checks.search = 'degraded';
      } else {
        checks.search = 'ok';
      }
    } catch {
      checks.search = 'down';
      allHealthy = false;
    }

    const body = { ok: allHealthy, service: 'thryftverse-api', checks, timestamp: new Date().toISOString() };
    if (!allHealthy) {
      reply.code(503);
    }
    return body;
  });

  app.get('/metrics', {
    preHandler: [docsAuthHook],
  }, async (_request, reply) => {
    observeDatabasePool({ pool: 'primary', ...databasePoolSnapshot(db) });
    if (replicaConfigured) {
      observeDatabasePool({ pool: 'replica', ...databasePoolSnapshot(readDb) });
    }
    observeRedisConnection(redis?.status === 'ready');
    reply.header('Content-Type', metricsContentType());
    return renderMetrics();
  });

  // SLO/error-budget report — same admin gate as /metrics.
  app.get('/metrics/slo', {
    preHandler: [docsAuthHook],
  }, async () => getSloReport());

  app.get('/health/deep', async (request, reply) => {
    const securityAdminError = ensureSecurityAdminAccess(request, reply);
    if (securityAdminError) {
      return securityAdminError;
    }

    const status = {
      api: 'ok',
      postgres: 'unknown',
      replica: 'unknown',
      redis: 'unknown',
      keyService: 'unknown',
      ml: 'unknown',
      s3: 'unknown',
      search: 'unknown',
    } as const;

    const result: {
      ok: boolean;
      checks: {
        api: string;
        postgres: string;
        replica: string;
        redis: string;
        keyService: string;
        ml: string;
        s3: string;
        search: string;
      };
      details?: Record<string, unknown>;
    } = {
      ok: true,
      checks: {
        ...status,
      },
      details: {},
    };

    try {
      await db.query('SELECT 1');
      result.checks.postgres = 'ok';
    } catch (error) {
      result.ok = false;
      result.checks.postgres = 'error';
      result.details!.postgres = (error as Error).message;
    }

    if (replicaConfigured) {
      try {
        await readDb.query('SELECT 1');
        result.checks.replica = 'ok';
      } catch (error) {
        result.ok = false;
        result.checks.replica = 'error';
        result.details!.replica = (error as Error).message;
      }
    } else {
      result.checks.replica = 'not_configured';
    }
    result.details!.databasePools = {
      primary: databasePoolSnapshot(db),
      replica: replicaConfigured ? databasePoolSnapshot(readDb) : null,
    };

    try {
      const redisPing = await redis.ping();
      result.checks.redis = redisPing === 'PONG' ? 'ok' : 'error';
      if (redisPing !== 'PONG') {
        result.ok = false;
        result.details!.redis = `Unexpected ping result: ${redisPing}`;
      }
    } catch (error) {
      result.ok = false;
      result.checks.redis = 'error';
      result.details!.redis = (error as Error).message;
    }

    try {
      await assertKeyServiceConnectivity();
      result.checks.keyService = 'ok';
    } catch (error) {
      result.ok = false;
      result.checks.keyService = 'error';
      result.details!.keyService = (error as Error).message;
    }

    try {
      const decisionResponse = await fetch(`${config.decisionServiceUrl}/health`, {
        signal: AbortSignal.timeout(config.decisionServiceTimeoutMs),
      });
      if (!decisionResponse.ok) {
        throw new Error(`Decision service responded ${decisionResponse.status}`);
      }
      result.checks.ml = 'ok';
    } catch (error) {
      result.ok = false;
      result.checks.ml = 'error';
      result.details!.ml = (error as Error).message;
    }

    try {
      await assertS3BucketConnectivity();
      result.checks.s3 = 'ok';
    } catch (error) {
      result.ok = false;
      result.checks.s3 = 'error';
      result.details!.s3 = (error as Error).message;
    }

    // Search backend identity + reachability. A degraded shared backend is
    // reported but does not fail deep health on its own — queries still
    // serve via the process-local fallback; the `degraded` flag in details
    // is the ops signal.
    try {
      const adapter = createSearchAdapter();
      const info = adapter.retrievalInfo();
      const healthy = await adapter.health();
      result.checks.search = healthy && !info.degraded ? 'ok' : 'degraded';
      result.details!.search = {
        backend: info.backend,
        degraded: info.degraded === true,
        embedderConfigured: info.embedderConfigured,
        searchEngineVersion: info.searchEngineVersion ?? null,
      };
    } catch (error) {
      result.checks.search = 'error';
      result.details!.search = (error as Error).message;
    }

    const paymentClusters = getConfiguredClusters();
    const resultWithClusters = {
      ...result,
      paymentClusters,
    };

    if (resultWithClusters.ok) {
      delete resultWithClusters.details;
      return resultWithClusters;
    }

    if (config.nodeEnv === 'production') {
      delete resultWithClusters.details;
    }

    reply.code(503);
    return resultWithClusters;
  });
};
