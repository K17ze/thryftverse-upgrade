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
import {
  parseCoOwnSyndicateExecutionsResponse,
  parseCoOwnSyndicatePageResponse,
  parseCoOwnSyndicateResponse,
} from '../../../../../packages/contracts/coown.js';
import type {
  CoOwnSyndicateExecutionContract,
  CoOwnSyndicateMemberContract,
  CoOwnSyndicateReadContract,
} from '../../../../../packages/contracts/coown.js';
import type {
  ContributionIssue,
  Syndicate,
  SyndicateExecution,
  SyndicateMember,
  SyndicateStatus,
} from '@/lib/contracts/syndicate';

// ── Wire shapes ───────────────────────────────────────────────────────

type SyndicateMemberApi = CoOwnSyndicateMemberContract;
type SyndicateExecutionApi = CoOwnSyndicateExecutionContract;
/** The wire projection carries pool-level aggregates alongside the shared
 *  read contract — the runtime parser passes them through unvalidated, so
 *  they're declared here as the boundary's own knowledge of the shape. */
type SyndicateApi = CoOwnSyndicateReadContract & {
  memberCount?: number;
  totalContributionsGbp?: number;
};

// ── Boundary mapping — parse once here, never in components ───────────

function mapMember(row: SyndicateMemberApi): SyndicateMember {
  return {
    id: row.id,
    userId: row.userId,
    username: row.username,
    displayName: row.displayName ?? null,
    avatar: row.avatar ?? null,
    role: row.role,
    contributionGbp: row.contributionGbp,
    joinedAt: row.joinedAt,
  };
}

function mapExecution(row: SyndicateExecutionApi): SyndicateExecution {
  return {
    id: String(row.id),
    kind: row.kind,
    actorUsername: row.actorUsername ?? null,
    amountGbp: row.amountGbp ?? null,
    units: row.units ?? null,
    note: row.note ?? null,
    at: String(row.at),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function mapSyndicate(row: SyndicateApi): Syndicate {
  // undefined roster = withheld by the members privacy projection — kept
  // undefined, never defaulted to [] (which would claim an empty pool).
  const members = row.members ? row.members.map(mapMember) : undefined;
  return {
    id: row.id,
    name: row.name,
    assetId: row.assetId,
    organizerId: row.organizerId,
    organizerUsername: row.organizerUsername,
    memberCap: row.memberCap,
    unitsTarget: row.unitsTarget,
    minContributionGbp: row.minContributionGbp,
    maxContributionGbp: row.maxContributionGbp,
    termsNote: row.termsNote ?? null,
    status: row.status,
    members,
    executions: (row.executions ?? []).map(mapExecution),
    createdAt: String(row.createdAt),
    // Pool aggregates — the serializer emits them for every viewer. The
    // member-row fallbacks cover pre-aggregate backends, where members[]
    // was always full and carries the same truth (memberCount IS
    // members.length; pooled IS their sum). Never fabricates a figure.
    memberCount: Number.isFinite(row.memberCount)
      ? (row.memberCount as number)
      : (members ? members.length : 0),
    totalContributionsGbp: Number.isFinite(row.totalContributionsGbp)
      ? (row.totalContributionsGbp as number)
      : (members ? round2(members.reduce((sum, m) => sum + m.contributionGbp, 0)) : 0),
    fundingDeadline: row.fundingDeadline ?? null,
    fundedAt: row.fundedAt ?? null,
    executionDeadline: row.executionDeadline ?? null,
    fundedPriceGbp: row.fundedPriceGbp ?? null,
  };
}

// ── Members privacy projection (backend/api/src/routes/coOwnSyndicates.ts) ──
// Public reads omit members[] for viewers who are neither organizer nor
// member and emit pool-level aggregates instead. The contract parser
// defaults an omitted roster to [] — which would claim the pool has no
// members — so capture the withholding from the raw payload before the
// parser runs (it mutates items in place), then restore the omission on
// the parsed payload so mapSyndicate sees `members === undefined` exactly
// when the wire withheld it.

interface SyndicatePayloadShape {
  items?: SyndicateApi[];
  syndicate?: SyndicateApi;
}

function collectRawSyndicateRows(payload: unknown): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  if (typeof payload !== 'object' || payload === null) return rows;
  const record = payload as Record<string, unknown>;
  if (Array.isArray(record.items)) {
    rows.push(...record.items.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null));
  }
  if (typeof record.syndicate === 'object' && record.syndicate !== null) rows.push(record.syndicate as Record<string, unknown>);
  return rows;
}

