/**
 * Web syndicate (group-buy pool) service — mirrors
 * frontend/src/services/marketApi.ts listSyndicates/fetchSyndicateById/
 * createSyndicate/contributeToSyndicate/withdrawFromSyndicate/
 * listSyndicateExecutions plus the organizer-only execute route added in
 * the parity backend (backend/api/src/routes/coOwnSyndicates.ts).
 *
 * Wire contract (camelCase GBP decimals — identical to the mobile shapes
 * the route was built against):
 *   GET    /co-own/syndicates?limit&cursor&status&assetId → { ok, items, nextCursor }
 *   POST   /co-own/syndicates                             → 201 { ok, syndicate }
 *   GET    /co-own/syndicates/:id                         → { ok, syndicate } (404 → null)
 *   POST   /co-own/syndicates/:id/contributions { amountGbp, idempotencyKey }
 *                                                         → 201 { ok, syndicate, funded }
 *   POST   /co-own/syndicates/:id/withdrawals  { amountGbp, idempotencyKey }
 *                                                         → 201 { ok, syndicate }
 *   POST   /co-own/syndicates/:id/execute                 → 200 { ok, syndicate }
 *   GET    /co-own/syndicates/:id/executions?limit        → { ok, serverTimestamp, items }
 *
 * The serialized syndicate carries members + executions inline, so the
 * hooks keep one entity shape (contracts/syndicate.ts) for list, detail
 * and mutation responses. Error envelopes may carry `issue` — the same
 * union the local checkContribution produces — which surfaces as a
 * typed contribution verdict instead of a generic failure toast.
 */

import { ApiRequestError, fetchJson, isRecord } from '../http';
import type {
  ContributionIssue,
  Syndicate,
  SyndicateExecution,
  SyndicateMember,
  SyndicateStatus,
} from '@/lib/contracts/syndicate';

// ── Wire shapes ───────────────────────────────────────────────────────

interface SyndicateMemberApi {
  id: string;
  userId: string;
  username: string;
  displayName?: string | null;
  avatar?: string | null;
  role: 'organizer' | 'member';
  contributionGbp: number | string;
  joinedAt: string;
}

interface SyndicateExecutionApi {
  id: string;
  kind: 'contribution' | 'purchase' | 'refund' | 'note';
  actorUsername?: string | null;
  amountGbp?: number | string | null;
  units?: number | null;
  note?: string | null;
  at: string;
}

interface SyndicateApi {
  id: string;
  name: string;
  assetId: string;
  organizerId: string;
  organizerUsername: string;
  memberCap: number;
  unitsTarget: number;
  minContributionGbp: number | string;
  maxContributionGbp: number | string;
  termsNote?: string | null;
  status: string;
  members?: SyndicateMemberApi[];
  executions?: SyndicateExecutionApi[];
  createdAt: string;
}

// ── Boundary mapping — parse once here, never in components ───────────

const STATUS_VALUES: readonly SyndicateStatus[] = ['open', 'executed', 'dissolved'];

function mapMember(row: SyndicateMemberApi): SyndicateMember {
  return {
    id: String(row.id),
    userId: String(row.userId),
    username: String(row.username),
    displayName: row.displayName ?? null,
    avatar: row.avatar ?? null,
    role: row.role === 'organizer' ? 'organizer' : 'member',
    contributionGbp: Number(row.contributionGbp) || 0,
    joinedAt: String(row.joinedAt),
  };
}

function mapExecution(row: SyndicateExecutionApi): SyndicateExecution {
  return {
    id: String(row.id),
    kind:
      row.kind === 'contribution' || row.kind === 'purchase' || row.kind === 'refund'
        ? row.kind
        : 'note',
    actorUsername: row.actorUsername ?? null,
    amountGbp: row.amountGbp == null ? null : Number(row.amountGbp) || 0,
    units: row.units ?? null,
    note: row.note ?? null,
    at: String(row.at),
  };
}

function mapSyndicate(row: SyndicateApi): Syndicate {
  return {
    id: String(row.id),
    name: String(row.name),
    assetId: String(row.assetId),
    organizerId: String(row.organizerId),
    organizerUsername: String(row.organizerUsername),
    memberCap: Number(row.memberCap) || 0,
    unitsTarget: Number(row.unitsTarget) || 0,
    minContributionGbp: Number(row.minContributionGbp) || 0,
    maxContributionGbp: Number(row.maxContributionGbp) || 0,
    termsNote: row.termsNote ?? null,
    // An unknown status must never render as open — treat it as closed.
    status: STATUS_VALUES.includes(row.status as SyndicateStatus)
      ? (row.status as SyndicateStatus)
      : 'dissolved',
    members: (row.members ?? []).map(mapMember),
    executions: (row.executions ?? []).map(mapExecution),
    createdAt: String(row.createdAt),
  };
}

function toQuery(params: Record<string, string | number | undefined | null>) {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : '';
}

// ── Reads ─────────────────────────────────────────────────────────────

export interface SyndicatesPage {
  items: Syndicate[];
  nextCursor: string | null;
}

/** GET /co-own/syndicates — one page of pools (open, funded-pending,
 *  executed, dissolved; `status` filters the stored lifecycle). */
export async function fetchSyndicates(
  params: {
    limit?: number;
    cursor?: string;
    status?: SyndicateStatus;
    assetId?: string;
  } = {},
  signal?: AbortSignal,
): Promise<SyndicatesPage> {
  const payload = await fetchJson<{
    ok?: boolean;
    items?: SyndicateApi[];
    nextCursor?: string | null;
  }>(`/co-own/syndicates${toQuery(params)}`, undefined, { signal });
  return {
    items: (payload.items ?? []).map(mapSyndicate),
    nextCursor: payload.nextCursor ?? null,
  };
}

