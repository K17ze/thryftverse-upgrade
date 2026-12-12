import AsyncStorage from '@react-native-async-storage/async-storage';
import { lookupPublicationByKey, lookupScheduleByKey } from '../../services/creatorPublicationsApi';
import type { PublishCommand } from '../../services/creatorPublicationsApi';
import {
  getAccountScope,
  isAccountScopeCurrent,
  subscribeAccountScope,
  type AccountScope,
} from '../../lib/accountScope';

/**
 * Durable publication attempt persistence.
 *
 * Replaces the in-memory `useRef` that previously held the publication
 * attempt ID (idempotency key). If the app unmounted or the process died
 * after the publish request left the device but before the response
 * arrived, the attempt ID was lost — making unknown-outcome recovery
 * impossible. This store persists every attempt to AsyncStorage so
 * `reconcilePublicationAttempts()` can resolve ambiguous outcomes on
 * the next launch.
 *
 * Both publish commands and schedule commands are tracked. The
 * `commandType` field distinguishes them so reconciliation calls the
 * correct server endpoint:
 *  - 'publish'  → GET /creator/documents/:id/publications/:key
 *  - 'schedule' → GET /creator/documents/:id/schedule/:key
 */

const STORAGE_KEY = '@thryftverse/creator/publication_attempts';
/** Attempts older than this in 'sending' state are treated as 'unknown'. */
const SENDING_TIMEOUT_MS = 30_000;
/** Terminal attempts older than this are pruned during reconciliation —
 *  recovery evidence has a shelf life; diagnostics older than a month
 *  belong to logs, not the resumable-attempt store. */
const TERMINAL_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;

export type PublicationAttemptState = 'sending' | 'unknown' | 'committed' | 'failed';

/** Which server command this attempt tracks. */
export type AttemptCommandType = 'publish' | 'schedule';

/** Exact request body needed to safely retry a previously sent command. */
export type PublicationReplayRequest =
  | { kind: 'publish'; command: PublishCommand }
  | {
    kind: 'schedule';
    dueAt: string;
    timezone?: string;
    immediate?: boolean;
    publishCommand: PublishCommand;
  };

export interface PublicationAttempt {
  /** Authenticated owner at the time the command was created. Missing is a legacy ownerless row. */
  ownerId?: string | null;
  attemptId: string;
  documentId: string;
  expectedHash: string;
  destination: string;
  state: PublicationAttemptState;
  requestStartedAt: string;
  lastCheckedAt: string | null;
  targetId: string | null;
  failureCode: string | null;
  /** Distinguishes publish commands from schedule commands. */
  commandType: AttemptCommandType;
  /**
   * ISO dueAt for a genuine scheduled post (the schedule branch writes
   * it). Absent on publish-now attempts — including the async path that
   * shares commandType 'schedule' — so a committed attempt labelled
   * "Scheduled" is always a real future slot, never a render worker
   * finishing early.
   */
  scheduledFor?: string | null;
  /** Immutable request snapshot. Stored for future recovery; never auto-replayed by this store. */
  replayRequest?: PublicationReplayRequest;
}

/** A prior command can still commit, so a fresh idempotency key is unsafe. */
export class PublicationAttemptPendingError extends Error {
  readonly attempt: PublicationAttempt;

  constructor(attempt: PublicationAttempt) {
    super('A previous publication attempt is still unresolved.');
    this.name = 'PublicationAttemptPendingError';
    this.attempt = { ...attempt };
  }
}

// ── Reactive surface ───────────────────────────────────────────────
// The feed-level PostingIndicator subscribes so a mid-publish attempt
// persisted while the sheet was dismissed (or in a previous session)
// surfaces without a poll loop. Listeners are notified after every
// persisted write — they receive no payload; readers re-query.
type AttemptStoreListener = () => void;
const listeners = new Set<AttemptStoreListener>();