function idsWithholdingMemberRoster(payload: unknown): Set<string> {
  const ids = new Set<string>();
  for (const row of collectRawSyndicateRows(payload)) {
    if (typeof row.id === 'string' && row.members === undefined) ids.add(row.id);
  }
  return ids;
}

function restoreWithheldMemberRosters(parsed: SyndicatePayloadShape, withheld: Set<string>): void {
  const rows = [...(parsed.items ?? []), ...(parsed.syndicate ? [parsed.syndicate] : [])];
  for (const row of rows) {
    if (withheld.has(row.id)) delete (row as { members?: SyndicateMemberApi[] }).members;
  }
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
  const raw = await fetchJson<unknown>(`/co-own/syndicates${toQuery(params)}`, undefined, { signal });
  const withheld = idsWithholdingMemberRoster(raw);
  const payload = parseCoOwnSyndicatePageResponse<SyndicateApi>(raw);
  restoreWithheldMemberRosters(payload, withheld);
  return {
    items: (payload.items ?? []).map(mapSyndicate),
    nextCursor: payload.nextCursor,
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
    const raw = await fetchJson<unknown>(
      `/co-own/syndicates/${encodeURIComponent(syndicateId)}`,
      undefined,
      { signal },
    );
    const withheld = idsWithholdingMemberRoster(raw);
    const payload = parseCoOwnSyndicateResponse<SyndicateApi>(raw);
    restoreWithheldMemberRosters(payload, withheld);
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
  const payload = parseCoOwnSyndicateExecutionsResponse(await fetchJson<unknown>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/executions${toQuery({ limit: options.limit })}`,
    undefined,
    { signal },
  ));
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
  const payload = parseCoOwnSyndicateResponse<SyndicateApi>(await fetchJson<unknown>(
    '/co-own/syndicates',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    { maxRetries: 0 },
  ));
  return mapSyndicate(payload.syndicate);
}

/** POST /co-own/syndicates/:id/contributions — a real 1ZE debit into the
 *  pool escrow; join folds in (a valid contribution from a non-member
 *  makes them a member). `funded` says this commitment closed the target. */
export async function contributeToSyndicate(
  syndicateId: string,
  input: { amountGbp: number; idempotencyKey: string },
): Promise<{ syndicate: Syndicate; funded: boolean }> {
  const rawPayload = await fetchJson<unknown>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/contributions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    { maxRetries: 0 },
  );
  const payload = parseCoOwnSyndicateResponse<SyndicateApi>(rawPayload);
  const funded = (rawPayload as { funded?: unknown }).funded;
  if (typeof funded !== 'boolean') throw new TypeError('Invalid Co-Own syndicate contribution response funded');
  return { syndicate: mapSyndicate(payload.syndicate), funded };
}

/** POST /co-own/syndicates/:id/withdrawals — releases escrowed units back
 *  to the member's wallet while the pool is still raising. A withdrawal
 *  of the full commitment removes the member row. */
export async function withdrawFromSyndicate(
  syndicateId: string,
  input: { amountGbp: number; idempotencyKey: string },
): Promise<Syndicate> {
  const payload = parseCoOwnSyndicateResponse<SyndicateApi>(await fetchJson<unknown>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/withdrawals`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    { maxRetries: 0 },
  ));
  return mapSyndicate(payload.syndicate);
}

/** POST /co-own/syndicates/:id/execute — organizer only; settles the
 *  queued pooled buy against the asset's primary allocation and records
 *  proportional member holdings. Requires a funded, still-open pool. */
export async function executeSyndicate(syndicateId: string): Promise<Syndicate> {
  const payload = parseCoOwnSyndicateResponse<SyndicateApi>(await fetchJson<unknown>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/execute`,
    { method: 'POST' },
    { maxRetries: 0 },
  ));
  return mapSyndicate(payload.syndicate);
}

/** POST /co-own/syndicates/:id/dissolve — organizer recourse (C1):
 *  closes an open pool (funded included) and refunds every member's
 *  commitment to their wallet in the segments it was debited from. */
export async function dissolveSyndicate(syndicateId: string): Promise<Syndicate> {
  const payload = parseCoOwnSyndicateResponse<SyndicateApi>(await fetchJson<unknown>(
    `/co-own/syndicates/${encodeURIComponent(syndicateId)}/dissolve`,
    { method: 'POST' },
    { maxRetries: 0 },
  ));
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