/** GET /co-own/syndicates/:id — a 404 is the honest "this pool is gone"
 *  answer, so it maps to null rather than an error (same posture as
 *  fetchCoOwnAssetByListing). */
export async function fetchSyndicate(
  syndicateId: string,
  signal?: AbortSignal,
): Promise<Syndicate | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; syndicate?: SyndicateApi }>(
      `/co-own/syndicates/${encodeURIComponent(syndicateId)}`,
      undefined,
      { signal },
    );
    return payload.ok && payload.syndicate ? mapSyndicate(payload.syndicate) : null;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

/** GET /co-own/syndicates/:id/executions — the pool's order history,
 *  newest first off the wire (consumers re-sort themselves anyway). */
export async function fetchSyndicateExecutions(
  syndicateId: string,
  options: { limit?: number } = {},
  signal?: AbortSignal,
): Promise<{ serverTimestamp: string | null; items: SyndicateExecution[] }> {
  const payload = await fetchJson<{
    ok?: boolean;
    serverTimestamp?: string | null;
    items?: SyndicateExecutionApi[];
  }>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/executions${toQuery({ limit: options.limit })}`,
    undefined,
    { signal },
  );
  return {
    serverTimestamp: payload.serverTimestamp ?? null,
    items: (payload.items ?? []).map(mapExecution),
  };
}

// ── Writes ────────────────────────────────────────────────────────────
// POSTs are non-idempotent at the transport level: maxRetries 0 so a
// response lost after commit can never silently double-write. The money
// routes dedupe on idempotencyKey server-side, so the caller's retry
// replays the stored response instead of re-debiting.

/** Stable per-attempt key — the server dedupes contributions and
 *  withdrawals on (syndicate, user, key). */
export function newSyndicateAttemptKey(): string {
  return `web-syn-${crypto.randomUUID()}`;
}

export interface NewSyndicateApiInput {
  name: string;
  assetId: string;
  memberCap: number;
  unitsTarget: number;
  minContributionGbp: number;
  maxContributionGbp: number;
  termsNote: string | null;
}

/** POST /co-own/syndicates — opens a pool; the caller becomes its
 *  organizer member (committed total starts at 0 until they contribute). */
export async function createSyndicate(input: NewSyndicateApiInput): Promise<Syndicate> {
  const payload = await fetchJson<{ ok: true; syndicate: SyndicateApi }>(
    '/co-own/syndicates',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    { maxRetries: 0 },
  );
  return mapSyndicate(payload.syndicate);
}

/** POST /co-own/syndicates/:id/contributions — a real 1ZE debit into the
 *  pool escrow; join folds in (a valid contribution from a non-member
 *  makes them a member). `funded` says this commitment closed the target. */
export async function contributeToSyndicate(
  syndicateId: string,
  input: { amountGbp: number; idempotencyKey: string },
): Promise<{ syndicate: Syndicate; funded: boolean }> {
  const payload = await fetchJson<{ ok: true; syndicate: SyndicateApi; funded?: boolean }>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/contributions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    { maxRetries: 0 },
  );
  return { syndicate: mapSyndicate(payload.syndicate), funded: payload.funded === true };
}

/** POST /co-own/syndicates/:id/withdrawals — releases escrowed units back
 *  to the member's wallet while the pool is still raising. A withdrawal
 *  of the full commitment removes the member row. */
export async function withdrawFromSyndicate(
  syndicateId: string,
  input: { amountGbp: number; idempotencyKey: string },
): Promise<Syndicate> {
  const payload = await fetchJson<{ ok: true; syndicate: SyndicateApi }>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/withdrawals`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    { maxRetries: 0 },
  );
  return mapSyndicate(payload.syndicate);
}

/** POST /co-own/syndicates/:id/execute — organizer only; settles the
 *  queued pooled buy against the asset's primary allocation and records
 *  proportional member holdings. Requires a funded, still-open pool. */
export async function executeSyndicate(syndicateId: string): Promise<Syndicate> {
  const payload = await fetchJson<{ ok: true; syndicate: SyndicateApi }>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/execute`,
    { method: 'POST' },
    { maxRetries: 0 },
  );
  return mapSyndicate(payload.syndicate);
}

// ── Error envelopes ───────────────────────────────────────────────────

/** The backend echoes the pool-rules verdict as `issue` on contribution
 *  rejections (and 'pool_closed' on withdrawals) — the same union the
 *  local checkContribution produces. Returns null for envelopes that
 *  carry no typed issue (404s, generic failures). */
export function syndicateIssueFromError(error: unknown): ContributionIssue | null {
  if (error instanceof ApiRequestError && isRecord(error.details)) {
    const issue = error.details.issue;
    if (
      issue === 'pool_closed' ||
      issue === 'member_cap' ||
      issue === 'below_min' ||
      issue === 'above_max' ||
      issue === 'over_remaining'
    ) {
      return issue;
    }
  }
  return null;
}

/** The wallet leg rejects short pockets with this code — it is the live
 *  counterpart of the local wallet gate's 'insufficient_funds' verdict. */
export function isInsufficientFundsError(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    isRecord(error.details) &&
    error.details.code === 'INSUFFICIENT_1ZE_BALANCE'
  );
}
