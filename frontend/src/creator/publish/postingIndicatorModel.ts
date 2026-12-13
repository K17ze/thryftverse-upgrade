// ── Posting indicator read model ───────────────────────────────────
// Pure derivation that merges the two real posting-state stores into
// one feed-level verdict — the IG "posting… / posted / couldn't post"
// feed-header grammar:
//
//   UploadManager jobs          — real byte progress for local media
//   publicationAttemptStore     — the publish/schedule command outcome
//
// The jobs cover byte transfer only; the attempt covers the publish
// command that follows. A post can be mid-pipeline with only one of
// the two populated (uploads still queued vs. uploads done + publish
// request in flight), so the derivation treats them as one pipeline
// with a fixed precedence.
//
// Honesty contract (same grammar as CreatorPublishStates.SharingStateView —
// never invent a new label for an existing truth):
//   offline      → "Waiting for a connection"     (waitingForConnection)
//   stalled      → "This is taking longer…"        (takingLonger)
//   uploading    → "Uploading N%"                  (uploadingPct, real bytes)
//   confirming   → "Confirming your post…"         (confirming — includes the
//                   attempt 'sending' window: bytes done, server deciding)
//   paused       → "Upload paused"                 (posting.paused — a real
//                   parked queue the user can resume)
//   unknownOutcome → "We can't confirm this post yet" (resultUnknown — the
//                   honest ambiguous outcome, not a fake spinner)
//   failed       → "Couldn't publish"              (errorTitle)
//   posted       → "Published"                     (sharedTitle)
//   scheduled    → "Scheduled"                     (scheduledTitle)
import type { DraftMeta } from '../core/projectStore/drafts';
import type { CreatorDraftStorageOrigin } from '../core/projectStore/draftStorage';
import type { UploadJob } from '../core/upload/UploadTypes';
import type { PublicationAttempt } from './publicationAttemptStore';

// ── Timing constants ───────────────────────────────────────────────
/** How long a just-committed attempt keeps the "Published" state on
 *  screen before the indicator fades — IG's brief confirmation beat. */
export const POSTED_DISPLAY_MS = 6_000;
/** How long a terminal failed attempt stays surfaced on the feed.
 *  24h matches the "finish posting" nag window — after that the draft
 *  list is the recovery surface and the feed stops carrying it. */
export const FAILED_SURFACE_MS = 24 * 60 * 60 * 1_000;
/** Leave a route back to the saved draft briefly after its uploads finish. */
export const PUBLISH_TAIL_MS = 30_000;

/** Job statuses that count as live pipeline work. */
const IN_FLIGHT_STATUSES: ReadonlySet<UploadJob['status']> = new Set([
  'queued',
  'initiating',
  'uploading',
  'confirming',
  'stalled',
]);

export type PostingIndicatorPhase =
  | 'offline'
  | 'stalled'
  | 'uploading'
  | 'confirming'
  | 'paused'
  | 'unknownOutcome'
  | 'uploaded'
  | 'failed'
  | 'posted'
  | 'scheduled';

/** Localized status or action for each phase. */
export type PostingLabelKey =
  | 'publish.waitingForConnection'
  | 'publish.takingLonger'
  | 'publish.uploadingPct'
  | 'publish.confirming'
  | 'publish.posting.paused'
  | 'publish.resultUnknown'
  | 'common:mediaUpload.openDraft'
  | 'publish.errorTitle'
  | 'publish.sharedTitle'
  | 'publish.scheduledTitle';

export const PHASE_LABEL_KEY: Record<PostingIndicatorPhase, PostingLabelKey> = {
  offline: 'publish.waitingForConnection',
  stalled: 'publish.takingLonger',
  uploading: 'publish.uploadingPct',
  confirming: 'publish.confirming',
  paused: 'publish.posting.paused',
  unknownOutcome: 'publish.resultUnknown',
  uploaded: 'common:mediaUpload.openDraft',
  failed: 'publish.errorTitle',
  posted: 'publish.sharedTitle',
  scheduled: 'publish.scheduledTitle',
};

/** What the row's tap does. 'none' covers the non-interactive states. */
export type PostingTapAction =
  /** Re-queue failed upload jobs — the real byte retry. */
  | { kind: 'retryJobs'; jobIds: string[] }
  /** Resume user-paused upload jobs. */
  | { kind: 'resumeJobs'; jobIds: string[] }
  /** Open the draft in the studio — posting status + finish-posting live
   *  there (the publish sheet is hosted inside the composer). */
  | { kind: 'openDraft'; documentId: string; documentType: 'look' | 'poster' }
  /** Server-side outcome is ambiguous — reconcile the attempt, then open
   *  the draft so the user can finish posting if nothing landed. */
  | { kind: 'checkAndOpenDraft'; documentId: string; documentType: 'look' | 'poster' }
  | { kind: 'none' };

