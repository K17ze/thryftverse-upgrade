/**
 * PostingIndicator read-model tests — the feed-level posting state is a
 * pure derivation over upload jobs + persisted publication attempts, so
 * every grammar claim is testable without rendering:
 *  - truthful phase precedence (offline > stalled > confirming > bytes)
 *  - failed jobs → one-tap retry; failed attempts → finish-posting nav
 *  - 'sending' attempts age toward an honest unknown outcome
 *  - committed attempts show a bounded "Published" beat; real schedules
 *    are labelled "Scheduled", never "Published"
 */
import { describe, expect, it } from 'vitest';
import {
  derivePostingIndicatorModel,
  FAILED_SURFACE_MS,
  POSTED_DISPLAY_MS,
  PUBLISH_TAIL_MS,
  SENDING_STALE_MS,
  type PostingIndicatorInput,
} from '../postingIndicatorModel';
import type { UploadJob, UploadJobStatus } from '../../core/upload/UploadTypes';
import type { PublicationAttempt } from '../publicationAttemptStore';

const NOW = 1_800_000_000_000;

function makeJob(id: string, status: UploadJobStatus, over: Partial<UploadJob> = {}): UploadJob {
  return {
    id,
    projectId: 'doc-1',
    assetId: `layer::mediaUri::${id}`,
    localPath: `file:///tmp/${id}.jpg`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: 1000,
    status,
    progress: 0,
    retries: 0,
    maxRetries: 5,
    folder: 'posters',
    createdAt: NOW - 10_000,
    updatedAt: NOW,
    ...over,
  };
}

function makeAttempt(over: Partial<PublicationAttempt> = {}): PublicationAttempt {
  return {
    attemptId: 'attempt-1',
    documentId: 'doc-1',
    expectedHash: 'hash',
    destination: 'poster',
    state: 'sending',
    requestStartedAt: new Date(NOW - 5_000).toISOString(),
    lastCheckedAt: null,
    targetId: null,
    failureCode: null,
    commandType: 'publish',
    ...over,
  };
}

function input(over: Partial<PostingIndicatorInput> = {}): PostingIndicatorInput {
  return {
    jobs: [],
    isOffline: false,
    pendingAttempts: [],
    recentAttempts: [],
    now: NOW,
    ...over,
  };
}

