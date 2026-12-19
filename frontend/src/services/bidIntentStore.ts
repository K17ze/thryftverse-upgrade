/**
 * Durable in-flight bid intent — the session-death recovery record.
 *
 * A bid POST whose response is lost to a dead session (token expiry → lazy
 * logout → navigator remount) leaves the outcome genuinely unknown: the
 * sheet that would reconcile it is destroyed, and its idempotency key lived
 * only in a ref. This store persists the intent BEFORE the POST is issued —
 * the liveBidAttemptStore discipline (durable MMKV record written before the
 * wire, user-scoped, bounded, resolved only by the server) applied to the
 * regular auction bid path, which previously had no durable record at all.
 *
 * Lifecycle:
 *   captured   — persisted, POST in flight. The record survives remount,
 *                relaunch and logout.
 *   (cleared)  — the POST resolved definitively (2xx committed, or a 4xx
 *                refusal): the outcome is known and the record's job is
 *                done. Only the AMBIGUOUS window keeps a record.
 *   resolved   — after sign-in, the existing lookup-by-key idempotency
 *                path proves the outcome: 'placed' (acknowledged) or
 *                'not_placed' (safe to retry — nothing committed). Both
 *                clear the record. 'unknown' (the lookup itself could not
 *                prove it) keeps the record until its TTL.
 *
 * The TTL bounds staleness: an interrupted bid is only checkable while the
 * auction context is meaningful. After it, the record expires silently —
 * the auth surface never shows a line about a bid from last month.
 *
 * Privacy note: the resume line on the auth surface names the auction the
 * device's previous session was bidding on. That is the previous session's
 * own activity on the user's own device after their own session died; the
 * record is user-scoped, bounded by the TTL, and cleared on resolution.
 */

import { appStorage } from '../storage/mmkv';
import { lookupAuctionBidByIdempotencyKey } from './marketApi';

const KEY_PREFIX = 'bid-intent:v1:';
const INDEX_KEY = 'bid-intent:v1:index';
const MAX_INTENTS = 10;

/** An interrupted bid is only checkable while the auction context is
 *  meaningful — two days covers a live auction's close without letting the
 *  auth surface narrate a month-old interruption. */
const INTENT_TTL_MS = 48 * 60 * 60 * 1000;

export interface BidIntent {
  /** Account that owned the attempt — scopes recovery to this user. */
  userId: string;
  auctionId: string;
  /** The auction's title at dispatch — the resume line names it. */
  auctionTitle: string;
  amountGbp: number;
  /** The idempotency key the POST was issued with — the only thing that
   *  can ever resolve the outcome. */
  idempotencyKey: string;
  dispatchedAt: string;
}

export type BidIntentOutcome = 'placed' | 'not_placed' | 'unknown';

function intentKey(userId: string, auctionId: string): string {
  return `${KEY_PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(auctionId)}`;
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

function decodeIntent(raw: string | undefined): BidIntent | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<BidIntent>;
    if (
      typeof parsed.userId !== 'string' ||
      typeof parsed.auctionId !== 'string' ||
      typeof parsed.auctionTitle !== 'string' ||
      typeof parsed.idempotencyKey !== 'string' ||
      typeof parsed.amountGbp !== 'number' ||
      typeof parsed.dispatchedAt !== 'string'
    ) {
      return null;
    }
    return parsed as BidIntent;
  } catch {
    return null;
  }
}

/**
 * Persist the intent BEFORE the bid POST is issued. Keyed by
 * (userId, auctionId): a new attempt on the same auction supersedes the
 * previous intent — the newest dispatch is the one whose outcome is
 * unknown.
 */
export function captureBidIntent(intent: BidIntent): void {
  try {
    appStorage.set(intentKey(intent.userId, intent.auctionId), JSON.stringify(intent));
    const index = readIndex().filter((k) => k !== intentKey(intent.userId, intent.auctionId));
    index.unshift(intentKey(intent.userId, intent.auctionId));
    // Bound the record set: evict the oldest beyond the cap. Expired
    // records are dropped on read; this bounds the index itself.
    for (let i = index.length - 1; i >= 0 && index.length > MAX_INTENTS; i--) {
      appStorage.remove(index[i]);
      index.splice(i, 1);
    }
    writeIndex(index);
  } catch {
    // Best-effort: a failed capture means no recovery line — the bid path
    // itself is unaffected (the sheet still reconciles in-session).
  }
}

