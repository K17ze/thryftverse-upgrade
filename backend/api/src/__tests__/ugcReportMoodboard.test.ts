// Public moodboards become reportable UGC subjects (item 8).
//
// The polymorphic UGC surface (323) covered look, look_comment, poster,
// moodboard_comment and listing_qa — a public board's own title, description
// and cover had no report path while the comments under it did. Migration
// 409 widens the subject CHECK; this file pins the route side:
//
//   - the resolver reads the BOARD row (moodboards.creator_id) — the board
//     id is the subject, there is no parent context column
//   - the report persists with subject_type 'moodboard' and the enforcement
//     target is the board's creator (the acceptance: reporting a public
//     board files a case targeting its creator)
//   - the notice files as 'media' — a board is a composed content object,
//     like a look or a poster (safetyCaseService mapping)
//   - self-reports are rejected (the author cannot report their own board)
//   - an unknown board 404s — no row, no report
//
// Vitest dialect (same family as ugcReportEvidence.test.ts); the
// matcher-driven fake pool mirrors that file's convention.

import assert from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

import { registerUgcReportRoutes } from '../routes/ugcReports.js';

const ME = 'user-me';
const BOARD_CREATOR = 'user-board-creator';

// ── Fake pool ────────────────────────────────────────────────────────────────

function rows(r: QueryResultRow[]) {
  return { rows: r, rowCount: r.length };
}
function empty() {
  return { rows: [] as QueryResultRow[], rowCount: 0 };
}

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

function addAuthHook(app: FastifyInstance) {
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: 'Unauthorized' });
      return reply;
    }
    request.authUser = { userId: ME, role: 'user', sessionId: 's1' } as never;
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

/** Matchers shared by every board-report case: the safety-case plumbing. */
function safetyMatchers(authorUserId = BOARD_CREATOR) {
  return [
    (text: string, params: unknown[]) => {
      if (/FROM safety_reason_codes/i.test(text)) {
        return rows([{ severity_class: 1, uk_priority_offence: null }]);
      }
      if (/INSERT INTO ugc_reports/i.test(text)) return rows([{ id: params[0] }]);
      if (/INSERT INTO safety_notices/i.test(text)) {
        return rows([{
          id: params[0],
          idempotency_key: params[1],
          reporter_id: params[2],
          subject_type: params[3],
          subject_id: params[4],
          subject_snapshot: typeof params[5] === 'string' ? JSON.parse(params[5] as string) : params[5],
          basis: params[6],
          reason_code: params[7],
        }]);
      }
      void authorUserId;
      return undefined;
    },
  ];
}

// ── POST /ugc/reports — moodboard subject ────────────────────────────────────

describe('POST /ugc/reports subject moodboard', () => {
  it('resolves the board row and files the case against its creator', async () => {
    const db = createMockDb((text, params) => {
      // The resolver: the board id IS the subject — creator_id, no context.
      if (/FROM moodboards WHERE id = \$1/i.test(text)) {
        return rows([{ author_id: BOARD_CREATOR }]);
      }
      for (const matcher of safetyMatchers()) {
        const hit = matcher(text, params);
        if (hit) return hit;
      }
      return empty();
    });
    const app = await buildApp(db);
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/ugc/reports',
        headers: auth,
        payload: { subjectType: 'moodboard', subjectId: 'board_1', reason: 'inappropriate' },
      });
      expect(res.statusCode).toBe(201);

      // The resolver read the moodboards table for its creator — with no
      // context column (a board has no parent). Whitespace-normalized: the
      // route's SQL is a template string across lines.
      const resolve = db.calls.find((c) => /FROM moodboards/i.test(c.text));
      assert.ok(resolve);
      expect(resolve!.text.replace(/\s+/g, ' ')).toMatch(
        /SELECT creator_id AS author_id FROM moodboards WHERE id = \$1 LIMIT 1/,
      );
      expect(resolve!.text).not.toMatch(/context_id/);
      expect(resolve!.params[0]).toBe('board_1');

      // The report row carries the board subject and the CREATOR as the
      // enforcement target.
      const insert = db.calls.find((c) => /INSERT INTO ugc_reports/i.test(c.text));
      assert.ok(insert);
      expect(insert!.params[1]).toBe('moodboard');
      expect(insert!.params[2]).toBe('board_1');
      expect(insert!.params[3]).toBe(BOARD_CREATOR);

      // The safety notice files as 'media' — a composed content object.
      const notice = db.calls.find((c) => /INSERT INTO safety_notices/i.test(c.text));
      assert.ok(notice);
      expect(notice!.params[3]).toBe('media');
      const snapshot = JSON.parse(notice!.params[5] as string);
      expect(snapshot.subjectType).toBe('moodboard');
      expect(snapshot.authorUserId).toBe(BOARD_CREATOR);
    } finally {
      await app.close();
    }
  });

  it('rejects a board author reporting their own board', async () => {
    const db = createMockDb((text, params) => {
      if (/FROM moodboards WHERE id = \$1/i.test(text)) {
        return rows([{ author_id: ME }]);
      }
      for (const matcher of safetyMatchers(ME)) {
        const hit = matcher(text, params);
        if (hit) return hit;
      }
      return empty();
    });
    const app = await buildApp(db);
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/ugc/reports',
        headers: auth,
        payload: { subjectType: 'moodboard', subjectId: 'board_mine', reason: 'spam' },
      });
      expect(res.statusCode).toBe(400);
      const body = res.json() as { code?: string };
      expect(body.code).toBe('UGC_REPORT_SELF');
      expect(db.calls.some((c) => /INSERT INTO ugc_reports/i.test(c.text))).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('404s an unknown board — no row, no report', async () => {
    const db = createMockDb((text) => {
      if (/FROM moodboards WHERE id = \$1/i.test(text)) return empty();
      return empty();
    });
    const app = await buildApp(db);
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/ugc/reports',
        headers: auth,
        payload: { subjectType: 'moodboard', subjectId: 'board_ghost', reason: 'spam' },
      });
      expect(res.statusCode).toBe(404);
      const body = res.json() as { code?: string };
      expect(body.code).toBe('UGC_SUBJECT_NOT_FOUND');
      expect(db.calls.some((c) => /INSERT INTO ugc_reports/i.test(c.text))).toBe(false);
    } finally {
      await app.close();
    }
  });
});