export type PostingThumb =
  /** A real image file the job is uploading — rendered directly. */
  | { kind: 'image'; uri: string }
  /** No renderable file (video job or attempt-only post) — resolve the
   *  draft index thumbnail, which carries the video poster frame when
   *  one exists. `preferVideoGlyph` picks the fallback glyph when the
   *  draft has no stored thumbnail. */
  | { kind: 'draft'; documentId: string; preferVideoGlyph: boolean }
  | { kind: 'none' };

export interface PostingIndicatorModel {
  visible: boolean;
  phase: PostingIndicatorPhase | null;
  /** Localized status or action for the row. */
  labelKey: PostingLabelKey | null;
  /** Whole-percent value for the 'uploading' label interpolation. */
  pct: number;
  /** Real transmitted-byte fraction 0–1. Holds at 1 once bytes are done
   *  and only server work remains — never a fabricated fill. */
  progress: number;
  thumb: PostingThumb;
  tap: PostingTapAction;
  /** The document this post belongs to (nav + draft-thumb lookup). */
  documentId: string | null;
  documentType: 'look' | 'poster' | null;
  /** Stable key identifying the failure cluster — changes when a NEW
   *  failure surfaces so a user-dismissed banner re-arms honestly. */
  failureKey: string | null;
  /**
   * Epoch ms when the verdict should be re-derived even if nothing new
   * happened — time-windowed phases ('posted' display, publish tail,
   * 'sending' ageing into 'unknown') have no event that fires when the
   * window lapses. Null for event-driven states.
   */
  revalidateAt: number | null;
}

const HIDDEN: PostingIndicatorModel = {
  visible: false,
  phase: null,
  labelKey: null,
  pct: 0,
  progress: 0,
  thumb: { kind: 'none' },
  tap: { kind: 'none' },
  documentId: null,
  documentType: null,
  failureKey: null,
  revalidateAt: null,
};

/** Attempts in 'sending' age into 'unknown' at this age — mirrors
 *  SENDING_TIMEOUT_MS in publicationAttemptStore. */
export const SENDING_STALE_MS = 30_000;

export interface PostingIndicatorInput {
  /** All upload jobs across projects (useUploadManager() unfiltered). */
  jobs: UploadJob[];
  /** Queue parked because there is no usable route (manager's NetInfo gate). */
  isOffline: boolean;
  /** 'sending' | 'unknown' persisted attempts. */
  pendingAttempts: PublicationAttempt[];
  /** 'committed' | 'failed' attempts settled within the caller's window. */
  recentAttempts: PublicationAttempt[];
  now: number;
}

function documentTypeForJob(job: UploadJob): 'look' | 'poster' {
  // The send queues media under the destination folder ('looks' |
  // 'posters') — the folder is the only destination evidence a bare job
  // carries, and 'posters' is the only non-look folder the publisher writes.
  return job.folder === 'looks' ? 'look' : 'poster';
}

function documentTypeForAttempt(attempt: PublicationAttempt): 'look' | 'poster' {
  return attempt.destination === 'look' ? 'look' : 'poster';
}

/** Newest live job — the post the user most recently acted on. */
function primaryJob(jobs: UploadJob[]): UploadJob | undefined {
  let best: UploadJob | undefined;
  for (const job of jobs) {
    if (!best || job.updatedAt > best.updatedAt) best = job;
  }
  return best;
}

function mostRecentAttempt(attempts: PublicationAttempt[]): PublicationAttempt | undefined {
  let best: PublicationAttempt | undefined;
  for (const a of attempts) {
    if (!best || a.requestStartedAt > best.requestStartedAt) best = a;
  }
  return best;
}

