/**
 * Server-side per-viewer dedupe window for engagement counters.
 *
 * A view / tag click is NOT a unique visitor — it is a demand signal that
 * feeds creator-facing analytics (sellers.ts views, poster_tags.click_count).
 * Before this module both public engagement endpoints counted every call:
 *
 *   - POST /listings/:listingId/view built a fresh
 *     `view_${listingId}_${Date.now()}_${random}` idempotency key per call,
 *     so the interactions unique index could never conflict — the same
 *     viewer re-opening the same PDP counted every time.
 *   - POST /posters/:posterId/tags/:tagId/click had no dedupe at all: any
 *     anonymous script could inflate a creator's demand signal within the
 *     global IP rate limit.
 *
 * The guarantee lives here, server-side. A client-supplied idempotency key
 * (still honoured on the interactions insert) only collapses accidental
 * retries; this windowed claim is what stops inflation.
 *
 * Dedupe semantics (the product decision):
 *   - One counted event per (viewer, subject) per 24-hour fixed window.
 *     The window is anchored at the FIRST counted event and is NOT extended
 *     by repeats inside it — a viewer who opens the PDP every hour counts
 *     once; after the window expires the next open counts again. A rolling
 *     (extended-on-every-hit) window would let a daily viewer count exactly
 *     once forever, undercounting real demand.
 *   - Viewer identity: authenticated → the user id. Anonymous → the client
 *     IP, bucketed exactly like the global rate limiter (IPv6 /64 prefix)
 *     and SHA-256-hashed before storage: an IP is personal data and these
 *     rows outlive the Redis rate-limit keyspace.
 *   - Aggregate counts stay honest: every distinct viewer still contributes,
 *     and window expiry re-admits a returning viewer. The counter simply no
 *     longer re-counts the same viewer inside a day.
 */
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { resolveClientIp } from './compliance.js';

/** Dedupe window for engagement counters. 24h = "one view per viewer per
 *  day", the granularity seller analytics and creator demand signals read. */
export const ANALYTICS_DEDUPE_WINDOW_HOURS = 24;

/**
 * Client IP bucket — the SAME derivation the global rate limiter uses
 * (index.ts keyGenerator): trust-proxy-resolved IP, IPv6 normalised to its
 * /64 prefix so interface-rotated addresses from one subscriber bucket
 * together (GHSA-grpc-p53c-r64v). One derivation, not a second one.
 */
export function clientIpBucket(
  requestIp: string,
  forwardedFor: string | string[] | undefined,
): string {
  const ip = resolveClientIp(requestIp, forwardedFor);
  if (ip.includes(':')) {
    const base = ip.split('%')[0].toLowerCase();
    const groups = base.split(':');
    if (groups.length >= 4) {
      return groups.slice(0, 4).join(':');
    }
    return base;
  }
  return ip;
}

/**
 * Stable per-viewer key for the dedupe table. Authenticated viewers key on
 * their user id (an IP rotation mid-session must not re-count them);
 * anonymous viewers key on the hashed IP bucket.
 */
export function viewerDedupeKey(
  userId: string | undefined,
  requestIp: string,
  forwardedFor: string | string[] | undefined,
): string {
  if (userId) return `user:${userId}`;
  const bucket = clientIpBucket(requestIp, forwardedFor);
  const digest = createHash('sha256').update(bucket).digest('hex').slice(0, 32);
  return `ip:${digest}`;
}

export type AnalyticsSubjectType = 'listing_view' | 'poster_tag_click';

/**
 * Claim one counting slot for (viewer, subject) inside the fixed window.
 *
 * Atomic single statement: INSERT, or on conflict UPDATE only when the
 * stored anchor has expired. Postgres returns no row (rowCount 0) when the
 * conflict exists and the WHERE guard rejects the update, so:
 *   rowCount >= 1 → this call is the counted event (fresh or window expired)
 *   rowCount === 0 → deduped: same viewer, subject still inside the window
 *
 * The window cutoff is computed here (server clock) and passed as a
 * parameter; DB-side clock is never consulted for the comparison.
 */
export async function claimAnalyticsWindow(
  db: Pick<Pool, 'query'>,
  opts: {
    viewerKey: string;
    subjectType: AnalyticsSubjectType;
    subjectId: string;
    windowHours?: number;
  },
): Promise<boolean> {
  const windowHours = opts.windowHours ?? ANALYTICS_DEDUPE_WINDOW_HOURS;
  const cutoff = new Date(Date.now() - windowHours * 60 * 60 * 1000).toISOString();
  const result = await db.query(
    `INSERT INTO analytics_viewer_dedupe (viewer_key, subject_type, subject_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (viewer_key, subject_type, subject_id) DO UPDATE
     SET first_counted_at = NOW(), last_counted_at = NOW()
     WHERE analytics_viewer_dedupe.last_counted_at < $4
     RETURNING viewer_key`,
    [opts.viewerKey, opts.subjectType, opts.subjectId, cutoff],
  );
  return (result.rowCount ?? 0) > 0;
}