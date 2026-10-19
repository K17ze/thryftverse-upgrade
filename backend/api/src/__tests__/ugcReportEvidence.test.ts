// UGC report evidence — structured attachments instead of the details-blob
// fold that silently truncated URIs (R10).
//
//   - a maximum-length note plus multiple attachments both survive: the note
//     lands verbatim in `details`, the attachments land in
//     `ugc_report_evidence` rows keyed to the report
//   - per-attachment rejection is explicit and recoverable: a bad, unready or
//     foreign-owned URI fails the whole submission with a 422 carrying
//     per-URI codes, and nothing is persisted
//   - evidence persistence is idempotent on (report_id, uri) so deduplicated
//     replays re-attach rather than duplicate
//
// Vitest dialect (vitest.config.ts includes files importing 'vitest'); the
// matcher-driven fake pool mirrors reportSafetyBridge.test.ts.

import assert from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

import { registerUgcReportRoutes } from '../routes/ugcReports.js';
import {
  persistUgcReportEvidence,
  validateUgcReportEvidence,
} from '../lib/ugcReportEvidence.js';

const ME = 'user-me';
const OTHER = 'user-other';

// ── Fake pool (reportSafetyBridge convention) ────────────────────────────────

type QueryMatcher = (
  text: string,
  params: unknown[],
) => { rows: QueryResultRow[]; rowCount: number } | undefined;

function createMockDb(matcher: QueryMatcher) {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params: params ?? [] });
      const result = matcher(text, params ?? []);
      if (result === undefined) {
        return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
      }
      return result as QueryResult<T>;
    },
    async connect() {
      return {
        query: (text: string, params?: unknown[]) => db.query(text, params),
        release: () => {},
      };
    },
  };
  return db;
}

function rows(r: QueryResultRow[]) {
  return { rows: r, rowCount: r.length };
}

function empty() {
  return { rows: [], rowCount: 0 };
}

function noticeRowFromParams(params: unknown[]) {
  return rows([
    {
      id: params[0],
      idempotency_key: params[1],
      reporter_id: params[2],
      subject_type: params[3],
      subject_id: params[4],
      subject_snapshot:
        typeof params[5] === 'string' ? JSON.parse(params[5] as string) : params[5],
      basis: params[6],
      reason_code: params[7],
      jurisdiction: params[8],
      urgency: params[9],
      allegation: params[10],
      reporter_status: params[11],
      acknowledgement_state: 'pending',
      created_at: '2026-01-01T00:00:00.000Z',
    },
  ]);
}

function addAuthHook(app: FastifyInstance) {
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: 'Unauthorized' });
      return reply;
    }
    const userId = (request.headers['x-test-user'] as string | undefined) ?? ME;
    request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
  });
}

async function buildApp(db: ReturnType<typeof createMockDb>) {
  const app = Fastify();
  addAuthHook(app);
  registerUgcReportRoutes({
    app,
    db: db as unknown as Pool,
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? ME,
  });
  await app.ready();
  return app;
}

const auth = { authorization: 'Bearer test' };
const EVIDENCE = [
  'https://cdn.example.com/media/ev1.jpg',
  'https://cdn.example.com/media/ev2.jpg',
];

function evidenceAsset(uri: string, index: number, status = 'integrity_verified') {
  return {
    id: `masset_ev${index}`,
    owner_id: ME,
    status,
    original_object_url: uri,
    canonical_url: null,
  };
}

// ── validateUgcReportEvidence ────────────────────────────────────────────────