/** The outcome is known (committed or definitively refused) — the record's
 *  job is done. */
export function clearBidIntent(userId: string, auctionId: string): void {
  try {
    const key = intentKey(userId, auctionId);
    appStorage.remove(key);
    writeIndex(readIndex().filter((k) => k !== key));
  } catch {
    // The record may linger; the TTL retires it.
  }
}

function isExpired(intent: BidIntent, now: number): boolean {
  const dispatched = Date.parse(intent.dispatchedAt);
  return !Number.isFinite(dispatched) || now - dispatched > INTENT_TTL_MS;
}

/**
 * The most recent unresolved intent for the auth surface's resume line,
 * or null. Expired/corrupt records are retired on read (dropped from the
 * index in one rewrite). Most-recent-first: the resume line and the
 * post-sign-in resolution both operate on the newest intent — a user with
 * several interrupted bids is told about the one that matters now.
 */
export function getLatestUnresolvedBidIntent(now: number = Date.now()): BidIntent | null {
  try {
    const index = readIndex();
    const live: string[] = [];
    let found: BidIntent | null = null;
    for (const key of index) {
      const intent = decodeIntent(appStorage.getString(key));
      if (!intent) {
        appStorage.remove(key);
        continue;
      }
      if (isExpired(intent, now)) {
        appStorage.remove(key);
        continue;
      }
      live.push(key);
      if (!found) found = intent;
    }
    if (live.length !== index.length) {
      writeIndex(live);
    }
    return found;
  } catch {
    return null;
  }
}

/**
 * Resolve the user's most recent unresolved intent through the EXISTING
 * lookup-by-key idempotency path — the server is the only source of the
 * truth, never a guess. 'placed' / 'not_placed' clear the record;
 * 'unknown' keeps it until the TTL (the lookup could not prove the
 * outcome either way, and fabricating a resolution is the one failure
 * this module exists to prevent).
 *
 * Returns the resolved outcome with the auction title (the notice's
 * subject) — or null when the user has no unresolved intent (the common
 * case).
 */
export async function resolveUnresolvedBidIntent(
  userId: string
): Promise<{ outcome: BidIntentOutcome; auctionTitle: string } | null> {
  try {
    const now = Date.now();
    const index = readIndex();
    let intent: BidIntent | null = null;
    let intentKeyRef: string | null = null;
    for (const key of index) {
      const candidate = decodeIntent(appStorage.getString(key));
      if (!candidate || candidate.userId !== userId) continue;
      if (isExpired(candidate, now)) {
        appStorage.remove(key);
        continue;
      }
      intent = candidate;
      intentKeyRef = key;
      break;
    }
    if (!intent || !intentKeyRef) {
      // No unresolved intent for this user — retire any expired records
      // encountered while scanning, in one index rewrite.
      const live = readIndex().filter((k) => {
        const decoded = decodeIntent(appStorage.getString(k));
        if (!decoded) {
          appStorage.remove(k);
          return false;
        }
        if (isExpired(decoded, now)) {
          appStorage.remove(k);
          return false;
        }
        return true;
      });
      writeIndex(live);
      return null;
    }

    const lookup = await lookupAuctionBidByIdempotencyKey(intent.idempotencyKey);
    if (lookup.status === 'acknowledged') {
      clearBidIntent(intent.userId, intent.auctionId);
      return { outcome: 'placed', auctionTitle: intent.auctionTitle };
    }
    if (lookup.status === 'safe_to_retry') {
      // Only an adapter whose source of truth makes absence conclusive may
      // report this — the repaired bid mapper maps a missing row (404
      // included) to 'processing' (the bid POST commits behind the auction
      // lock; absence is never proof), so in production this branch stays
      // unreachable. If an adapter ever reports it, its proof obligation
      // was met: nothing was placed, retire the record.
      clearBidIntent(intent.userId, intent.auctionId);
      return { outcome: 'not_placed', auctionTitle: intent.auctionTitle };
    }
    // 'processing' — the lookup could not prove the outcome. The record
    // stays; the TTL retires it. Never fabricated.
    return { outcome: 'unknown', auctionTitle: intent.auctionTitle };
  } catch {
    return null;
  }
}

/** Test helper — removes every intent record. */
export function clearAllBidIntents(): void {
  try {
    for (const key of readIndex()) {
      appStorage.remove(key);
    }
    appStorage.remove(INDEX_KEY);
  } catch {
    // no-op
  }
}