// AsyncStorage doesn't provide transactions. A single-process promise lane
// keeps every read/modify/write operation atomic with respect to the other
// publisher surfaces (the sheet, feed indicator and launch reconciliation).
// Keep the lane alive after a failed operation so one storage error cannot
// permanently wedge recovery.
let storeLane: Promise<void> = Promise.resolve();
function inStoreLane<T>(operation: () => Promise<T>): Promise<T> {
  const result = storeLane.then(operation, operation);
  storeLane = result.then(() => undefined, () => undefined);
  return result;
}

/** Subscribe to attempt-store mutations. Returns the unsubscribe fn. */
export function subscribePublicationAttempts(listener: AttemptStoreListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyAttemptStoreChanged(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // A throwing listener must not break persistence for the others.
    }
  }
}

// A session switch changes the attempt read model even when no storage row
// changed, so subscribed surfaces immediately drop the previous owner's lane.
subscribeAccountScope(notifyAttemptStoreChanged);

function belongsToScope(attempt: PublicationAttempt, scope: AccountScope): boolean {
  return scope.ownerId !== null && attempt.ownerId === scope.ownerId;
}

// Older clients treated a missing lookup row as a terminal failure. The
// original request may still have committed later, so recover these as
// unresolved rather than allowing a fresh key for the same document.
function isUnresolved(attempt: PublicationAttempt): boolean {
  return attempt.state === 'sending' || attempt.state === 'unknown'
    || (attempt.state === 'failed' && attempt.failureCode === 'NOT_FOUND');
}

async function readAllUnlocked(): Promise<PublicationAttempt[]> {
  // A missing key is an empty store; a storage I/O failure is not. Let I/O
  // errors abort the transaction so a temporary read outage cannot turn a
  // subsequent mutation into a destructive write of an empty history.
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  // An unreadable record may contain the only key capable of resolving an
  // ambiguous publish. Refuse mutation rather than dropping it on the next
  // read/modify/write. Older rows may omit newer optional fields.
  if (!Array.isArray(parsed) || !parsed.every((item) => Boolean(
    item && typeof item === 'object'
    && typeof (item as PublicationAttempt).attemptId === 'string'
    && typeof (item as PublicationAttempt).documentId === 'string'
    && ['sending', 'unknown', 'committed', 'failed'].includes((item as PublicationAttempt).state),
  ))) {
    throw new Error('Publication attempt history is unreadable');
  }
  return parsed as PublicationAttempt[];
}

async function writeAllUnlocked(attempts: PublicationAttempt[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(attempts));
  notifyAttemptStoreChanged();
}

async function mutateAll<T>(
  scope: AccountScope,
  mutation: (attempts: PublicationAttempt[]) => { result: T; changed: boolean },
): Promise<T | undefined> {
  return inStoreLane(async () => {
    if (scope.ownerId === null || !isAccountScopeCurrent(scope)) return undefined;
    const all = await readAllUnlocked();
    if (!isAccountScopeCurrent(scope)) return undefined;
    const owned = all.filter((attempt) => belongsToScope(attempt, scope));
    const { result, changed } = mutation(owned);
    if (changed) {
      if (!isAccountScopeCurrent(scope)) return undefined;
      let nextOwned = 0;
      const next = all.flatMap((attempt) => {
        if (!belongsToScope(attempt, scope)) return [attempt];
        return nextOwned < owned.length ? [owned[nextOwned++]] : [];
      });
      next.push(...owned.slice(nextOwned));
      await writeAllUnlocked(next);
    }
    return result;
  });
}

async function readForDisplay(scope: AccountScope): Promise<PublicationAttempt[]> {
  if (scope.ownerId === null || !isAccountScopeCurrent(scope)) return [];
  try {
    const attempts = await readAllUnlocked();
    if (!isAccountScopeCurrent(scope)) return [];
    return copyAttempts(attempts.filter((attempt) => belongsToScope(attempt, scope)));
  } catch {
    // Read-only UI callers retain the historical empty-on-storage-error
    // behavior; all mutating transactions still fail closed.
    return [];
  }
}

