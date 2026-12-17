// ─────────────────────────────────────────────────────────────────────────────
// UGC Reports — one polymorphic report endpoint for content surfaces that
// have no dedicated report route: looks, look comments, posters, public
// moodboards, moodboard comments and listing Q&A.
//
// Reports bridge into the safety case graph via recordConsumerReport with
// kind 'ugc' — the concrete subject type travels in the subject snapshot so
// ops tooling can distinguish surfaces, while severity>=3 reasons can
// auto-limit the author's reach (subject resolution targets the author).
// ─────────────────────────────────────────────────────────────────────────────

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { recordConsumerReport } from '../lib/safetyCaseService.js';
import {
  persistUgcReportEvidence,
  validateUgcReportEvidence,
} from '../lib/ugcReportEvidence.js';
import { createRuntimeId } from '../lib/workerHelpers.js';

type UgcReportRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

/** Subject types the polymorphic endpoint accepts. */
const UGC_SUBJECT_TYPES = [
  'look',
  'look_comment',
  'poster',
  // A public board's own title/description/cover. Its comments were already
  // reportable through 'moodboard_comment'; the board itself was the one
  // public creator surface with no report path (ugc_reports' subject CHECK is
  // widened by migration 409).
  'moodboard',
  'moodboard_comment',
  'listing_qa',
] as const;

type UgcSubjectType = (typeof UGC_SUBJECT_TYPES)[number];

/**
 * How each subject type resolves its author. `column` is the owner/author
 * column on the subject table; `context` is an optional parent id column
 * carried into the report snapshot for reviewer context.
 */
const SUBJECT_RESOLVERS: Record<
  UgcSubjectType,
  { table: string; authorColumn: string; contextColumn: string | null }
> = {
  look: { table: 'looks', authorColumn: 'creator_id', contextColumn: null },
  look_comment: { table: 'look_comments', authorColumn: 'author_id', contextColumn: 'look_id' },
  poster: { table: 'posters', authorColumn: 'creator_id', contextColumn: null },
  // The board itself has no parent context — the board id IS the subject.
  moodboard: { table: 'moodboards', authorColumn: 'creator_id', contextColumn: null },
  moodboard_comment: {
    table: 'moodboard_comments',
    authorColumn: 'author_id',
    contextColumn: 'board_id',
  },
  listing_qa: { table: 'listing_qa', authorColumn: 'asker_id', contextColumn: 'listing_id' },
};

const reportBodySchema = z.object({
  subjectType: z.enum(UGC_SUBJECT_TYPES),
  subjectId: z.string().trim().min(1).max(200),
  reason: z.enum([
    'spam',
    'inappropriate',
    'counterfeit',
    'harassment',
    'off_platform',
    'hate_speech',
    'prohibited',
    'scam',
    'misinformation',
    'privacy',
    'impersonation',
    'minor_safety',
    'other',
  ]),
  details: z.string().trim().max(2000).optional(),
  idempotencyKey: z.string().min(2).max(200).optional(),
  // Native attaches uploaded evidence URIs. They persist as structured
  // ugc_report_evidence rows (never folded into `details`, which stays
  // capped at 2000 chars for the reporter's own note) after per-attachment
  // ownership + readiness validation — a URI that fails validation rejects
  // the submission recoverably instead of being silently dropped.
  evidence_uris: z.array(z.string().trim().min(1).max(2000)).max(6).optional(),
});

export function registerUgcReportRoutes({
  app,
  db,
  resolveAuthenticatedUserId,
}: UgcReportRouteDependencies): void {
  app.post('/ugc/reports', async (request, reply) => {
    const reporterId = resolveAuthenticatedUserId(request);
    const payload = reportBodySchema.parse(request.body ?? {});

    const resolver = SUBJECT_RESOLVERS[payload.subjectType];
    // Table/column names are compile-time constants from SUBJECT_RESOLVERS —
    // the subject id is always a bound parameter, never interpolated.
    const contextSelect = resolver.contextColumn ? `, ${resolver.contextColumn} AS context_id` : '';
    const subjectResult = await db.query<{ author_id: string; context_id?: string }>(
      `SELECT ${resolver.authorColumn} AS author_id${contextSelect}
       FROM ${resolver.table} WHERE id = $1 LIMIT 1`,
      [payload.subjectId],
    );
    const subject = subjectResult.rows[0];
    if (!subject) {
      reply.code(404);
      return { ok: false, error: 'Reported content not found', code: 'UGC_SUBJECT_NOT_FOUND' };
    }
    if (subject.author_id === reporterId) {
      reply.code(400);
      return { ok: false, error: 'You cannot report your own content', code: 'UGC_REPORT_SELF' };
    }

    // Per-attachment validation before anything persists: every URI must
    // resolve to a media asset the reporter owns with durably verified
    // bytes. Any rejection fails the whole submission recoverably (422 +
    // per-URI codes) — evidence is never silently truncated or dropped.
    const evidence = await validateUgcReportEvidence(
      db,
      reporterId,
      payload.evidence_uris ?? [],
    );
    if (evidence.rejected.length > 0) {
      reply.code(422);
      return {
        ok: false,
        error: 'Some attachments could not be used as evidence',
        code: 'UGC_REPORT_EVIDENCE_REJECTED',
        rejectedEvidence: evidence.rejected,
      };
    }

    const { reportId, duplicated } = await recordConsumerReport(db, {
      kind: 'ugc',
      reportId: createRuntimeId('ugcrpt'),
      reporterId,
      subjectId: payload.subjectId,
      reason: payload.reason,
      details: payload.details ?? null,
      idempotencyKey: payload.idempotencyKey ?? null,
      subjectSnapshot: {
        subjectType: payload.subjectType,
        authorUserId: subject.author_id,
        parentContextId: subject.context_id ?? null,
        // Evidence refs ride the notice snapshot too, so the safety case
        // graph sees them even before an operator joins the evidence table.
        evidenceUris: evidence.accepted.map((item) => item.uri),
        evidenceMediaAssetIds: evidence.accepted.map((item) => item.mediaAssetId),
      },
    });

    // Evidence rows attach after the report commit, keyed to the resolved
    // report id — including on deduplicated replays, where the upsert heals
    // rows a crashed first attempt never wrote.
    await persistUgcReportEvidence(db, reportId, evidence.accepted);

    reply.code(duplicated ? 200 : 201);
    return { ok: true, reportId, duplicated, evidence: evidence.accepted };
  });
}