describe('derivePostingIndicatorModel', () => {
  it('is hidden with no jobs and no attempts', () => {
    const m = derivePostingIndicatorModel(input());
    expect(m.visible).toBe(false);
    expect(m.phase).toBeNull();
  });

  it('reports real byte progress during transfer', () => {
    const m = derivePostingIndicatorModel(
      input({
        jobs: [makeJob('a', 'uploading', { progress: 0.4 })],
      }),
    );
    expect(m.phase).toBe('uploading');
    expect(m.pct).toBe(40);
    expect(m.progress).toBeCloseTo(0.4);
    expect(m.labelKey).toBe('publish.uploadingPct');
    // The row reopens the draft — posting status lives in the studio.
    expect(m.tap).toEqual({ kind: 'openDraft', documentId: 'doc-1', documentType: 'poster' });
  });

  it('aggregates bytes across jobs instead of counting them', () => {
    const m = derivePostingIndicatorModel(
      input({
        jobs: [
          makeJob('a', 'uploading', { progress: 0.5, sizeBytes: 3000 }),
          makeJob('b', 'queued', { progress: 0, sizeBytes: 1000 }),
        ],
      }),
    );
    expect(m.phase).toBe('uploading');
    expect(m.progress).toBeCloseTo(0.375);
    expect(m.pct).toBe(38);
  });

  it('lets a parked queue outrank a stall — offline wins', () => {
    const m = derivePostingIndicatorModel(
      input({
        isOffline: true,
        jobs: [makeJob('a', 'stalled', { progress: 0.2 })],
      }),
    );
    expect(m.phase).toBe('offline');
    expect(m.labelKey).toBe('publish.waitingForConnection');
    expect(m.progress).toBeCloseTo(0.2);
  });

  it('surfaces a stall honestly while online', () => {
    const m = derivePostingIndicatorModel(
      input({ jobs: [makeJob('a', 'stalled', { progress: 0.6 })] }),
    );
    expect(m.phase).toBe('stalled');
    expect(m.labelKey).toBe('publish.takingLonger');
  });

  it('reads server confirmation once every live job is past bytes', () => {
    const m = derivePostingIndicatorModel(
      input({
        jobs: [
          makeJob('a', 'confirming', { progress: 1 }),
          makeJob('b', 'completed', { progress: 1 }),
        ],
      }),
    );
    expect(m.phase).toBe('confirming');
    expect(m.progress).toBe(1);
    expect(m.labelKey).toBe('publish.confirming');
  });

  it('reports queued + initiating work as uploading at 0%', () => {
    const m = derivePostingIndicatorModel(
      input({ jobs: [makeJob('a', 'initiating'), makeJob('b', 'queued')] }),
    );
    expect(m.phase).toBe('uploading');
    expect(m.pct).toBe(0);
  });

  it('surfaces a paused queue as resumable, not failed', () => {
    const m = derivePostingIndicatorModel(
      input({ jobs: [makeJob('a', 'paused', { progress: 0.3 })] }),
    );
    expect(m.phase).toBe('paused');
    expect(m.tap).toEqual({ kind: 'resumeJobs', jobIds: ['a'] });
  });

  it('turns failed jobs into a real one-tap retry', () => {
    const m = derivePostingIndicatorModel(
      input({ jobs: [makeJob('a', 'failed'), makeJob('b', 'failed')] }),
    );
    expect(m.phase).toBe('failed');
    expect(m.tap).toEqual({ kind: 'retryJobs', jobIds: ['a', 'b'] });
    expect(m.failureKey).toContain('jobs:');
  });

  it('routes a failed attempt to finish-posting instead of a fake retry', () => {
    const attempt = makeAttempt({
      state: 'failed',
      failureCode: 'NOT_FOUND',
      lastCheckedAt: new Date(NOW - 1_000).toISOString(),
    });
    const m = derivePostingIndicatorModel(input({ recentAttempts: [attempt] }));
    expect(m.phase).toBe('failed');
    expect(m.tap).toEqual({ kind: 'openDraft', documentId: 'doc-1', documentType: 'poster' });
    expect(m.failureKey).toBe('attempt:attempt-1');
  });

  it('drops a failed attempt that a later commit already disproved', () => {
    const failed = makeAttempt({
      attemptId: 'attempt-old',
      state: 'failed',
      lastCheckedAt: new Date(NOW - 4_000).toISOString(),
    });
    const committed = makeAttempt({
      attemptId: 'attempt-new',
      state: 'committed',
      targetId: 'pub-1',
      lastCheckedAt: new Date(NOW - 2_000).toISOString(),
    });
    const m = derivePostingIndicatorModel(input({ recentAttempts: [failed, committed] }));
    // The post landed — a stale failure must not shadow the commit beat.
    expect(m.phase).toBe('posted');
  });

  it('shows "confirming" while the attempt is sending, ageing toward unknown', () => {
    const attempt = makeAttempt({
      state: 'sending',
      requestStartedAt: new Date(NOW - 10_000).toISOString(),
    });
    const m = derivePostingIndicatorModel(input({ pendingAttempts: [attempt] }));
    expect(m.phase).toBe('confirming');
    expect(m.revalidateAt).toBe(NOW - 10_000 + SENDING_STALE_MS);
  });

  it('labels a persisted unknown outcome honestly with a check action', () => {
    const attempt = makeAttempt({ state: 'unknown' });
    const m = derivePostingIndicatorModel(input({ pendingAttempts: [attempt] }));
    expect(m.phase).toBe('unknownOutcome');
    expect(m.labelKey).toBe('publish.resultUnknown');
    expect(m.tap).toEqual({ kind: 'checkAndOpenDraft', documentId: 'doc-1', documentType: 'poster' });
  });

  it('shows the brief Published beat after commit, bounded by the window', () => {
    const committed = makeAttempt({
      state: 'committed',
      targetId: 'pub-9',
      lastCheckedAt: new Date(NOW - 2_000).toISOString(),
    });
    const m = derivePostingIndicatorModel(input({ recentAttempts: [committed] }));
    expect(m.phase).toBe('posted');
    expect(m.labelKey).toBe('publish.sharedTitle');
    expect(m.revalidateAt).toBe(NOW - 2_000 + POSTED_DISPLAY_MS);
    expect(m.tap.kind).toBe('none');
  });

  it('labels a genuine future schedule as Scheduled, never Published', () => {
    const committed = makeAttempt({
      state: 'committed',
      commandType: 'schedule',
      scheduledFor: new Date(NOW + 3_600_000).toISOString(),
      lastCheckedAt: new Date(NOW - 1_000).toISOString(),
    });
    const m = derivePostingIndicatorModel(input({ recentAttempts: [committed] }));
    expect(m.phase).toBe('scheduled');
    expect(m.labelKey).toBe('publish.scheduledTitle');
  });

  it('keeps the indicator up through the document-save tail window', () => {
    const m = derivePostingIndicatorModel(
      input({
        jobs: [makeJob('a', 'completed', { progress: 1, updatedAt: NOW - 2_000 })],
      }),
    );
    expect(m.phase).toBe('confirming');
    expect(m.revalidateAt).toBe(NOW - 2_000 + PUBLISH_TAIL_MS);
  });

  it('hides once the publish tail lapses with no attempt — the publish died silently', () => {
    const m = derivePostingIndicatorModel(
      input({
        jobs: [makeJob('a', 'completed', { progress: 1, updatedAt: NOW - PUBLISH_TAIL_MS - 1 })],
      }),
    );
    expect(m.visible).toBe(false);
  });

  it('hides an old failed attempt past the surface window', () => {
    const attempt = makeAttempt({
      state: 'failed',
      lastCheckedAt: new Date(NOW - FAILED_SURFACE_MS - 1).toISOString(),
    });
    const m = derivePostingIndicatorModel(input({ recentAttempts: [attempt] }));
    expect(m.visible).toBe(false);
  });

  it('ignores cancelled jobs entirely', () => {
    const m = derivePostingIndicatorModel(
      input({ jobs: [makeJob('a', 'cancelled', { progress: 0.5 })] }),
    );
    expect(m.visible).toBe(false);
  });

  it('uses the uploading image as the thumb; video falls back to the draft poster', () => {
    const withImage = derivePostingIndicatorModel(
      input({ jobs: [makeJob('a', 'uploading', { localPath: 'file:///x/photo.jpg' })] }),
    );
    expect(withImage.thumb).toEqual({ kind: 'image', uri: 'file:///x/photo.jpg' });

    const withVideo = derivePostingIndicatorModel(
      input({
        jobs: [makeJob('v', 'uploading', {
          mimeType: 'video/mp4',
          localPath: 'file:///x/clip.mp4',
        })],
      }),
    );
    expect(withVideo.thumb).toEqual({ kind: 'draft', documentId: 'doc-1', preferVideoGlyph: true });
  });

  it('maps the upload folder to the draft document type for navigation', () => {
    const look = derivePostingIndicatorModel(
      input({ jobs: [makeJob('a', 'uploading', { folder: 'looks' })] }),
    );
    expect(look.documentType).toBe('look');

    const poster = derivePostingIndicatorModel(
      input({ jobs: [makeJob('a', 'uploading', { folder: 'posters' })] }),
    );
    expect(poster.documentType).toBe('poster');
  });
});