describe('validateUgcReportEvidence', () => {
  it('accepts assets owned by the reporter with verified bytes', async () => {
    const db = createMockDb((text) => {
      if (/FROM media_assets/i.test(text)) {
        return rows(EVIDENCE.map((uri, i) => evidenceAsset(uri, i)));
      }
      return empty();
    });

    const result = await validateUgcReportEvidence(db as never, ME, EVIDENCE);
    assert.deepEqual(result.rejected, []);
    assert.deepEqual(
      result.accepted.map((a) => a.uri),
      EVIDENCE,
    );
    assert.equal(result.accepted[0].mediaAssetId, 'masset_ev0');
    // ONE lookup for all URIs — not per-attachment.
    assert.equal(
      db.calls.filter((c) => /FROM media_assets/i.test(c.text)).length,
      1,
    );
  });

  it('matches canonical_url as well as original_object_url', async () => {
    const db = createMockDb((text) => {
      if (/FROM media_assets/i.test(text)) {
        return rows([
          {
            id: 'masset_1',
            owner_id: ME,
            status: 'published',
            original_object_url: 'https://cdn.example.com/raw.jpg',
            canonical_url: EVIDENCE[0],
          },
        ]);
      }
      return empty();
    });
    const result = await validateUgcReportEvidence(db as never, ME, [EVIDENCE[0]]);
    assert.equal(result.accepted.length, 1);
    assert.equal(result.accepted[0].mediaAssetId, 'masset_1');
  });

  it('rejects unknown and foreign-owned URIs indistinguishably', async () => {
    const db = createMockDb((text) => {
      if (/FROM media_assets/i.test(text)) {
        return rows([
          evidenceAsset(EVIDENCE[0], 0),
          { ...evidenceAsset(EVIDENCE[1], 1), owner_id: OTHER },
        ]);
      }
      return empty();
    });

    const result = await validateUgcReportEvidence(db as never, ME, [
      EVIDENCE[0],
      EVIDENCE[1],
      'https://cdn.example.com/media/nope.jpg',
    ]);
    assert.equal(result.accepted.length, 1);
    assert.deepEqual(result.rejected, [
      { uri: EVIDENCE[1], code: 'unknown' },
      { uri: 'https://cdn.example.com/media/nope.jpg', code: 'unknown' },
    ]);
  });

  it('classifies in-flight assets not_ready and terminal ones unusable', async () => {
    const uris = ['u-created', 'u-received', 'u-quarantined', 'u-deleted'];
    const statuses = ['created', 'object_received', 'quarantined', 'deleted'];
    const db = createMockDb((text) => {
      if (/FROM media_assets/i.test(text)) {
        return rows(
          uris.map((uri, i) => ({
            id: `masset_${i}`,
            owner_id: ME,
            status: statuses[i],
            original_object_url: uri,
            canonical_url: null,
          })),
        );
      }
      return empty();
    });

    const result = await validateUgcReportEvidence(db as never, ME, uris);
    assert.deepEqual(result.rejected, [
      { uri: 'u-created', code: 'not_ready' },
      { uri: 'u-received', code: 'not_ready' },
      { uri: 'u-quarantined', code: 'unusable' },
      { uri: 'u-deleted', code: 'unusable' },
    ]);
  });
});

// ── Route: POST /ugc/reports ────────────────────────────────────────────────