function copyAttempts(attempts: PublicationAttempt[]): PublicationAttempt[] {
  return attempts.map((attempt) => ({
    ...attempt,
    ...(attempt.replayRequest ? { replayRequest: cloneReplayRequest(attempt.replayRequest) } : {}),
  }));
}

function assertJsonSafe(value: unknown, ancestors = new Set<object>()): void {
  // JSON.stringify omits optional object properties whose value is undefined.
  // PublishCommand builders intentionally produce these from optional fields.
  if (value === undefined) return;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value !== 'object' || ancestors.has(value)) {
    throw new Error('Publication replay request is not JSON-safe');
  }
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new Error('Publication replay request is not JSON-safe');
  }
  ancestors.add(value);
  for (const child of (Array.isArray(value) ? value : Object.values(value))) assertJsonSafe(child, ancestors);
  ancestors.delete(value);
}

function cloneReplayRequest(request: PublicationReplayRequest): PublicationReplayRequest {
  return JSON.parse(JSON.stringify(request)) as PublicationReplayRequest;
}

function isPublishCommand(value: unknown): value is PublishCommand {
  if (!value || typeof value !== 'object') return false;
  const command = value as Partial<PublishCommand>;
  return Number.isInteger(command.revision) && (command.revision ?? -1) >= 0
    && ['look', 'poster', 'moodboard'].includes(command.destination ?? '')
    && (command.audience === undefined || ['public', 'private', 'closeFriends'].includes(command.audience))
    && (command.expiresInHours === undefined || typeof command.expiresInHours === 'number')
    && (command.expectedLockVersion === undefined || Number.isInteger(command.expectedLockVersion))
    && (command.expectedDocumentHash === undefined || typeof command.expectedDocumentHash === 'string')
    && (command.rightsSnapshotId === undefined || typeof command.rightsSnapshotId === 'string')
    && Array.isArray(command.expectedMedia)
    && command.expectedMedia.every((media) => Boolean(media && typeof media === 'object'
      && typeof media.layerId === 'string'
      && typeof media.finalizationId === 'string'
      && ['image', 'video', 'audio'].includes(media.mediaType)
      && typeof media.suppliedUrl === 'string'
      && (media.assetId === undefined || typeof media.assetId === 'string')
      && (media.role === undefined || typeof media.role === 'string')
      && /^https?:\/\//i.test(media.suppliedUrl)));
}

function normalizeReplayRequest(
  attempt: PublicationAttempt,
): PublicationReplayRequest | undefined {
  const request = attempt.replayRequest;
  if (request === undefined) return undefined;
  const commandType = attempt.commandType ?? 'publish';
  const valid = (commandType === 'publish' || commandType === 'schedule')
    && (commandType === 'publish'
    ? Boolean(request && request.kind === 'publish' && isPublishCommand(request.command))
    : Boolean(request && request.kind === 'schedule' && typeof request.dueAt === 'string'
      && Number.isFinite(Date.parse(request.dueAt))
      && (request.timezone === undefined || typeof request.timezone === 'string')
      && (request.immediate === undefined || typeof request.immediate === 'boolean')
      && isPublishCommand(request.publishCommand)));
  if (!valid) throw new Error('Publication replay request is invalid');
  let snapshot: PublicationReplayRequest;
  try {
    assertJsonSafe(request);
    snapshot = cloneReplayRequest(request);
  } catch {
    throw new Error('Publication replay request is not serializable');
  }
  const command = snapshot.kind === 'publish' ? snapshot.command : snapshot.publishCommand;
  // Replay is safe only when the exact body remains bound to this durable
  // attempt. Legacy rows without these fields remain readable, but cannot
  // authorize a retry.
  if (typeof attempt.expectedHash !== 'string' || !attempt.expectedHash
    || typeof attempt.destination !== 'string'
    || command.expectedDocumentHash !== attempt.expectedHash
    || command.destination !== attempt.destination) {
    throw new Error('Publication replay request does not match its attempt');
  }
  return snapshot;
}

/** Persist a new publication attempt before sending the publish request. */
export async function savePublicationAttempt(
  attempt: PublicationAttempt,
  scope: AccountScope = getAccountScope(),
): Promise<void> {
  // Snapshot caller-owned objects before entering the serialized transaction.
  const replayRequest = normalizeReplayRequest(attempt);
  const incoming = { ...attempt, ...(replayRequest ? { replayRequest } : {}) };
  await mutateAll(scope, (all) => {
    // Idempotent local upsert makes replaying the same logical attempt safe
    // without changing its server idempotency key or duplicating feed rows.
    const index = all.findIndex((item) => item.attemptId === attempt.attemptId);
    const pending = all.find((item) => item.documentId === attempt.documentId
      && item.attemptId !== attempt.attemptId
      && isUnresolved(item));
    if (pending) throw new PublicationAttemptPendingError(pending);
    if (index >= 0) {
      const existing = all[index];
      // A duplicate local save can never demote terminal server-receipt
      // evidence back to `sending`. Legitimate retries use a fresh key.
      if (existing.state === 'committed' || existing.state === 'failed') {
        return { result: undefined, changed: false };
      }
      if (existing.replayRequest && replayRequest
        && JSON.stringify(existing.replayRequest) !== JSON.stringify(replayRequest)) {
        throw new Error('Publication replay request is immutable');
      }
      all[index] = {
        ...existing,
        ...incoming,
        // A duplicate metadata save may not erase a previously captured body.
        ...(existing.replayRequest && !replayRequest ? { replayRequest: existing.replayRequest } : {}),
        ownerId: scope.ownerId,
      };
    } else all.push({ ...incoming, ownerId: scope.ownerId });
    return { result: undefined, changed: true };
  });
}

/** Update an attempt's state and associated fields. */
export async function updatePublicationAttemptState(
  attemptId: string,
  updates: Partial<Pick<PublicationAttempt, 'state' | 'targetId' | 'failureCode' | 'lastCheckedAt'>>,
  scope: AccountScope = getAccountScope(),
): Promise<void> {
  try {
    await mutateAll(scope, (all) => {
      const idx = all.findIndex((a) => a.attemptId === attemptId);
      if (idx < 0) return { result: undefined, changed: false };
      const current = all[idx];
      // A verified publication receipt is final. Late timeout/network
      // handlers may still report failure after another path has confirmed
      // success, so they cannot demote committed evidence. Conversely, a
      // later authoritative success may upgrade a tentative 404 failure.
      if (current.state === 'committed' && updates.state !== 'committed') {
        return { result: undefined, changed: false };
      }
      if (current.state === 'failed'
        && !(current.failureCode === 'NOT_FOUND' && (updates.state === 'committed' || updates.state === 'unknown'))) {
        return { result: undefined, changed: false };
      }
      all[idx] = {
        ...current,
        ...updates,
        ...(current.state === 'committed' && current.targetId ? { targetId: current.targetId } : {}),
      };
      return { result: undefined, changed: true };
    });
  } catch {
    // These state advances are best-effort; preserving the prior durable
    // record is safer than surfacing an unhandled rejection to UI callers.
  }
}

/** Remove a committed or failed attempt (cleanup). */
export async function removePublicationAttempt(attemptId: string, scope: AccountScope = getAccountScope()): Promise<void> {
  try {
    await mutateAll(scope, (all) => {
      const kept = all.filter((a) => a.attemptId !== attemptId);
      const changed = kept.length !== all.length;
      if (changed) all.splice(0, all.length, ...kept);
      return { result: undefined, changed };
    });
  } catch {
    // Cleanup is optional; retain the old receipt if storage is unavailable.
  }
}

/** Get all non-terminal attempts for UI display. */
export async function getPendingAttempts(scope: AccountScope = getAccountScope()): Promise<PublicationAttempt[]> {
  return inStoreLane(async () => (await readForDisplay(scope))
    .filter(isUnresolved)
    .map((a) => a.state === 'failed' ? { ...a, state: 'unknown' } : a));
}

/** Get the most recent non-terminal attempt for a document. */
export async function getPendingAttemptForDocument(
  documentId: string,
  commandType?: AttemptCommandType,
  scope: AccountScope = getAccountScope(),
): Promise<PublicationAttempt | null> {
  const pending = await getPendingAttempts(scope);
  const forDoc = pending.filter((a) => a.documentId === documentId
    // Before commandType was introduced, every persisted attempt used the
    // publication receipt endpoint, matching reconciliation's historical
    // else branch. Keep those records selectable as publish attempts.
    && (!commandType || (a.commandType ?? 'publish') === commandType));
  if (forDoc.length === 0) return null;
  forDoc.sort((a, b) => b.requestStartedAt.localeCompare(a.requestStartedAt));
  return forDoc[0] ? copyAttempts([forDoc[0]])[0] : null;
}

/** Return only a validated, detached publish attempt that is safe to replay. */
export async function getReplayablePublishAttempt(
  documentId: string,
  scope: AccountScope = getAccountScope(),
): Promise<PublicationAttempt | null> {
  const attempt = await getPendingAttemptForDocument(documentId, 'publish', scope);
  if (!attempt) return null;
  try {
    const replayRequest = normalizeReplayRequest(attempt);
    return replayRequest?.kind === 'publish'
      ? { ...attempt, replayRequest: cloneReplayRequest(replayRequest) }
      : null;
  } catch {
    return null;
  }
}

/** Strict preflight for a new send: an unreadable store must not look empty. */
export async function getPendingAttemptForSend(
  documentId: string,
  scope: AccountScope = getAccountScope(),
): Promise<PublicationAttempt | null> {
  return inStoreLane(async () => {
    if (scope.ownerId === null || !isAccountScopeCurrent(scope)) return null;
    const all = await readAllUnlocked();
    if (!isAccountScopeCurrent(scope)) return null;
    const pending = all.filter(attempt => belongsToScope(attempt, scope)
      && attempt.documentId === documentId
      && isUnresolved(attempt));
    pending.sort((a, b) => b.requestStartedAt.localeCompare(a.requestStartedAt));
    return pending[0] ? copyAttempts([pending[0]])[0] : null;
  });
}

/**
 * Get attempts that reached a terminal state ('committed' | 'failed')
 * within `windowMs` of now. Drives the indicator's brief "Published" /
 * "Couldn't publish" beats after the active phase ends — the pending
 * feed goes silent the moment a post lands, so the settled window is
 * the only evidence the outcome ever happened.
 */
export async function getSettledAttemptsSince(windowMs: number, scope: AccountScope = getAccountScope()): Promise<PublicationAttempt[]> {
  return inStoreLane(async () => {
    const all = await readForDisplay(scope);
    const cutoff = Date.now() - windowMs;
    return copyAttempts(all.filter((a) => {
      if ((a.state !== 'committed' && a.state !== 'failed') || isUnresolved(a)) return false;
      const stamp = a.lastCheckedAt ?? a.requestStartedAt;
      const t = new Date(stamp).getTime();
      return Number.isFinite(t) && t >= cutoff;
    }));
  });
}

/**
 * Resolve ambiguous publication outcomes.
 *
 * Reads all 'sending'/'unknown' attempts, transitions stale 'sending'
 * entries to 'unknown', then calls the appropriate lookup endpoint for
 * each based on `commandType`:
 *  - 'publish'  → lookupPublicationByKey
 *  - 'schedule' → lookupScheduleByKey
 *
 * Updates the stored state based on the lookup result.
 */
const reconciliations = new Map<number, Promise<void>>();
export function reconcilePublicationAttempts(scope: AccountScope = getAccountScope()): Promise<void> {
  if (scope.ownerId === null || !isAccountScopeCurrent(scope)) return Promise.resolve();
  const existing = reconciliations.get(scope.generation);
  if (existing) return existing;
  const reconciliation = reconcilePublicationAttemptsOnce(scope).catch(() => {
    // A storage read outage leaves durable rows untouched and can be retried
    // on the next launch or feed refresh.
  }).finally(() => {
    if (reconciliations.get(scope.generation) === reconciliation) reconciliations.delete(scope.generation);
  });
  reconciliations.set(scope.generation, reconciliation);
  return reconciliation;
}

async function reconcilePublicationAttemptsOnce(scope: AccountScope): Promise<void> {
  if (!isAccountScopeCurrent(scope)) return;
  const now = Date.now();
  const unknownAttempts = await mutateAll(scope, (all) => {
    let changed = false;
    // Prune long-settled terminal attempts without touching pending or
    // legacy schedule records that still need server reconciliation.
    for (let i = all.length - 1; i >= 0; i -= 1) {
      const attempt = all[i];
      if (attempt.state === 'failed' && attempt.failureCode === 'NOT_FOUND') {
        attempt.state = 'unknown';
        changed = true;
        continue;
      }
      if (attempt.state !== 'committed' && attempt.state !== 'failed') continue;
      const stamp = new Date(attempt.lastCheckedAt ?? attempt.requestStartedAt).getTime();
      if (Number.isFinite(stamp) && now - stamp > TERMINAL_RETENTION_MS) {
        all.splice(i, 1);
        changed = true;
      }
    }
    // A stale send is ambiguous, not failed: only the keyed server receipt
    // can decide whether it committed.
    for (const attempt of all) {
      if (attempt.state !== 'sending') continue;
      const elapsed = now - new Date(attempt.requestStartedAt).getTime();
      if (elapsed > SENDING_TIMEOUT_MS) {
        attempt.state = 'unknown';
        changed = true;
      }
    }
    return {
      result: copyAttempts(all.filter((attempt) => attempt.state === 'unknown')),
      changed,
    };
  }) ?? [];

  // Resolve receipts outside the storage lane so slow network lookups never
  // block new publishes. Reconciliation is single-flight and each result
  // is conditionally applied to the still-unknown logical attempt below.
  for (const attempt of unknownAttempts) {
    if (!isAccountScopeCurrent(scope)) return;
    let updates: Partial<PublicationAttempt> | null = null;
    try {
      if (attempt.commandType === 'schedule') {
        // Schedule reconciliation — look up the schedule row by key.
        const result = await lookupScheduleByKey(attempt.documentId, attempt.attemptId);
        if (result && result.ok && result.documentId === attempt.documentId) {
          if (result.state === 'published') {
            // A schedule ID does not identify the published object.
            if (result.targetId) updates = { state: 'committed', targetId: result.targetId };
          } else if (result.state === 'failed' || result.state === 'cancelled') {
            // Terminal non-success — the publication will never land.
            updates = { state: 'failed', failureCode: result.failureReason ?? result.state.toUpperCase() };
          }
          // 'pending' | 'claimed' — still processing; leave 'unknown'
          // for the next reconciliation cycle.
        }
      } else {
        // Publish reconciliation — look up the publication row by key.
        const result = await lookupPublicationByKey(attempt.documentId, attempt.attemptId);
        if (result && result.ok && result.documentId === attempt.documentId && result.targetId) {
          updates = { state: 'committed', targetId: result.targetId };
        }
      }
    } catch {
      // Lookup itself failed (network error) — leave as 'unknown' for
      // the next reconciliation cycle.
    }
    if (updates) {
      await mutateAll(scope, (all) => {
        const current = all.find((item) => item.attemptId === attempt.attemptId);
        if (!current || (current.state !== 'unknown'
          && !(updates?.state === 'committed' && current.state === 'failed'
            && current.failureCode === 'NOT_FOUND'))) {
          return { result: undefined, changed: false };
        }
        Object.assign(current, updates, { lastCheckedAt: new Date().toISOString() });
        return { result: undefined, changed: true };
      });
    }
  }
}
