/**
 * Durable live-bid attempt store.
 *
 * A bid attempt is the IMMUTABLE identity of a user's intention to bid:
 *
 *   { userId, sessionId, lotId, amount, maxBid, clientBidId }
 *
 * It is written BEFORE the POST is issued so that a response lost to a
 * dropped connection, a backgrounded app, or a process kill never leaves
 * the outcome genuinely unknown — the attempt record survives and is the
 * only key recovery may use. The displayed lot is NEVER the identity:
 * lots roll over mid-session while an attempt stays pinned to the lot it
 * was created for.
 *
 * Storage: synchronous MMKV (`appStorage`) — survives remount, app
 * relaunch and logout (records are scoped by `userId` so an account
 * switch can never resurrect another account's attempt).
 *
 * Lifecycle:
 *   sending   — persisted, POST issued, response not yet processed
 *   unknown   — transport failed after the attempt was persisted (or the
 *               app relaunched with a still-'sending' record past its
 *               settle window): outcome must be recovered, never assumed
 *   accepted  — server committed the bid (POST 201 or outcome lookup)
 *   rejected  — server definitively refused the bid
 *   dismissed — user cleared the unknown-outcome banner; record is kept
 *               as an audit trail but no longer resurfaces
 */

import { appStorage } from '../storage/mmkv';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type LiveBidAttemptState =
  | 'sending'
  | 'unknown'
  | 'accepted'
  | 'rejected';

export interface LiveBidAttempt {
  /** Caller-generated idempotency key — also the storage key. */
  clientBidId: string;
  /** Account that owned the attempt — scopes recovery to this user. */
  userId: string;
  sessionId: string;
  /** The lot the bid was created against — never the displayed lot. */
  lotId: string;
  amount: number;
  /** Migration 358 — the armed proxy ceiling the attempt was created with
   *  (GBP major units; null on a plain bid). Part of the attempt's
   *  identity: the same-key retry re-sends it, so the replayed contract
   *  matches the one committed. Records written before this field existed
   *  read back without it — consumers treat absent as null.
   *
   *  Replay-mismatch rule (streaming.ts replayPayloadMismatch): the
   *  server's IDEMPOTENCY_PAYLOAD_MISMATCH compares LOT and AMOUNT only —
   *  the ceiling deliberately does not participate. A committed row's
   *  ceiling is authoritative (it may legitimately differ from the
   *  request: ceiling carry-over arms a leader's plain re-bid), and the
   *  replay's echo (bid.maxBid / maxBidActive) states what actually
   *  committed. Adding the ceiling to the mismatch check would 409 a
   *  retry the backend intentionally answers with its committed contract. */
  maxBid: number | null;
  state: LiveBidAttemptState;
  /** Server failure code when known (e.g. LOT_MISMATCH, BID_TOO_LOW). */
  failureCode: string | null;
  /** ISO timestamp the POST was issued (attempt creation). */
  requestStartedAt: string;
  /** ISO timestamp of the last successful server interaction. */
  lastCheckedAt: string | null;
  /** User dismissed the unknown-outcome banner — stop resurfacing. */
  dismissed: boolean;
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const KEY_PREFIX = 'live-bid-attempt:';
const INDEX_KEY = 'live-bid-attempts:index';
const MAX_ATTEMPTS = 40;

/**
 * A bid POST resolves in well under this on any functioning network; a
 * 'sending' record older than this after relaunch means the response was
 * lost (or never sent) and the outcome must be recovered, not assumed.
 */
const SENDING_STALE_MS = 15_000;

function attemptKey(clientBidId: string): string {
  return `${KEY_PREFIX}${clientBidId}`;
}

function readIndex(): string[] {
  const raw = appStorage.getString(INDEX_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

function writeIndex(keys: string[]): void {
  appStorage.set(INDEX_KEY, JSON.stringify(keys));
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Persist an attempt BEFORE the POST is issued. The caller generates
 * `clientBidId` first; submission, retries, reconciliation and telemetry
 * all refer to this one immutable record.
 */
export function saveLiveBidAttempt(attempt: LiveBidAttempt): void {
  appStorage.set(attemptKey(attempt.clientBidId), JSON.stringify(attempt));
  const index = readIndex().filter((k) => k !== attempt.clientBidId);
  index.unshift(attempt.clientBidId);
  // Bound the record set: evict the oldest terminal attempts first.
  // Pending ('sending'/'unknown') records are never evicted — they are
  // unresolved commitments, not cache entries.
  for (let i = index.length - 1; i >= 0 && index.length > MAX_ATTEMPTS; i--) {
    const record = getLiveBidAttempt(index[i]);
    if (!record || record.state === 'accepted' || record.state === 'rejected') {
      appStorage.remove(attemptKey(index[i]));
      index.splice(i, 1);
    }
  }
  writeIndex(index);
}

export function getLiveBidAttempt(clientBidId: string): LiveBidAttempt | null {
  const raw = appStorage.getString(attemptKey(clientBidId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LiveBidAttempt;
    // Records persisted before the ceiling field existed read back without
    // it — one normalization point so every consumer sees an honest null
    // instead of a field the type claims exists.
    return { ...parsed, maxBid: parsed.maxBid ?? null };
  } catch {
    return null;
  }
}

/** Merge mutable fields onto a persisted attempt; identity fields never change. */
export function updateLiveBidAttempt(
  clientBidId: string,
  patch: Partial<Pick<LiveBidAttempt, 'state' | 'failureCode' | 'lastCheckedAt' | 'dismissed'>>,
): LiveBidAttempt | null {
  const attempt = getLiveBidAttempt(clientBidId);
  if (!attempt) return null;
  const next: LiveBidAttempt = { ...attempt, ...patch };
  appStorage.set(attemptKey(clientBidId), JSON.stringify(next));
  return next;
}

/**
 * Recovery surface: the most recent unresolved attempt for this user in
 * this session. 'sending' records past the settle window count — the app
 * may have been killed with the request in flight and the response lost.
 */
export function getLatestPendingLiveBidAttempt(
  userId: string,
  sessionId: string,
): LiveBidAttempt | null {
  const now = Date.now();
  for (const key of readIndex()) {
    const attempt = getLiveBidAttempt(key);
    if (!attempt || attempt.dismissed) continue;
    if (attempt.userId !== userId || attempt.sessionId !== sessionId) continue;
    if (attempt.state === 'unknown') return attempt;
    if (
      attempt.state === 'sending' &&
      now - Date.parse(attempt.requestStartedAt) > SENDING_STALE_MS
    ) {
      return attempt;
    }
  }
  return null;
}

/**
 * Called on mount: a 'sending' record that outlived its settle window is
 * reclassified 'unknown' so recovery treats it honestly (the POST may or
 * may not have committed — only the server knows).
 */
export function markStaleLiveBidAttempts(now: number = Date.now()): void {
  for (const key of readIndex()) {
    const attempt = getLiveBidAttempt(key);
    if (
      attempt &&
      attempt.state === 'sending' &&
      now - Date.parse(attempt.requestStartedAt) > SENDING_STALE_MS
    ) {
      updateLiveBidAttempt(key, { state: 'unknown' });
    }
  }
}

/** Test/logout helper — removes every attempt record. */
export function clearAllLiveBidAttempts(): void {
  for (const key of readIndex()) {
    appStorage.remove(attemptKey(key));
  }
  appStorage.remove(INDEX_KEY);
}
