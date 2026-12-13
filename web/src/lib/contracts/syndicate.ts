/**
 * Syndicate contracts — group-buy pools for shared ownership targets.
 * A named pool of members commits funds toward buying units of one
 * Co-Own asset. When the pool covers the target, the buy executes and
 * each member owns a pro-rata share — contribution over the pool target.
 *
 * Wire shapes are canonical in packages/contracts/coown — the
 * CoOwnSyndicate*Contract family, emitted by `serializeSyndicate` in
 * backend/api/src/routes/coOwnSyndicates.ts (the single serializer every
 * /co-own/syndicates* response is built by). This module re-exports
 * those types under the names the web surfaces already use and keeps
 * only the client-side derivations: pool math, the rendered 'funded'
 * phase, contribution validation and deadline helpers. 'funded' is
 * derived, never stored — a pool becomes funded the moment contributions
 * cover the target.
 *
 * Monetary values are GBP numbers at this layer (fixtures), matching the
 * co-own contract's posture: the wire format parses once at the data
 * boundary.
 */

import type { CoOwnAsset } from './coown';
import type {
  CoOwnSyndicateExecutionContract,
  CoOwnSyndicateIssue,
  CoOwnSyndicateMemberContract,
  CoOwnSyndicateReadContract,
  CoOwnSyndicateStatusContract,
} from '../../../../packages/contracts/coown.js';

// ── Pool ──────────────────────────────────────────────────────────────

/** Stored lifecycle — the canonical wire union. 'funded' is derived,
 *  never stored — a pool becomes funded the moment contributions cover
 *  the target. */
export type SyndicateStatus = CoOwnSyndicateStatusContract;

/** Render lifecycle — what a member actually sees. */
export type SyndicatePhase = 'open' | 'funded' | 'executed' | 'dissolved';

export type SyndicateMember = CoOwnSyndicateMemberContract;

/** One line in the pool's order history — contributions, executions,
 * refunds and milestones, recorded chronologically on the wire. */
export type SyndicateExecution = CoOwnSyndicateExecutionContract;

/** The pool as the web surfaces hold it — executions/termsNote narrowed
 *  from optional to required (the serializer always emits them and the
 *  service boundary api/services/syndicates.ts mapSyndicate materializes
 *  them). members is NOT narrowed: the backend's members privacy
 *  projection omits the roster for viewers who are neither the organizer
 *  nor a member, and emits pool-level aggregates instead. `undefined`
 *  means "withheld by the wire" — never an empty pool. The C1/C4
 *  lifecycle fields stay optional — absent on payloads written before
 *  migration 396 shipped the columns. */
export interface Syndicate extends CoOwnSyndicateReadContract {
  termsNote: string | null;
  /** Per-member roster — organizer and members only. */
  members?: SyndicateMember[];
  executions: SyndicateExecution[];
  /** Pool-level aggregates — emitted for every viewer. The honest source
   *  for "N members" and "£X pooled" on public surfaces. */
  memberCount: number;
  totalContributionsGbp: number;
}

/** Creation bounds — kept narrow so pools stay group buys, not solo
 * listings or unconstrained crowds. */
export const SYNDICATE_LIMITS = {
  memberCapMin: 2,
  memberCapMax: 20,
  nameMaxLength: 48,
  termsMaxLength: 240,
} as const;

// ── Pool math ─────────────────────────────────────────────────────────

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The buy the pool is raising toward — units × unit price. */
export function targetTotalGbp(s: Syndicate, asset: CoOwnAsset): number {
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
export function remainingGbp(s: Syndicate, asset: CoOwnAsset): number {
  return Math.max(0, round2(targetTotalGbp(s, asset) - pooledGbp(s)));
}

/** Progress toward the pooled target — 0–100, clamped. */
export function poolProgressPct(s: Syndicate, asset: CoOwnAsset): number {
  const target = targetTotalGbp(s, asset);
  if (target <= 0) return 0;
  return Math.min(100, Math.round((pooledGbp(s) / target) * 100));
}

export function syndicatePhase(s: Syndicate, asset: CoOwnAsset): SyndicatePhase {
  if (s.status === 'executed') return 'executed';
  if (s.status === 'dissolved') return 'dissolved';
  return remainingGbp(s, asset) <= 0.005 ? 'funded' : 'open';
}

/** The deadline that bounds the pool's current phase — funding while it
 * raises, execution once funded. Null on pre-migration payloads and on
 * terminal pools. Mirrors the mobile syndicateDomain helpers. */
export function activeDeadlineIso(s: Syndicate, asset: CoOwnAsset): string | null {
  if (s.status !== 'open') return null;
  const phase = syndicatePhase(s, asset);
  if (phase === 'funded') return s.executionDeadline ?? s.fundingDeadline ?? null;
  return s.fundingDeadline ?? null;
}

/** True when the pool's active deadline has passed — the backend sweep
 * dissolves+refunds on its next tick, so the UI can say "refunding
 * shortly" rather than pretending the deadline is still live. */
export function isDeadlinePassed(s: Syndicate, asset: CoOwnAsset, now: number = Date.now()): boolean {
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
export function sharePctOfPool(contributionGbp: number, s: Syndicate, asset: CoOwnAsset): number {
  const target = targetTotalGbp(s, asset);
  return target > 0 ? (contributionGbp / target) * 100 : 0;
}

/** Pro-rata units a contribution buys at the unit price. */
export function unitsForContribution(contributionGbp: number, asset: CoOwnAsset): number {
  return asset.unitPriceGbp > 0 ? contributionGbp / asset.unitPriceGbp : 0;
}

// ── Contribution validation ───────────────────────────────────────────

/** The pool-rules verdict union — canonical wire vocabulary
 *  (packages/contracts/coown CoOwnSyndicateIssue), echoed by the backend
 *  on money-route rejections and produced locally by checkContribution. */
export type ContributionIssue = CoOwnSyndicateIssue;

/**
 * Validate a contribution against the pool's rules. Checks run in the
 * order a member would hit them: is the pool even open, can this person
 * join, is the amount inside the band, does it overshoot the target.
 */
export function checkContribution(
  s: Syndicate,
  asset: CoOwnAsset,
  userId: string,
  amountGbp: number,
): ContributionIssue | null {
  if (syndicatePhase(s, asset) !== 'open') return 'pool_closed';
  const existing = memberByUserId(s, userId);
  if (!existing && isMemberCapReached(s)) return 'member_cap';
  if (!Number.isFinite(amountGbp) || amountGbp < s.minContributionGbp) return 'below_min';
  if ((existing?.contributionGbp ?? 0) + amountGbp > s.maxContributionGbp + 0.005) return 'above_max';
  if (amountGbp > remainingGbp(s, asset) + 0.005) return 'over_remaining';
  return null;
}