function settleTimestamp(attempt: PublicationAttempt): number {
  // lastCheckedAt is written on every terminal transition; requestStartedAt
  // is the fallback for records that settled without a check stamp.
  const stamp = attempt.lastCheckedAt ?? attempt.requestStartedAt;
  const t = new Date(stamp).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** Newest terminal row by settle time — a later commit must outrank an
 *  earlier-starting failure that happened to be written first, so the
 *  settled beat keys on when the outcome landed, not when it started. */
function mostRecentSettledAttempt(attempts: PublicationAttempt[]): PublicationAttempt | undefined {
  let best: PublicationAttempt | undefined;
  for (const a of attempts) {
    if (!best || settleTimestamp(a) > settleTimestamp(best)) best = a;
  }
  return best;
}

/** Resolve the same draft namespace the editor will reopen. */
export function resolvePostingDraft(
  documentId: string,
  documentType: DraftMeta['type'],
  libraries: readonly { origin: CreatorDraftStorageOrigin; drafts: DraftMeta[] }[],
): { origin: CreatorDraftStorageOrigin; draft: DraftMeta } | null {
  const matches = libraries.flatMap(({ origin, drafts }) =>
    drafts.filter((draft) => draft.id === documentId && draft.type === documentType)
      .map((draft) => ({ origin, draft })),
  );
  return matches.length === 1 && !matches[0].draft.quarantinedAt ? matches[0] : null;
}

/** One feed row describes the most recently active visible draft. */
export function derivePostingIndicatorModel(input: PostingIndicatorInput): PostingIndicatorModel {
  const projects = new Map<string, PostingIndicatorInput & { activityAt: number }>();
  const projectFor = (documentId: string, activityAt: number) => {
    let project = projects.get(documentId);
    if (!project) {
      project = { jobs: [], pendingAttempts: [], recentAttempts: [], now: input.now, isOffline: input.isOffline, activityAt };
      projects.set(documentId, project);
    } else {
      project.activityAt = Math.max(project.activityAt, activityAt);
    }
    return project;
  };
  for (const job of input.jobs) {
    if (job.status !== 'cancelled') projectFor(job.projectId, job.updatedAt).jobs.push(job);
  }
  for (const attempt of input.pendingAttempts) {
    projectFor(attempt.documentId, Date.parse(attempt.requestStartedAt) || 0).pendingAttempts.push(attempt);
  }
  for (const attempt of input.recentAttempts) {
    projectFor(attempt.documentId, settleTimestamp(attempt)).recentAttempts.push(attempt);
  }

  let selected = HIDDEN;
  let latest = Number.NEGATIVE_INFINITY;
  for (const project of projects.values()) {
    if (project.activityAt <= latest) continue;
    const model = deriveDraftPostingState(project);
    if (!model.visible) continue;
    latest = project.activityAt;
    selected = model;
  }
  return selected;
}

function deriveDraftPostingState(input: PostingIndicatorInput): PostingIndicatorModel {
  const { isOffline, pendingAttempts, recentAttempts, now } = input;
  const settledAttempt = mostRecentSettledAttempt(recentAttempts);
  const pendingAttempt = mostRecentAttempt(pendingAttempts);
  const committed = mostRecentSettledAttempt(recentAttempts.filter((attempt) => attempt.state === 'committed'));
  const committedRequestAt = committed ? Date.parse(committed.requestStartedAt) : Number.NEGATIVE_INFINITY;
  const live = input.jobs.filter((job) => !(job.createdAt <= committedRequestAt));
  const inFlight = live.filter((j) => IN_FLIGHT_STATUSES.has(j.status));
  const failedJobs = live.filter((j) => j.status === 'failed');
  const pausedJobs = live.filter((j) => j.status === 'paused');

  // Real transmitted-byte fraction across live jobs — the same
  // sum(progress × sizeBytes) / sum(sizeBytes) the hook computes, derived
  // here so the model stays pure and testable.
  let totalBytes = 0;
  let uploadedBytes = 0;
  for (const j of live) {
    const bytes = j.preparedSource?.sizeBytes ?? j.sizeBytes;
    totalBytes += bytes;
    uploadedBytes += j.progress * bytes;
  }
  const byteProgress = totalBytes > 0 ? Math.min(1, uploadedBytes / totalBytes) : 0;
  const pct = Math.min(100, Math.max(0, Math.round(byteProgress * 100)));

  const job = primaryJob(live);
  const docId = job?.projectId ?? pendingAttempt?.documentId ?? settledAttempt?.documentId ?? null;
  const docType = job
    ? documentTypeForJob(job)
    : pendingAttempt
      ? documentTypeForAttempt(pendingAttempt)
      : settledAttempt
        ? documentTypeForAttempt(settledAttempt)
        : null;

  const thumb: PostingThumb = (() => {
    if (!docId) return { kind: 'none' };
    const imageJob = live.find((j) => j.mimeType.startsWith('image/') && j.localPath !== '');
    if (imageJob) return { kind: 'image', uri: imageJob.localPath };
    const anyVideo = live.some((j) => j.mimeType.startsWith('video/'));
    return { kind: 'draft', documentId: docId, preferVideoGlyph: anyVideo };
  })();

  const finish = (partial: Partial<PostingIndicatorModel> & { phase: PostingIndicatorPhase }): PostingIndicatorModel => ({
    ...HIDDEN,
    visible: true,
    labelKey: PHASE_LABEL_KEY[partial.phase],
    pct,
    progress: byteProgress,
    thumb,
    documentId: docId,
    documentType: docType,
    ...partial,
  });

  // Once a command exists, its receipt governs this draft.
  if (pendingAttempt) {
    const startsAt = Date.parse(pendingAttempt.requestStartedAt);
    const staleAt = startsAt + SENDING_STALE_MS;
    const unresolved = pendingAttempt.state === 'unknown' || !Number.isFinite(staleAt) || now >= staleAt;
    return finish({
      phase: unresolved ? 'unknownOutcome' : 'confirming',
      progress: 1,
      tap: {
        kind: unresolved ? 'checkAndOpenDraft' : 'openDraft',
        documentId: pendingAttempt.documentId,
        documentType: documentTypeForAttempt(pendingAttempt),
      },
      revalidateAt: unresolved ? null : staleAt,
    });
  }

  // ── 1. Failed upload jobs — the byte retry is real and one-tap. ──
  if (failedJobs.length > 0) {
    return finish({
      phase: 'failed',
      tap: { kind: 'retryJobs', jobIds: failedJobs.map((j) => j.id) },
      failureKey: `jobs:${failedJobs.map((job) => `${job.id}:${job.updatedAt}`).sort().join(',')}`,
    });
  }

  // ── 2. Recently failed publish attempt — republishing needs the
  //      draft, so the tap opens the studio on the failed document.
  //      A failure superseded by a later COMMITTED attempt for the same
  //      document is resolved truth: the post landed, so the banner must
  //      not report a failure that the server already disproved. ──
  const failedAttempt = settledAttempt?.state === 'failed' && now - settleTimestamp(settledAttempt) < FAILED_SURFACE_MS
    ? settledAttempt
    : undefined;
  if (failedAttempt && inFlight.length === 0) {
    return finish({
      phase: 'failed',
      tap: {
        kind: 'openDraft',
        documentId: failedAttempt.documentId,
        documentType: documentTypeForAttempt(failedAttempt),
      },
      documentId: failedAttempt.documentId,
      documentType: documentTypeForAttempt(failedAttempt),
      failureKey: `attempt:${failedAttempt.attemptId}`,
      revalidateAt: settleTimestamp(failedAttempt) + FAILED_SURFACE_MS,
    });
  }

  // ── 3. Parked queue — paused jobs with nothing in flight. ──
  if (pausedJobs.length > 0 && inFlight.length === 0) {
    return finish({
      phase: 'paused',
      tap: { kind: 'resumeJobs', jobIds: pausedJobs.map((j) => j.id) },
    });
  }

  // ── 4. Live upload work — offline > stalled > confirming > bytes. ──
  if (inFlight.length > 0 && docId && docType) {
    const tap: PostingTapAction = { kind: 'openDraft', documentId: docId, documentType: docType };
    if (isOffline) return finish({ phase: 'offline', tap });
    if (inFlight.some((j) => j.status === 'stalled')) return finish({ phase: 'stalled', tap });
    const anyTransferring = inFlight.some(
      (j) => j.status === 'queued' || j.status === 'initiating' || j.status === 'uploading',
    );
    if (!anyTransferring) {
      // Every live job is past the byte boundary — server confirmation.
      return finish({ phase: 'confirming', progress: 1, tap });
    }
    return finish({
      phase: 'uploading',
      tap,
    });
  }

  // ── 6. Recently settled attempt — the brief terminal beat. ──
  if (settledAttempt && now - settleTimestamp(settledAttempt) < POSTED_DISPLAY_MS) {
    if (settledAttempt.state === 'committed') {
      // A schedule row committed with a future dueAt is "Scheduled",
      // not "Published" — the scheduledFor stamp distinguishes it from
      // the async publish-now path that shares commandType 'schedule'.
      return finish({
        phase: settledAttempt.scheduledFor ? 'scheduled' : 'posted',
        progress: 1,
        revalidateAt: settleTimestamp(settledAttempt) + POSTED_DISPLAY_MS,
      });
    }
    // settledAttempt.state === 'failed' inside the display window —
    // covered by (2) with the longer surface window; unreachable here
    // only when the failure is older than FAILED_SURFACE_MS.
    return HIDDEN;
  }

  // Upload receipts prove that media arrived. A separate publication
  // attempt is required before the feed can say the server is confirming a post.
  if (docId && docType && live.length > 0
    && live.every((job) => job.status === 'completed' && job.finalizationId && job.remoteUrl)) {
    const expiresAt = Math.max(...live.map((job) => job.updatedAt)) + PUBLISH_TAIL_MS;
    if (now < expiresAt) {
      return finish({
        phase: 'uploaded',
        progress: 1,
        tap: { kind: 'openDraft', documentId: docId, documentType: docType },
        revalidateAt: expiresAt,
      });
    }
  }

  return HIDDEN;
}