describe('POST /ugc/reports evidence handling', () => {
  it('max-length note plus multiple attachments persist as separate fields', async () => {
    const longNote = 'x'.repeat(2000);
    const db = createMockDb((text, params) => {
      if (/FROM look_comments WHERE id = \$1/i.test(text)) {
        return rows([{ author_id: OTHER, context_id: 'look-1' }]);
      }
      if (/FROM media_assets/i.test(text)) {
        return rows(EVIDENCE.map((uri, i) => evidenceAsset(uri, i)));
      }
      if (/INSERT INTO ugc_reports/i.test(text)) return rows([{ id: params[0] }]);
      if (/INSERT INTO ugc_report_evidence/i.test(text)) {
        return rows([{ id: params[0] }]);
      }
      if (/INSERT INTO safety_notices/i.test(text)) return noticeRowFromParams(params);
      return empty();
    });
    const app = await buildApp(db);
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/ugc/reports',
        headers: auth,
        payload: {
          subjectType: 'look_comment',
          subjectId: 'lc-1',
          reason: 'harassment',
          details: longNote,
          evidence_uris: EVIDENCE,
        },
      });
      expect(res.statusCode).toBe(201);
      const body = res.json() as {
        ok: boolean;
        reportId: string;
        evidence: Array<{ uri: string; mediaAssetId: string }>;
      };
      expect(body.evidence).toHaveLength(2);
      expect(body.evidence[0]).toEqual({ uri: EVIDENCE[0], mediaAssetId: 'masset_ev0' });

      // The note survives verbatim — no evidence folding, no truncation.
      const reportInsert = db.calls.find((c) => /INSERT INTO ugc_reports/i.test(c.text));
      assert.ok(reportInsert);
      expect(reportInsert!.params[6]).toBe(longNote);

      // Each attachment persisted as its own row, in submission order.
      const evidenceInserts = db.calls.filter((c) =>
        /INSERT INTO ugc_report_evidence/i.test(c.text),
      );
      expect(evidenceInserts).toHaveLength(2);
      expect(evidenceInserts[0].params[2]).toBe(0);
      expect(evidenceInserts[0].params[3]).toBe(EVIDENCE[0]);
      expect(evidenceInserts[1].params[2]).toBe(1);
      expect(evidenceInserts[1].params[3]).toBe(EVIDENCE[1]);

      // The notice snapshot carries the URIs for the safety graph.
      const notice = db.calls.find((c) => /INSERT INTO safety_notices/i.test(c.text));
      const snapshot = JSON.parse(notice!.params[5] as string);
      assert.deepEqual(snapshot.evidenceUris, EVIDENCE);
    } finally {
      await app.close();
    }
  });

  it('rejects bad/unready attachments per-attachment and persists nothing', async () => {
    const db = createMockDb((text) => {
      if (/FROM posters WHERE id = \$1/i.test(text)) {
        return rows([{ author_id: OTHER }]);
      }
      if (/FROM media_assets/i.test(text)) {
        // ev0 ready; ev1 still uploading; ev2 absent entirely.
        return rows([
          evidenceAsset(EVIDENCE[0], 0),
          evidenceAsset(EVIDENCE[1], 1, 'created'),
        ]);
      }
      return empty();
    });
    const app = await buildApp(db);
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/ugc/reports',
        headers: auth,
        payload: {
          subjectType: 'poster',
          subjectId: 'poster-1',
          reason: 'inappropriate',
          details: 'see attachments',
          evidence_uris: [...EVIDENCE, 'https://cdn.example.com/media/bogus.jpg'],
        },
      });
      expect(res.statusCode).toBe(422);
      const body = res.json() as {
        ok: boolean;
        code: string;
        rejectedEvidence: Array<{ uri: string; code: string }>;
      };
      expect(body.code).toBe('UGC_REPORT_EVIDENCE_REJECTED');
      assert.deepEqual(body.rejectedEvidence, [
        { uri: EVIDENCE[1], code: 'not_ready' },
        { uri: 'https://cdn.example.com/media/bogus.jpg', code: 'unknown' },
      ]);

      // Nothing persisted — the resubmission after fixing attachments is a
      // fresh insert under the same idempotency key, never a "duplicate".
      expect(db.calls.some((c) => /INSERT INTO ugc_reports/i.test(c.text))).toBe(false);
      expect(db.calls.some((c) => /INSERT INTO safety_notices/i.test(c.text))).toBe(false);
      expect(db.calls.some((c) => /INSERT INTO ugc_report_evidence/i.test(c.text))).toBe(false);
    } finally {
      await app.close();
    }
  });
});

// ── persistUgcReportEvidence ────────────────────────────────────────────────

describe('persistUgcReportEvidence', () => {
  it('writes one row per attachment and tolerates replay conflicts', async () => {
    const db = createMockDb((text, params) => {
      if (/INSERT INTO ugc_report_evidence/i.test(text)) {
        // First uri already persisted on a crashed attempt → conflict.
        return params[3] === EVIDENCE[0] ? empty() : rows([{ id: params[0] }]);
      }
      return empty();
    });

    const persisted = await persistUgcReportEvidence(db as unknown as Pool, 'ugcrpt_1', [
      { uri: EVIDENCE[0], mediaAssetId: 'masset_ev0' },
      { uri: EVIDENCE[1], mediaAssetId: 'masset_ev1' },
    ]);
    expect(persisted).toBe(1);
    expect(
      db.calls.filter((c) => /INSERT INTO ugc_report_evidence/i.test(c.text)),
    ).toHaveLength(2);
    expect(db.calls.some((c) => c.text === 'COMMIT')).toBe(true);
  });
});
