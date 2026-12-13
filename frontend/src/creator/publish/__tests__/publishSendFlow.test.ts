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
  type PublishVeto,
} from '../publishGuards';
import { mapPublishErrorToState, uploadLocalMediaForPublish } from '../publishExecution';
import type { PublishState } from '../publishWorkflowShared';
import type { UploadJob } from '../../core/upload/UploadTypes';
import { createEmptyDocument, createMediaLayer, type CreatorDocument } from '../../core/projectStore/composition';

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

describe('publish media batch', () => {
  function fixture() {
    const document = createEmptyDocument('look');
    document.pages[0].layers = [createMediaLayer({ uri: 'file:///a.jpg', kind: 'image' })];
    const controller = new AbortController();
    const uploadManager = {
      queueUpload: vi.fn().mockResolvedValue('job-1'),
      waitForCompletion: vi.fn(),
      cancelJob: vi.fn(),
    };
    const params: Parameters<typeof uploadLocalMediaForPublish>[0] = {
      document,
      uploadManager,
      signal: controller.signal,
      progressWidth: { value: 0 } as Parameters<typeof uploadLocalMediaForPublish>[0]['progressWidth'],
      reduceMotion: true,
      spring: {} as Parameters<typeof uploadLocalMediaForPublish>[0]['spring'],
      setPublishState: vi.fn(),
    };
    return { controller, uploadManager, params };
  }

  it('attaches the receipt from the queued job and ignores obsolete job results', async () => {
    const { controller, uploadManager, params } = fixture();
    uploadManager.waitForCompletion.mockResolvedValue([
      job({ id: 'obsolete', status: 'failed' }),
      job({ status: 'completed', remoteUrl: 'https://cdn.example/a.jpg', finalizationId: 'final-a', mediaAssetId: 'media-a' }),
    ]);
    const document = await uploadLocalMediaForPublish(params);
    expect(uploadManager.waitForCompletion).toHaveBeenCalledWith({ signal: controller.signal, jobIds: ['job-1'] });
    expect(document?.pages[0].layers[0].payload).toMatchObject({
      mediaUri: 'https://cdn.example/a.jpg', mediaFinalizationId: 'final-a', mediaAssetId: 'media-a',
    });
  });

  it.each([
    { label: 'missing result', jobs: [] },
    { label: 'incomplete receipt', jobs: [job({ status: 'completed', remoteUrl: 'https://cdn.example/a.jpg' })] },
  ])('fails closed for a $label', async ({ jobs }) => {
    const { uploadManager, params } = fixture();
    uploadManager.waitForCompletion.mockResolvedValue(jobs);
    await expect(uploadLocalMediaForPublish(params)).rejects.toMatchObject({ reason: 'media_upload' });
  });

  it.each([true, false])('cleans up a late enqueue only on explicit cancellation (%s)', async (cancelJobs) => {
    const { controller, uploadManager, params } = fixture();
    uploadManager.queueUpload.mockImplementation(async () => {
      controller.abort();
      return 'job-1';
    });
    await expect(uploadLocalMediaForPublish({ ...params, cancelJobsRequested: () => cancelJobs }))
      .resolves.toBeNull();
    expect(uploadManager.waitForCompletion).not.toHaveBeenCalled();
    if (cancelJobs) expect(uploadManager.cancelJob).toHaveBeenCalledWith('job-1', true);
    else expect(uploadManager.cancelJob).not.toHaveBeenCalled();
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

  it('keeps a schedule send ambiguous when the server cannot verify the replay fingerprint', () => {
    // The schedule POST fail-closes a same-key replay whose request
    // fingerprint is missing (legacy row — migration 403) or different
    // (IDEMPOTENCY_CONFLICT). Either answer leaves the schedule row's
    // existence under this key unresolved: an unknown outcome routed to
    // the schedule-check surface — never success, never a definitive
    // rejection the user could treat as "nothing happened".
    expect(run(apiErr(409, 'IDEMPOTENCY_REPLAY_UNVERIFIABLE'), { usedAsyncPublish: true }))
      .toMatchObject({ tag: 'scheduleUnknown', reason: 'publication_rejected' });
    const scheduledDoc = {
      ...document,
      metadata: { scheduledFor: '2030-01-01T00:00:00.000Z' },
    } as unknown as CreatorDocument;
    expect(run(apiErr(409, 'IDEMPOTENCY_CONFLICT'), { document: scheduledDoc }))
      .toMatchObject({ tag: 'scheduleUnknown', reason: 'publication_rejected' });
    expect(run(apiErr(409, 'IDEMPOTENCY_CONFLICT'), { document: scheduledDoc }))
      .not.toMatchObject({ tag: 'success' });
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
