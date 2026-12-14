/**
 * Syndicate pool math — port of the web syndicate contract's pure layer
 * (web/src/lib/contracts/syndicate.ts). A pool becomes funded the moment
 * contributions cover the target; 'funded' is derived, never stored.
 * All money is GBP numbers rounded to 2dp at the boundary.
 */

import type { MarketCoOwnAsset, Syndicate, SyndicateMember } from '../../../services/marketApi';
import { ApiRequestError, isRecord } from '../../../lib/apiClient';

/** Render lifecycle — what a member actually sees. */
export type SyndicatePhase = 'open' | 'funded' | 'executed' | 'dissolved';

export type SyndicateContributionIssue =
  /** Pool isn't accepting funds — funded, executed or dissolved. */
  | 'pool_closed'
  /** Member cap reached and the viewer isn't already a member. */
  | 'member_cap'
  /** Below the per-member minimum. */
  | 'below_min'
  /** Would push this member past the per-member maximum (cumulative). */
  | 'above_max'
  /** More than the pool still needs to reach the target. */
  | 'over_remaining';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The buy the pool is raising toward — units × unit price. */
export function targetTotalGbp(s: Syndicate, asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>): number {
  return round2(s.unitsTarget * asset.unitPriceGbp);
}

/** Sum of member commitments. The pool aggregate the wire emits for every
 *  viewer is the truth — it survives even when the member roster is
 *  withheld from a public projection. The member-row sum is a fallback for
 *  pre-aggregate payloads only; it never stands in for a withheld roster. */
export function pooledGbp(s: Syndicate): number {
  if (Number.isFinite(s.totalContributionsGbp)) return round2(s.totalContributionsGbp);
  return round2((s.members ?? []).reduce((sum, m) => sum + m.contributionGbp, 0));
}

/** Funding gap before the buy can execute. */
export function remainingGbp(s: Syndicate, asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>): number {
  return Math.max(0, round2(targetTotalGbp(s, asset) - pooledGbp(s)));
}

/** Progress toward the pooled target — 0–100, clamped. */
export function poolProgressPct(s: Syndicate, asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>): number {
  const target = targetTotalGbp(s, asset);
  if (target <= 0) return 0;
  return Math.min(100, Math.round((pooledGbp(s) / target) * 100));
}

export function syndicatePhase(s: Syndicate, asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>): SyndicatePhase {
  if (s.status === 'executed') return 'executed';
  if (s.status === 'dissolved') return 'dissolved';
  return remainingGbp(s, asset) <= 0.005 ? 'funded' : 'open';
}

/** The deadline that bounds the pool's current phase — funding while it
 * raises, execution once funded (C1). Null on pre-migration payloads and
 * on terminal pools. */
export function activeDeadlineIso(
  s: Syndicate,
  asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>,
): string | null {
  if (s.status !== 'open') return null;
  const phase = syndicatePhase(s, asset);
  if (phase === 'funded') return s.executionDeadline ?? s.fundingDeadline ?? null;
  return s.fundingDeadline ?? null;
}

/** True when the pool's active deadline has passed — the backend sweep
 * dissolves+refunds on its next tick, so the UI can say "refunding
 * shortly" rather than pretending the deadline is still live. */
export function isDeadlinePassed(
  s: Syndicate,
  asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>,
  now: number = Date.now(),
): boolean {
  const iso = activeDeadlineIso(s, asset);
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && t <= now;
}

/** The cap gates joining — existing members can still top up. Counts from
 *  the pool aggregate (present for every viewer); the roster length is a
 *  pre-aggregate fallback only. */
export function isMemberCapReached(s: Syndicate): boolean {
  const count = Number.isFinite(s.memberCount) ? s.memberCount : (s.members?.length ?? 0);
  return count >= s.memberCap;
}

export function memberByUserId(s: Syndicate, userId: string): SyndicateMember | undefined {
  // Undefined when the roster is withheld — the aggregate carries no
  // per-member data, and one is never synthesized.
  return s.members?.find((m) => m.userId === userId);
}

/** A member's share of the pooled buy — contribution over the pool
 * target, not over the amount raised so far. */
export function sharePctOfPool(
  contributionGbp: number,
  s: Syndicate,
  asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>,
): number {
  const target = targetTotalGbp(s, asset);
  return target > 0 ? (contributionGbp / target) * 100 : 0;
}

/** Pro-rata units a contribution buys at the unit price. */
export function unitsForContribution(
  contributionGbp: number,
  asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>,
): number {
  return asset.unitPriceGbp > 0 ? contributionGbp / asset.unitPriceGbp : 0;
}

/**
 * Validate a contribution against the pool's rules. Checks run in the
 * order a member would hit them: is the pool even open, can this person
 * join, is the amount inside the band, does it overshoot the target.
 */
export function checkContribution(
  s: Syndicate,
  asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>,
  userId: string,
  amountGbp: number,
): SyndicateContributionIssue | null {
  if (syndicatePhase(s, asset) !== 'open') return 'pool_closed';
  const existing = memberByUserId(s, userId);
  if (!existing && isMemberCapReached(s)) return 'member_cap';
  if (!Number.isFinite(amountGbp) || amountGbp < s.minContributionGbp) return 'below_min';
  if ((existing?.contributionGbp ?? 0) + amountGbp > s.maxContributionGbp + 0.005) return 'above_max';
  if (amountGbp > remainingGbp(s, asset) + 0.005) return 'over_remaining';
  return null;
}

// ── Terminal-state errors (P2, 2026-12-14 audit) ────────────────────────

/**
 * The execute route answers a pool that is no longer open with 409
 * SYNDICATE_NOT_OPEN — including the ambiguous case where THIS attempt's
 * POST committed but its response was lost, and the retry meets the pool
 * it already moved ("Pool is executed — it cannot be executed"). Telling
 * the person that failed would call a succeeded money-move a failure
 * (§37.7: unknown outcome is a state, not a failure). The caller must
 * re-read the pool and render its actual state — executed ⇒ the buy did
 * run. This classifier pins the exact envelope (status + code) so the
 * recovery never fires on an unrelated 409 (not-funded, not-organizer).
 */
export function isSyndicateNotOpenError(error: unknown): boolean {
  return error instanceof ApiRequestError
    && error.status === 409
    && isRecord(error.details)
    && error.details.code === 'SYNDICATE_NOT_OPEN';
}
