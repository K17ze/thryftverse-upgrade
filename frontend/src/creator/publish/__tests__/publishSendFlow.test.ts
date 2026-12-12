/**
 * Send-flow contract tests (research §B.3 parity):
 *  - PublishFlowError carries a typed `reason` — the sendFlowReason
 *    analog — mapped from server error codes end-to-end.
 *  - The send-veto seam lets a mid-edit tool veto send; the built-in
 *    upload-readiness guard reads the UploadManager's existing state.
 *  - mapPublishErrorToState stamps the typed reason onto every
 *    failure-bearing PublishState and the persisted attempt record.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The upload pipeline imports the legacy expo file-system/media-library
// entry points, which drag in Expo's winter runtime under Node. These
// tests never touch the filesystem — the boundary is stubbed the same
// way src/services/mediaUploadReadiness.test.ts stubs it.
vi.mock('expo-file-system/legacy', () => ({}));
vi.mock('expo-media-library/legacy', () => ({}));

import { ApiRequestError } from '../../../lib/apiClient';
import {
  PublishAsyncFailedError,
  PublishAsyncTimeoutError,
  PublishAsyncUnknownError,
} from '../../../services/creatorPublicationsApi';
import { CreatorDocumentConflictError } from '../../../services/creatorDocumentsApi';
import { getAccountScope } from '../../../lib/accountScope';
import {
  PublishFlowError,
  publishFailureCode,
  toPublishFlowError,
  type PublishFailureReason,
} from '../publishErrors';
import {
  clearPublishVetos,
  evaluatePublishVetos,
  registerPublishVeto,
  uploadReadinessVeto,
  type PublishVeto,
} from '../publishGuards';
import { mapPublishErrorToState } from '../publishExecution';
import type { PublishState } from '../publishWorkflowShared';
import type { UploadJob } from '../../core/upload/UploadTypes';
import type { LocalMediaRef } from '../publishWorkflowShared';
import type { CreatorDocument } from '../../core/projectStore/composition';

const apiErr = (status: number | undefined, code?: string) =>
  new ApiRequestError('request failed', status, code ? { code } : undefined);

const job = (over: Partial<UploadJob>): UploadJob => ({
  id: 'job-1',
  projectId: 'doc-1',
  assetId: 'layer-1::mediaUri',
  localPath: 'file:///a.jpg',
  fileName: 'a.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 100,
  status: 'queued',
  progress: 0,
  retries: 0,
  maxRetries: 5,
  folder: 'looks',
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

const localRef: LocalMediaRef = {
  layerId: 'layer-1',
  field: 'mediaUri',
  currentUri: 'file:///a.jpg',
  assetType: 'image',
};

describe('toPublishFlowError — typed sendFlowReason mapping', () => {
  it.each([
    ['document_conflict', apiErr(409, 'DOCUMENT_VERSION_CONFLICT')],
    ['document_conflict', apiErr(409, 'DOCUMENT_HASH_CONFLICT')],
    ['publication_rejected', apiErr(409, 'SOMETHING_ELSE')],
    ['publication_rejected', apiErr(400)],
    ['publication_rejected', apiErr(422)],
    ['unauthorized', apiErr(401)],
    ['forbidden', apiErr(403)],
    ['document_gone', apiErr(404)],
    ['document_conflict', apiErr(412)],
    ['document_conflict', apiErr(428)],
    ['media_too_large', apiErr(413)],
    ['rate_limited', apiErr(429)],
    ['server_error', apiErr(500)],
    ['server_error', apiErr(503)],
    ['network', apiErr(undefined)],
  ] as Array<[PublishFailureReason, Error]>)('maps %s', (reason, err) => {
    expect(toPublishFlowError(err).reason).toBe(reason);
  });

  it('preserves the server code and status on the typed error', () => {
    const flow = toPublishFlowError(apiErr(409, 'DOCUMENT_VERSION_CONFLICT'));
    expect(flow.serverCode).toBe('DOCUMENT_VERSION_CONFLICT');
    expect(flow.statusCode).toBe(409);
    expect(publishFailureCode(flow)).toBe('DOCUMENT_VERSION_CONFLICT');
  });

  it('falls back to the reason as the persisted failure code', () => {
    expect(publishFailureCode(toPublishFlowError(apiErr(500)))).toBe('SERVER_ERROR');
    expect(publishFailureCode(toPublishFlowError(apiErr(404)))).toBe('DOCUMENT_GONE');
  });

  it('maps the async-publish error classes to their reasons', () => {
    expect(toPublishFlowError(new PublishAsyncFailedError('sched-1', 'render failed')).reason)
      .toBe('publication_failed');
    expect(toPublishFlowError(new PublishAsyncTimeoutError('sched-1')).reason)
      .toBe('publication_timeout');
    // A published schedule with no authoritative id must be an unknown
    // outcome — never a success with an empty id (GAP-PUB-02).
    expect(toPublishFlowError(new PublishAsyncUnknownError('sched-1')).reason)
      .toBe('publication_timeout');
  });

  it('maps the document conflict error class', () => {
    const err = new CreatorDocumentConflictError('conflict', 'CREATOR_DOCUMENT_VERSION_CONFLICT');
    const flow = toPublishFlowError(err);
    expect(flow.reason).toBe('document_conflict');
    expect(flow.serverCode).toBe('CREATOR_DOCUMENT_VERSION_CONFLICT');
  });

  it('maps aborts and transport-shaped failures', () => {
    expect(toPublishFlowError(Object.assign(new Error('x'), { name: 'AbortError' })).reason)
      .toBe('aborted');
    expect(toPublishFlowError(new Error('Network request failed')).reason).toBe('network');
    expect(toPublishFlowError(new DOMException('aborted', 'AbortError')).reason).toBe('aborted');
  });

  it('degrades honestly to raw for unclassifiable errors — never guessed', () => {
    expect(toPublishFlowError(new Error('some odd failure')).reason).toBe('raw');
    expect(toPublishFlowError('a string thrown?').reason).toBe('raw');
    expect(toPublishFlowError(undefined).reason).toBe('raw');
  });

  it('passes an existing PublishFlowError through unchanged', () => {
    const typed = new PublishFlowError('validation', 'bad doc');
    expect(toPublishFlowError(typed)).toBe(typed);
  });
});

describe('send-veto registry — the ISnapEditorActionGuard analog', () => {
  beforeEach(() => clearPublishVetos());

  it('a registered tool vetoes send while its state is unresolved', () => {
    registerPublishVeto('music-tool', () => ({
      sourceId: 'music-tool',
      reason: 'tool_busy',
      detail: 'preview-not-rendered',
    }));
    const vetos = evaluatePublishVetos();
    expect(vetos).toHaveLength(1);
    expect(vetos[0]).toMatchObject({ sourceId: 'music-tool', reason: 'tool_busy' });
  });

  it('clears the veto when the tool resolves and unregisters', () => {
    let unresolved = true;
    const unregister = registerPublishVeto('export', () =>
      unresolved ? { sourceId: 'export', reason: 'tool_busy' } : null);
    expect(evaluatePublishVetos()).toHaveLength(1);
    unresolved = false;
    expect(evaluatePublishVetos()).toHaveLength(0);
    unresolved = true;
    unregister();
    expect(evaluatePublishVetos()).toHaveLength(0);
  });

  it('a throwing check is a broken guard, not a veto', () => {
    registerPublishVeto('broken', () => {
      throw new Error('guard bug');
    });
    expect(evaluatePublishVetos()).toHaveLength(0);
  });

  it('carries tool-authored copy through verbatim — the guard knows its bound', () => {
    // The timeline duration gate authors its own message (the concrete
    // clip bound crossed); the veto must pass it through untouched so
    // the sheet can show it instead of generic reason copy.
    registerPublishVeto('poster-timeline', () => ({
      sourceId: 'poster-timeline',
      reason: 'invalid_duration',
      message: 'Clip is too short — minimum 0.50s',
    }));
    expect(evaluatePublishVetos()[0]).toMatchObject({
      reason: 'invalid_duration',
      message: 'Clip is too short — minimum 0.50s',
    });
  });
});

describe('uploadReadinessVeto — built on the existing UploadManager state', () => {
  it('does not veto jobs the send will re-queue or attach to', () => {
    const jobs = [
      job({ status: 'uploading' }),                    // covered, in flight — send waits on it
      job({ status: 'paused' }),                       // covered, paused — send re-queues it
      job({ status: 'failed' }),                       // covered, failed — send re-queues it
      job({ status: 'completed' }),
    ];
    expect(uploadReadinessVeto(jobs, [localRef])).toBeNull();
  });

  it('vetoes a paused or failed job the send does not own', () => {
    const foreign = job({ assetId: 'gone::thumb', localPath: 'file:///gone.jpg' });
    for (const status of ['paused', 'failed'] as const) {
      const veto = uploadReadinessVeto([job({ status }), { ...foreign, status }], [localRef]);
      expect(veto).toMatchObject({ sourceId: 'upload-manager', reason: 'uploads_unresolved' });
    }
  });

  it.each(['queued', 'initiating', 'uploading', 'confirming', 'stalled'] as const)(
    'vetoes an in-flight job the send did not queue (%s)',
    (status) => {
      const foreign = job({ assetId: 'gone::thumb', localPath: 'file:///gone.jpg', status });
      expect(uploadReadinessVeto([foreign], [localRef]))
        .toMatchObject({ reason: 'uploads_in_flight' });
    },
  );

  it('passes when the queue is empty or fully settled', () => {
    expect(uploadReadinessVeto([], [])).toBeNull();
    expect(uploadReadinessVeto([job({ status: 'completed', assetId: 'x::y' })], [])).toBeNull();
  });
});

describe('mapPublishErrorToState — reason plumbing onto the sheet FSM', () => {
  const document = {
    id: 'doc-1',
    type: 'look',
    metadata: { scheduledFor: undefined },
  } as unknown as CreatorDocument;

  const run = (err: unknown, over?: Partial<Parameters<typeof mapPublishErrorToState>[1]>) => {
    const states: PublishState[] = [];
    mapPublishErrorToState(err, {
      document,
      abortController: new AbortController(),
      publicationRequestStarted: true,
      usedAsyncPublish: false,
      attemptId: 'attempt-1',
      schedAttemptId: '',
      accountScope: getAccountScope(),
      setPublishState: (s) => states.push(s),
      serverDocMetaRef: { current: null },
      // Passthrough — the mapper's authored literals resolve to their
      // keys here; assertions pin `reason`/`tag`, never the copy.
      t: (key: string) => key,
      ...over,
    });
    return states[0];
  };

  it('routes a 409 document conflict to the conflict state with the typed reason', () => {
    const state = run(apiErr(409, 'DOCUMENT_VERSION_CONFLICT'));
    expect(state).toMatchObject({ tag: 'conflict', reason: 'document_conflict' });
  });

  it('stamps publication_failed on a worker-reported failure', () => {
    const state = run(new PublishAsyncFailedError('s', 'render failed'));
    expect(state).toMatchObject({ tag: 'error', reason: 'publication_failed', message: 'render failed' });
  });

  it('keeps the timeout an honest unknown outcome, not a failure', () => {
    const state = run(new PublishAsyncTimeoutError('s'));
    expect(state).toMatchObject({ tag: 'scheduleUnknown', reason: 'publication_timeout' });
  });

  it('treats a post-send transport drop as unknown outcome, never failure', () => {
    const state = run(new Error('Network request failed'));
    expect(state).toMatchObject({ tag: 'unknown', reason: 'network' });
    expect(run(new Error('Network request failed'), { usedAsyncPublish: true }))
      .toMatchObject({ tag: 'scheduleUnknown', reason: 'network' });
  });

  it('keeps rejected async polling unknown because enqueue may already have committed', () => {
    expect(run(apiErr(403), { usedAsyncPublish: true }))
      .toMatchObject({ tag: 'scheduleUnknown', reason: 'forbidden' });
    expect(run(apiErr(409, 'DOCUMENT_HASH_CONFLICT'), { usedAsyncPublish: true }))
      .toMatchObject({ tag: 'scheduleUnknown', reason: 'document_conflict' });
  });

  it('treats a pre-send transport drop as a plain retriable error', () => {
    const state = run(new Error('Network request failed'), { publicationRequestStarted: false });
    expect(state).toMatchObject({ tag: 'error', reason: 'network', canRetry: true });
  });

  it('stamps typed reasons for server rejections', () => {
    expect(run(apiErr(500))).toMatchObject({ tag: 'unknown', reason: 'server_error' });
    expect(run(apiErr(429))).toMatchObject({ tag: 'unknown', reason: 'rate_limited' });
    expect(run(apiErr(409, 'IDEMPOTENCY_CONFLICT'))).toMatchObject({ tag: 'unknown', reason: 'publication_rejected' });
    expect(run(apiErr(403))).toMatchObject({ tag: 'error', reason: 'forbidden' });
    expect(run(new PublishFlowError('validation', 'bad doc'), { publicationRequestStarted: false }))
      .toMatchObject({ tag: 'error', reason: 'validation' });
    expect(run(new Error('mystery'))).toMatchObject({ tag: 'unknown', reason: 'raw' });
  });

  it('returns to review on abort without recording a failure', () => {
    const controller = new AbortController();
    controller.abort();
    expect(run(new Error('anything'), { abortController: controller, publicationRequestStarted: false }))
      .toEqual({ tag: 'review' });
    expect(run(new DOMException('aborted', 'AbortError'), { abortController: controller }))
      .toMatchObject({ tag: 'unknown', reason: 'aborted' });
  });

  it('resolves authored fallbacks through the messageKey, never verbatim', () => {
    // t is a passthrough here, so a keyed message surfaces as its key —
    // proof the copy came from the catalog, not the error literal.
    expect(run(new PublishAsyncFailedError('s', null)))
      .toMatchObject({ tag: 'error', reason: 'publication_failed', message: 'publish.publicationFailedFallback' });
    expect(run(new PublishFlowError('media_upload_paused', 'literal', { messageKey: 'publish.uploadPaused' }), { publicationRequestStarted: false }))
      .toMatchObject({ tag: 'error', reason: 'media_upload_paused', message: 'publish.uploadPaused' });
    // A thrown Error keeps its own words; only the non-Error fallback is
    // ours to word — it resolves through genericError.
    expect(run(new Error('mystery'), { publicationRequestStarted: false }))
      .toMatchObject({ tag: 'error', reason: 'raw', message: 'mystery' });
    expect(run('a string thrown?', { publicationRequestStarted: false }))
      .toMatchObject({ tag: 'error', reason: 'raw', message: 'publish.genericError' });
  });

  it('keeps server and transport words verbatim on unknown outcomes', () => {
    // A keyed timeout still lands on scheduleUnknown with the keyed
    // detail; a post-send network drop gets the connectivity sentence,
    // not the transport error text.
    expect(run(new PublishAsyncTimeoutError('s')))
      .toMatchObject({ tag: 'scheduleUnknown', detail: 'publish.stillProcessing' });
    expect(run(new Error('Network request failed')))
      .toMatchObject({ tag: 'unknown', detail: 'publish.networkUnknownDetail' });
  });
});
