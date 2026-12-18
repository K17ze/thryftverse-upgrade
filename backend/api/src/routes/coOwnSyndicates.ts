import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { AuthenticatedUser } from '../lib/auth.js';
import {
  creditCoOwnOnezeUnits,
  debitCoOwnOnezeUnits,
} from '../lib/coOwnSettlement.js';
import { getCoOwnHoldingForUpdate } from '../lib/coOwnTransfer.js';
import type { LedgerOwnerType, LedgerAccountCode } from '../lib/workerHelpers.js';
import {
  computeCoOwnSettlementUnits,
  resolveCoOwnSettlementRateContext,
} from '../lib/pricingEngine.js';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import {
  evaluateCoOwnTradingPolicy,
  type CoOwnTradingDenial,
  type CoOwnTradingPolicyDeps,
} from '../lib/coOwnEligibility.js';
import {
  claimWalletIdempotencyKey,
  completeWalletIdempotencyClaim,
  hashWalletIdempotencyPayload,
  walletIdempotencyKeysAvailable,
} from '../lib/walletMoneyPath.js';

// ── Co-Own syndicates (pooled group buys) ─────────────────────────────
// Wire contract (identical on both clients):
//   frontend/src/services/marketApi.ts — Syndicate / SyndicateMember /
//   SyndicateExecution, NewSyndicateInput; calls:
//     GET    /co-own/syndicates                      → { ok, items }
//     POST   /co-own/syndicates                      → { ok, syndicate }
//     GET    /co-own/syndicates/:id                  → { ok, syndicate }
//     POST   /co-own/syndicates/:id/contributions    → { ok, syndicate, funded }
//     POST   /co-own/syndicates/:id/withdrawals      → { ok, syndicate }
//     POST   /co-own/syndicates/:id/execute          → { ok, syndicate } (organizer)
//     POST   /co-own/syndicates/:id/dissolve         → { ok, syndicate } (organizer)
//     GET    /co-own/syndicates/:id/executions       → { ok, items }
//   web/src/lib/contracts/syndicate.ts — same shapes (its session store is
//   the reference for the join/top-up/withdraw semantics enforced here).
//
// Members privacy projection: GET /co-own/syndicates and GET
// /co-own/syndicates/:id are public discovery routes (index.ts allowlists
// them). The serialized members[] list carries per-member userId and
// contributionGbp — member-only data — so the public projection replaces it
// with pool-level aggregates (memberCount, totalContributionsGbp). The full
// list is returned only when the viewer is the pool's organizer or a member
// of that pool (the owner UI needs it); every mutation response is
// serialized for its authenticated actor, who is always the organizer or a
// member by the time it serializes.
//
// Money posture: a contribution is a real wallet movement, not a promise.
// The committed GBP converts to 1ZE units at the same versioned GBP→1ZE
// settlement quote co-own reservations and DvP trades use
// (resolveCoOwnSettlementRateContext + computeCoOwnSettlementUnits), and
// the member's wallet is debited through debitCoOwnOnezeUnits — the
// segment-aware, reservation-aware primitive every co-own spend routes
// through. The escrow holding is represented exactly how the codebase
// already represents reserved funds: on the domain rows. A 'settled'
// contribution row's settled_1ze_units IS the escrowed amount (the same
// shape WITHDRAWAL_RESERVED uses — debit now, obligation tracked on the
// row); a pool's held balance is Σ settled contributions − Σ settled
// withdrawals. A withdrawal credits the member back through
// creditCoOwnOnezeUnits in the same wallet segments the escrow was
// debited from, so locked-'purchased' provenance can never launder into
// always-redeemable 'earned' units. Rows start 'settled' — a debit that
// fails throws inside the transaction and no commitment is recorded.
// Member totals stay DERIVED from the rows, so a settlement that never
// committed can never strand a phantom balance.
//
// Idempotency: the money row is its own claim record — the
// (syndicate_id, user_id, idempotency_key) unique index serializes
// same-key requests inside the mutation transaction and response_body is
// the stored replay (the claim-before-mutate discipline
// wallet_idempotency_keys encodes, scoped per pool instead of per user
// and folded into the row the money leg stamps anyway).
//
// Lock discipline: every mutation locks the coown_syndicates row FOR UPDATE
// first — that serializes joins, top-ups and withdrawals for a pool, which
// is what makes the member-cap, over-target and escrow checks correct under
// concurrency. The wallet leg extends the canonical order syndicate →
// wallet → reservations → segments (the coOwn reserve path locks asset →
// wallet → reservations; the syndicate row precedes all of them and no
// other path locks a wallet before a syndicate row).

interface ApiError extends Error {
  code: string;
  details?: Record<string, unknown>;
  statusCode?: number;
}

type DbQueryable = Pick<PoolClient, 'query'>;

// Client-enforced creation bounds (SYNDICATE_LIMITS in both clients) — the
// server must enforce the same band, not trust it.
const SYNDICATE_MEMBER_CAP_MIN = 2;
const SYNDICATE_MEMBER_CAP_MAX = 20;
const SYNDICATE_NAME_MAX_LENGTH = 48;
const SYNDICATE_TERMS_MAX_LENGTH = 240;

// The pool contract's GBP comparisons use a half-penny epsilon (round2 on
// the clients) — a contribution may overshoot the remaining target by the
// same rounding slack the client allows.
const GBP_EPSILON = 0.005;

// C1 lifecycle windows: an unfunded pool auto-dissolves (full escrow
// refund) once its funding deadline passes; a funded pool gives the
// organizer a bounded window to run the pooled buy before the same
// dissolve+refund path releases every commitment. Members' money is never
// hostage to organizer inaction.
const SYNDICATE_FUNDING_WINDOW_DAYS = 14;
const SYNDICATE_EXECUTION_WINDOW_DAYS = 7;

// Same trade fee the direct order path charges (coOwn.ts keeps its own
// file-local copy — mirrored here so pooled buys price identically).
const CO_OWN_TRADE_FEE_RATE = 0.01;

// Statuses that count toward a member's committed total — a pending row is
// an accepted commitment awaiting its money leg, a settled row a completed
// one. 'failed' (and 'refunded' on contributions) are excluded so
// settlement outcomes move the derived commitment — the rows are the
// single source of truth.
const ACTIVE_MONEY_STATUSES = ['pending', 'settled'] as const;

// ── Row types ──────────────────────────────────────────────────────────

interface SyndicateRow {
  id: string;
  name: string;
  creator_user_id: string;
  asset_id: string;
  member_cap: number;
  units_target: number;
  min_contribution_gbp: string | number;
  max_contribution_gbp: string | number;
  terms_note: string | null;
  status: string;
  created_at: string;
  organizer_username: string;
  unit_price_gbp: string | number | null;
  // C1 lifecycle columns (migration 396). funded_at is stamped the moment
  // the pool crosses target — 'funded' stays derived, these record WHEN
  // and AT WHAT PRICE it happened.
  funding_deadline: string | null;
  funded_at: string | null;
  execution_deadline: string | null;
  funded_price_gbp: string | number | null;
  // C4 asset-gating fields joined from coOwn_assets.
  asset_is_open: boolean | null;
  asset_listing_tier: string | null;
  asset_available_units: number | null;
}

interface SyndicateMemberRow {
  id: string;
  user_id: string;
  role: 'organizer' | 'member';
  joined_at: string;
  username: string;
  display_name: string | null;
  avatar: string | null;
  contribution_gbp: string | number;
}

interface SyndicateExecutionRow {
  id: string;
  kind: 'contribution' | 'purchase' | 'refund' | 'note';
  actor_username: string | null;
  amount_gbp: string | number | null;
  units: number | null;
  note: string | null;
  created_at: string;
}

// ── Dependency injection (same shape as registerCoOwnRoutes) ───────────

type CoOwnSyndicateRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (
    request: { authUser?: AuthenticatedUser },
    requestedUserId?: string
  ) => string;
  ensureUserExists: (userId: string) => Promise<void>;
  createApiError: (code: string, message: string, details?: Record<string, unknown>) => ApiError;
  getApiError: (error: unknown) => ApiError | null;
  createRuntimeId: (prefix: string) => string;
  toJsonString: (value: unknown) => string;
  roundTo: (value: number, decimals: number) => number;
  // Platform double-entry legs for the trade fee — the same deps the
  // order path passes to applyCoOwnTransfer. Optional so the module still
  // registers in test harnesses that don't wire revenue accounting.
  ledgerTablesAvailable?: (client: DbQueryable) => Promise<boolean>;
  ensureLedgerAccount?: (
    client: DbQueryable,
    ownerType: LedgerOwnerType,
    ownerId: string,
    accountCode: LedgerAccountCode,
    currency?: string
  ) => Promise<number>;
  appendLedgerEntry?: (
    client: DbQueryable,
    input: {
      accountId: number;
      counterpartyAccountId: number;
      direction: 'debit' | 'credit';
      amountGbp?: number;
      amount?: number;
      currency?: string;
      sourceType: string;
      sourceId: string;
      lineType: string;
      metadata?: Record<string, unknown>;
    }
  ) => Promise<void>;
  /**
   * SEP21-FIN-F parity: the shared pre-settlement trading policy the direct
   * order path and the DRIP worker evaluate (halt → exit → market
   * eligibility → wallet capability). Production omits it — the policy
   * defaults to the real compliance evaluators and the Redis-backed halt
   * flag. Tests inject in-memory doubles so no Redis/compliance tables are
   * needed. See evaluateCoOwnTradingPolicy for the precedence contract.
   */
  tradingPolicy?: CoOwnTradingPolicyDeps;
  /** Compliance audit sink for policy denials and ungated outflows — the
   *  same optional-dep posture as the ledger deps above, so test harnesses
   *  that don't wire the audit table still register. */
  appendComplianceAuditSafe?: (
    request: {
      id: string;
      ip: string;
      headers: Record<string, string | string[] | undefined>;
      authUser?: AuthenticatedUser;
      log: { error: (payload: unknown, message: string) => void };
    },
    input: {
      eventType: string;
      actorUserId?: string | null;
      subjectUserId?: string | null;
      payload?: Record<string, unknown>;
    }
  ) => Promise<void>;
};

export const registerCoOwnSyndicateRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
  ensureUserExists,
  createApiError,
  getApiError,
  createRuntimeId,
  toJsonString,
  roundTo,
  ledgerTablesAvailable,
  ensureLedgerAccount,
  appendLedgerEntry,
  tradingPolicy,
  appendComplianceAuditSafe,
}: CoOwnSyndicateRouteDependencies): void => {

const round2 = (n: number) => roundTo(n, 2);
const toIso = (value: string | Date): string => new Date(value).toISOString();

// ── Serializers (wire field names are camelCase GBP decimals) ─────────

function serializeMemberRow(row: SyndicateMemberRow) {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name ?? null,
    avatar: row.avatar ?? null,
    role: row.role,
    contributionGbp: round2(Number(row.contribution_gbp)),
    joinedAt: toIso(row.joined_at),
  };
}

function serializeExecutionRow(row: SyndicateExecutionRow) {
  return {
    id: row.id,
    kind: row.kind,
    actorUsername: row.actor_username ?? null,
    amountGbp: row.amount_gbp == null ? null : round2(Number(row.amount_gbp)),
    units: row.units ?? null,
    note: row.note ?? null,
    at: toIso(row.created_at),
  };
}

// Members privacy projection (see the file header): the members[] list
// carries per-member userId and contributionGbp — member-only data. The
// public reads (discovery list, pool detail) pass the viewer's userId when
// one is present; the full list is emitted only for the organizer or a
// member of that pool. Everyone else gets pool-level aggregates. When the
// list is withheld, `members` is OMITTED, not emptied — an empty array
// would falsely report a pool with no members; memberCount carries the
// truth either way, so both viewer classes read one consistent shape.
function serializeSyndicate(
  row: SyndicateRow,
  members: SyndicateMemberRow[],
  executions: SyndicateExecutionRow[],
  viewerUserId?: string | null
) {
  const isOrganizer = viewerUserId != null && viewerUserId === row.creator_user_id;
  const isMember =
    viewerUserId != null && members.some((m) => m.user_id === viewerUserId);
  const includeMemberDetail = isOrganizer || isMember;

  return {
    id: row.id,
    name: row.name,
    assetId: row.asset_id,
    organizerId: row.creator_user_id,
    organizerUsername: row.organizer_username,
    memberCap: row.member_cap,
    unitsTarget: row.units_target,
    minContributionGbp: round2(Number(row.min_contribution_gbp)),
    maxContributionGbp: round2(Number(row.max_contribution_gbp)),
    termsNote: row.terms_note ?? null,
    status: row.status,
    // Pool-level aggregates — present for every viewer.
    memberCount: members.length,
    totalContributionsGbp: pooledGbp(members),
    // Member detail — organizer and members only.
    members: includeMemberDetail ? members.map(serializeMemberRow) : undefined,
    executions: executions.map(serializeExecutionRow),
    createdAt: toIso(row.created_at),
    // C1: lifecycle deadlines — null on pools created before migration 396
    // only if the backfill missed them (it can't: the migration stamps
    // funding_deadline on every open row). Clients render "auto-refund
    // after <date>" copy from these.
    fundingDeadline: row.funding_deadline ? toIso(row.funding_deadline) : null,
    fundedAt: row.funded_at ? toIso(row.funded_at) : null,
    executionDeadline: row.execution_deadline ? toIso(row.execution_deadline) : null,
    // C4: the unit price the funding target was measured against — lets
    // clients disclose drift between "X units at £Y when funded" and the
    // price the pooled buy actually fills at.
    fundedPriceGbp: row.funded_price_gbp == null ? null : round2(Number(row.funded_price_gbp)),
  };
}

// ── Loaders ────────────────────────────────────────────────────────────

async function loadSyndicateRow(
  queryable: DbQueryable,
  syndicateId: string,
  options?: { forUpdate?: boolean }
): Promise<SyndicateRow | null> {
  const result = await queryable.query<SyndicateRow>(
    `
      SELECT
        s.id,
        s.name,
        s.creator_user_id,
        s.asset_id,
        s.member_cap,
        s.units_target,
        s.min_contribution_gbp::text,
        s.max_contribution_gbp::text,
        s.terms_note,
        s.status,
        s.created_at,
        s.funding_deadline,
        s.funded_at,
        s.execution_deadline,
        s.funded_price_gbp::text,
        u.username AS organizer_username,
        a.unit_price_gbp::text AS unit_price_gbp,
        a.is_open AS asset_is_open,
        a.listing_tier AS asset_listing_tier,
        a.available_units AS asset_available_units
      FROM coown_syndicates s
      JOIN users u ON u.id = s.creator_user_id
      LEFT JOIN coOwn_assets a ON a.id = s.asset_id
      WHERE s.id = $1
      ${options?.forUpdate ? 'FOR UPDATE OF s' : ''}
    `,
    [syndicateId]
  );
  return result.rows[0] ?? null;
}

// Members with their committed totals derived from the money rows —
// contributions minus withdrawals, 'pending' and 'settled' rows both count.
async function loadMembers(
  queryable: DbQueryable,
  syndicateIds: string[]
): Promise<Map<string, SyndicateMemberRow[]>> {
  const bySyndicate = new Map<string, SyndicateMemberRow[]>();
  if (syndicateIds.length === 0) return bySyndicate;

  const result = await queryable.query<SyndicateMemberRow>(
    `
      SELECT
        m.syndicate_id,
        m.id,
        m.user_id,
        m.role,
        m.joined_at,
        u.username,
        u.display_name,
        u.avatar,
        (
          COALESCE((
            SELECT SUM(c.amount_gbp)
            FROM coown_syndicate_contributions c
            WHERE c.syndicate_id = m.syndicate_id
              AND c.user_id = m.user_id
              AND c.status = ANY($2::text[])
          ), 0)
          - COALESCE((
            SELECT SUM(w.amount_gbp)
            FROM coown_syndicate_withdrawals w
            WHERE w.syndicate_id = m.syndicate_id
              AND w.user_id = m.user_id
              AND w.status = ANY($2::text[])
          ), 0)
        )::text AS contribution_gbp
      FROM coown_syndicate_members m
      JOIN users u ON u.id = m.user_id
      WHERE m.syndicate_id = ANY($1::text[])
      ORDER BY
        m.syndicate_id,
        CASE WHEN m.role = 'organizer' THEN 0 ELSE 1 END,
        m.joined_at ASC,
        m.id ASC
    `,
    [syndicateIds, [...ACTIVE_MONEY_STATUSES]]
  );

  for (const row of result.rows as Array<SyndicateMemberRow & { syndicate_id: string }>) {
    const list = bySyndicate.get(row.syndicate_id) ?? [];
    list.push(row);
    bySyndicate.set(row.syndicate_id, list);
  }
  return bySyndicate;
}

// History lines in recorded (chronological) order — the fixture arrays the
// clients were built against are oldest-first; both render layers re-sort
// newest-first themselves.
async function loadExecutions(
  queryable: DbQueryable,
  syndicateIds: string[]
): Promise<Map<string, SyndicateExecutionRow[]>> {
  const bySyndicate = new Map<string, SyndicateExecutionRow[]>();
  if (syndicateIds.length === 0) return bySyndicate;

  const result = await queryable.query<SyndicateExecutionRow & { syndicate_id: string }>(
    `
      SELECT
        e.syndicate_id,
        e.id,
        e.kind,
        u.username AS actor_username,
        e.amount_gbp::text,
        e.units,
        e.note,
        e.created_at
      FROM coown_syndicate_executions e
      LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE e.syndicate_id = ANY($1::text[])
      ORDER BY e.syndicate_id, e.created_at ASC, e.id ASC
    `,
    [syndicateIds]
  );

  for (const row of result.rows) {
    const list = bySyndicate.get(row.syndicate_id) ?? [];
    list.push(row);
    bySyndicate.set(row.syndicate_id, list);
  }
  return bySyndicate;
}

async function serializeSyndicateById(
  queryable: DbQueryable,
  syndicateId: string,
  viewerUserId?: string | null
): Promise<Record<string, unknown> | null> {
  const row = await loadSyndicateRow(queryable, syndicateId);
  if (!row) return null;
  const [members, executions] = await Promise.all([
    loadMembers(queryable, [syndicateId]),
    loadExecutions(queryable, [syndicateId]),
  ]);
  return serializeSyndicate(
    row,
    members.get(syndicateId) ?? [],
    executions.get(syndicateId) ?? [],
    viewerUserId
  );
}

// ── Pool math (mirrors web/src/lib/contracts/syndicate.ts and the mobile
//    port components/coown/syndicate/syndicateDomain.ts) ────────────────

function pooledGbp(members: SyndicateMemberRow[]): number {
  return round2(members.reduce((sum, m) => sum + Number(m.contribution_gbp), 0));
}

function targetTotalGbp(row: SyndicateRow): number {
  return round2(row.units_target * Number(row.unit_price_gbp ?? 0));
}

function remainingGbp(row: SyndicateRow, members: SyndicateMemberRow[]): number {
  return Math.max(0, round2(targetTotalGbp(row) - pooledGbp(members)));
}

// 'funded' is derived, never stored — same rule the clients apply.
function isFunded(row: SyndicateRow, members: SyndicateMemberRow[]): boolean {
  return row.status === 'open' && remainingGbp(row, members) <= GBP_EPSILON;
}

async function insertExecutionLine(
  queryable: DbQueryable,
  input: {
    syndicateId: string;
    kind: 'contribution' | 'purchase' | 'refund' | 'note';
    actorUserId?: string | null;
    amountGbp?: number | null;
    units?: number | null;
    priceGbp?: number | null;
    note?: string | null;
  }
): Promise<void> {
  await queryable.query(
    `
      INSERT INTO coown_syndicate_executions (
        id, syndicate_id, kind, actor_user_id, amount_gbp, units, price_gbp, note, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'recorded')
    `,
    [
      createRuntimeId('sye'),
      input.syndicateId,
      input.kind,
      input.actorUserId ?? null,
      input.amountGbp ?? null,
      input.units ?? null,
      input.priceGbp ?? null,
      input.note ?? null,
    ]
  );
}

// Reads an existing money row for the idempotency key. A committed row
// always carries response_body; a NULL body means an in-flight same-key
// request (serialized on the syndicate lock it should not happen, but the
// unique index is the last word).
type MoneyRow = {
  id: string;
  amount_gbp: string | number;
  response_body: Record<string, unknown> | null;
};

// The stored row answers a same-key retry. Returns the response to send —
// either the stored body (a true replay) or a rejection envelope — so the
// caller can commit+return in one move.
function replayOrRejectIdempotent(
  row: MoneyRow,
  amountGbp: number
): { httpCode: number; body: Record<string, unknown> } {
  // Same key, different request payload → reject, never silently replay.
  if (Math.abs(Number(row.amount_gbp) - amountGbp) > 0.0001) {
    return {
      httpCode: 409,
      body: {
        ok: false,
        error: 'Idempotency key was already used with a different amount',
        code: 'IDEMPOTENCY_KEY_REUSED',
      },
    };
  }
  if (!row.response_body) {
    return {
      httpCode: 409,
      body: {
        ok: false,
        error: 'A request with this idempotency key is still in progress. Retry to fetch the result.',
        code: 'IDEMPOTENCY_IN_PROGRESS',
      },
    };
  }
  return { httpCode: 200, body: row.response_body };
}

// ── Syndicate escrow (1ZE held for a member in one pool) ───────────────
// The escrow is row-derived, never a stored counter: Σ settled
// contribution units − Σ settled withdrawal units, plus the settled GBP
// commitment those units correspond to. Both come from the money rows'
// settlement stamps so the held amount can never disagree with the
// wallet_ledger legs that moved it.

interface MemberEscrowState {
  /** 1ZE units currently escrowed for this member in this pool. */
  units: number;
  /** GBP commitment the escrowed units correspond to (settled rows). */
  settledGbp: number;
}

async function loadMemberEscrowState(
  queryable: DbQueryable,
  syndicateId: string,
  userId: string
): Promise<MemberEscrowState> {
  const result = await queryable.query<{
    contributed_units: string;
    withdrawn_units: string;
    contributed_gbp: string;
    withdrawn_gbp: string;
  }>(
    `
      SELECT
        COALESCE((
          SELECT SUM(c.settled_1ze_units)
          FROM coown_syndicate_contributions c
          WHERE c.syndicate_id = $1 AND c.user_id = $2 AND c.status = 'settled'
        ), 0)::text AS contributed_units,
        COALESCE((
          SELECT SUM(w.settled_1ze_units)
          FROM coown_syndicate_withdrawals w
          WHERE w.syndicate_id = $1 AND w.user_id = $2 AND w.status = 'settled'
        ), 0)::text AS withdrawn_units,
        COALESCE((
          SELECT SUM(c.amount_gbp)
          FROM coown_syndicate_contributions c
          WHERE c.syndicate_id = $1 AND c.user_id = $2 AND c.status = 'settled'
        ), 0)::text AS contributed_gbp,
        COALESCE((
          SELECT SUM(w.amount_gbp)
          FROM coown_syndicate_withdrawals w
          WHERE w.syndicate_id = $1 AND w.user_id = $2 AND w.status = 'settled'
        ), 0)::text AS withdrawn_gbp
    `,
    [syndicateId, userId]
  );

  const row = result.rows[0];
  return {
    units: Math.max(0, Number(row?.contributed_units ?? 0) - Number(row?.withdrawn_units ?? 0)),
    settledGbp: Math.max(
      0,
      roundTo(Number(row?.contributed_gbp ?? 0) - Number(row?.withdrawn_gbp ?? 0), 4)
    ),
  };
}

// The escrow's wallet-segment composition lives in
// oneze_balance_origin_events: every syndicate money leg stamps
// metadata.escrow='coown_syndicate' + metadata.syndicateId, debits land
// negative and credits positive, so the signed sum per segment IS the
// escrowed mix. A release must refund into the SAME segments it was
// debited from — 'earned' units are always redeemable while recently
// 'purchased' units carry the redemption lock, so re-segmenting a refund
// would launder locked units into redeemable ones.
interface EscrowSegmentSplit {
  earnedUnits: number;
  purchasedUnits: number;
}

async function loadMemberEscrowSegmentSplit(
  queryable: DbQueryable,
  syndicateId: string,
  userId: string
): Promise<EscrowSegmentSplit> {
  const result = await queryable.query<{ segment: string; units: string }>(
    `
      SELECT oe.segment, COALESCE(SUM(oe.amount_units), 0)::text AS units
      FROM oneze_balance_origin_events oe
      JOIN wallets w ON w.id = oe.wallet_id
      WHERE w.user_id = $1
        AND oe.metadata->>'escrow' = 'coown_syndicate'
        AND oe.metadata->>'syndicateId' = $2
      GROUP BY oe.segment
    `,
    [userId, syndicateId]
  );

  const split: EscrowSegmentSplit = { earnedUnits: 0, purchasedUnits: 0 };
  for (const row of result.rows) {
    if (row.segment === 'earned') {
      split.earnedUnits = Math.max(0, Number(row.units));
    } else if (row.segment === 'purchased') {
      split.purchasedUnits = Math.max(0, Number(row.units));
    }
  }
  return split;
}

// Split a unit refund across wallet segments pro-rata to the live escrow
// mix — the mix the member's own contributions actually funded. Any
// unallocatable remainder (composition under-shoots the refund, e.g.
// escrow stamped before the tag existed) lands in 'purchased': it is the
// bootstrap segment and the more restricted one, so an unverifiable
// refund can never widen a redemption window.
function splitEscrowRefundUnits(
  refundUnits: number,
  split: EscrowSegmentSplit
): EscrowSegmentSplit {
  const total = split.earnedUnits + split.purchasedUnits;
  if (total <= 0 || refundUnits <= 0) {
    return { earnedUnits: 0, purchasedUnits: Math.max(0, refundUnits) };
  }

  const earnedUnits = Math.max(
    0,
    Math.min(split.earnedUnits, Math.round(refundUnits * (split.earnedUnits / total)))
  );
  const purchasedUnits = Math.max(
    0,
    Math.min(split.purchasedUnits, refundUnits - earnedUnits)
  );
  const remainder = refundUnits - earnedUnits - purchasedUnits;
  return {
    earnedUnits,
    purchasedUnits: purchasedUnits + Math.max(0, remainder),
  };
}

// ── Shared trading policy (SEP21-FIN-F parity for syndicate money paths) ──
//
// The direct order path (coOwn.ts POST /co-own/assets/:assetId/orders) and
// the DRIP reinvestment worker both evaluate ONE shared pre-settlement
// trading policy before any wallet effect, in one precedence:
//   1. the global 1ZE reconciliation halt,
//   2. an active 'exit' corporate action,
//   3. market eligibility (jurisdiction / KYC / sanctions / notional limits),
//   4. the buyer's wallet 'settlement' capability.
// Syndicate money paths move the SAME 1ZE wallet through the SAME settlement
// primitive (debitCoOwnOnezeUnits), so they enforce the SAME policy in the
// SAME precedence — never a fork or a softened copy. Without this, a
// sanctioned, KYC-unverified or jurisdiction-blocked user could commit GBP
// into pool escrow (and an organizer could run the pooled buy) while direct
// co-own trading and DRIP were suspended under the very same gates.
//
// INFLOW/OUTFLOW ASYMMETRY (deliberate — locked by tests):
//   GATED  — contributions (the inflow of a member's money into escrow),
//            the pooled buy (/execute — the escrow converting into units),
//            and opening a pool (the solicitation of others' commitments).
//   NOT    — withdrawals, the deadline-sweep auto-refund, and dissolution
//   GATED    refunds: a member's OWN escrow must always be releasable.
//            Blocking an outflow behind a gate the member cannot pass (a
//            lapsed KYC, a sanctions flag, a jurisdiction change) would
//            strand escrowed funds — exactly the hostage situation the C1
//            deadline guarantee exists to prevent. Outflows are AUDITED
//            instead (compliance audit event per refund) so the movement
//            stays visible in the compliance trail without holding funds.
//
// Both the halt and the exit are re-evaluated INSIDE the transaction that
// holds the pool row lock, so a halt or exit declared mid-flight binds —
// the same doc contract evaluateCoOwnTradingPolicy carries for the order
// path and the DRIP worker.

/** Map a policy denial to the compliance-audit event it records. Only the
 *  user-specific denials are audited — halt and exit are global/asset
 *  states, not user conduct, and the order path audits them the same way. */
function policyDenialAuditEventType(reason: CoOwnTradingDenial['reason']): string | null {
  if (reason === 'market_ineligible') return 'co-own.syndicate.blocked.eligibility';
  if (reason === 'wallet_capability') return 'co-own.syndicate.blocked.wallet_capability';
  return null;
}

/**
 * Evaluate the shared trading policy for a syndicate money path and, on
 * denial, roll back, audit, and answer with the SAME code/message/status
 * the order path returns (403 eligibility / wallet capability, 423 halt /
 * exit). Callers hold the pool row lock; the policy runs on this locked
 * transaction so a mid-flight halt binds.
 */
async function denySyndicateTradingPolicy(
  request: {
    id: string;
    ip: string;
    headers: Record<string, string | string[] | undefined>;
    authUser?: AuthenticatedUser;
    log: { error: (payload: unknown, message: string) => void };
  },
  client: DbQueryable,
  input: {
    assetId: string;
    actorUserId: string;
    orderNotionalGbp: number;
    syndicateId: string;
    /** Which money path was denied — carried in the audit payload. */
    path: 'create' | 'contribution' | 'execute';
  }
): Promise<{ httpCode: number; body: Record<string, unknown> } | null> {
  const denial = await evaluateCoOwnTradingPolicy(client, {
    assetId: input.assetId,
    buyerUserId: input.actorUserId,
    orderNotionalGbp: input.orderNotionalGbp,
    deps: tradingPolicy,
  });
  if (!denial) {
    return null;
  }

  const auditEventType = policyDenialAuditEventType(denial.reason);
  if (auditEventType && appendComplianceAuditSafe) {
    await appendComplianceAuditSafe(request, {
      eventType: auditEventType,
      subjectUserId: input.actorUserId,
      payload: {
        syndicateId: input.syndicateId,
        assetId: input.assetId,
        path: input.path,
        orderNotionalGbp: input.orderNotionalGbp,
        reason: denial.reason,
        code: denial.code,
        message: denial.message,
      },
    });
  }

  return {
    httpCode: denial.statusCode,
    body: { ok: false, error: denial.message, code: denial.code },
  };
}

/**
 * Record an ungated escrow OUTFLOW in the compliance audit trail (the
 * asymmetry's other half — see the block above). Optional dep: harnesses
 * that don't wire the audit table simply skip the record. The deadline
 * sweep needs no call here — its dissolveSyndicatePool run appends the
 * durable `coown.syndicate.dissolved` domain event carrying the full
 * per-member refunds array, which is already an audited record.
 */
async function auditSyndicateOutflow(
  request: {
    id: string;
    ip: string;
    headers: Record<string, string | string[] | undefined>;
    authUser?: AuthenticatedUser;
    log: { error: (payload: unknown, message: string) => void };
  },
  input: {
    syndicateId: string;
    assetId: string;
    userId: string;
    amountGbp: number;
    reason: 'withdrawal' | 'dissolution';
  }
): Promise<void> {
  if (!appendComplianceAuditSafe) return;
  await appendComplianceAuditSafe(request, {
    eventType: 'co-own.syndicate.outflow.refunded',
    subjectUserId: input.userId,
    payload: {
      syndicateId: input.syndicateId,
      assetId: input.assetId,
      amountGbp: input.amountGbp,
      reason: input.reason,
      // The asymmetry is deliberate: the refund path never evaluates the
      // trading policy, so the audit row is the only trace that escrow left
      // the pool for this member.
      policyGated: false,
    },
  });
}

// ── Routes ─────────────────────────────────────────────────────────────

// GET /co-own/syndicates — discovery list. Same opaque-offset cursor as
// /co-own/assets: limit+1 fetch, base64 offset cursor.
app.get('/co-own/syndicates', async (request) => {
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().max(64).optional(),
    status: z.enum(['open', 'executed', 'dissolved']).optional(),
    assetId: z.string().min(2).max(128).optional(),
  });
  const { limit, cursor, status, assetId } = querySchema.parse(request.query);

  let offset = 0;
  if (cursor) {
    try {
      const decoded = Number(Buffer.from(cursor, 'base64').toString('utf-8'));
      if (Number.isInteger(decoded) && decoded >= 0 && decoded <= 100_000) {
        offset = decoded;
      }
    } catch {
      // Invalid cursor — treat as first page.
    }
  }

  const whereConditions: string[] = [];
  const whereParams: Array<string | number> = [];
  if (status) {
    whereParams.push(status);
    whereConditions.push(`s.status = $${whereParams.length}`);
  }
  if (assetId) {
    whereParams.push(assetId);
    whereConditions.push(`s.asset_id = $${whereParams.length}`);
  }
  const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

  whereParams.push(limit + 1, offset);
  const result = await db.query<SyndicateRow>(
    `
      SELECT
        s.id,
        s.name,
        s.creator_user_id,
        s.asset_id,
        s.member_cap,
        s.units_target,
        s.min_contribution_gbp::text,
        s.max_contribution_gbp::text,
        s.terms_note,
        s.status,
        s.created_at,
        s.funding_deadline,
        s.funded_at,
        s.execution_deadline,
        s.funded_price_gbp::text,
        u.username AS organizer_username,
        a.unit_price_gbp::text AS unit_price_gbp,
        a.is_open AS asset_is_open,
        a.listing_tier AS asset_listing_tier,
        a.available_units AS asset_available_units
      FROM coown_syndicates s
      JOIN users u ON u.id = s.creator_user_id
      LEFT JOIN coOwn_assets a ON a.id = s.asset_id
      ${whereClause}
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT $${whereParams.length - 1}
      OFFSET $${whereParams.length}
    `,
    whereParams
  );

  const hasMore = result.rows.length > limit;
  const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const ids = pageRows.map((row) => row.id);
  const [membersByPool, executionsByPool] = await Promise.all([
    loadMembers(db, ids),
    loadExecutions(db, ids),
  ]);

  // Public discovery route — per-pool members projection: each row carries
  // member detail only for a viewer who is that pool's organizer or member;
  // everyone else (including guests) gets pool-level aggregates only.
  const viewerUserId = request.authUser?.userId ?? null;
  return {
    ok: true,
    nextCursor: hasMore ? Buffer.from(String(offset + limit)).toString('base64') : null,
    items: pageRows.map((row) =>
      serializeSyndicate(
        row,
        membersByPool.get(row.id) ?? [],
        executionsByPool.get(row.id) ?? [],
        viewerUserId
      )
    ),
  };
});

// POST /co-own/syndicates — open a pool. The creator becomes the first
// member with role 'organizer' (their committed total stays 0 until they
// contribute, like every other member).
//
// Optional idempotencyKey: pool opening is the intent the contribution
// attempt-key grammar protects, and a double-tap on "Open pool" must not
// mint two pools. With a key the create is claimed on wallet_idempotency_keys
// inside the create transaction (INSERT ... ON CONFLICT DO NOTHING + stored
// response replay — the same claim-before-mutate discipline the contribution
// rows use), so a retried POST replays the original pool instead of opening
// a second one. Without a key the behaviour is unchanged: creators may open
// multiple pools, so no natural key is imposed.
app.post('/co-own/syndicates', async (request, reply) => {
  const bodySchema = z.object({
    name: z.string().trim().min(1).max(SYNDICATE_NAME_MAX_LENGTH),
    assetId: z.string().min(2).max(128),
    memberCap: z.number().int().min(SYNDICATE_MEMBER_CAP_MIN).max(SYNDICATE_MEMBER_CAP_MAX),
    unitsTarget: z.number().int().min(1),
    minContributionGbp: z.number().positive(),
    maxContributionGbp: z.number().positive(),
    termsNote: z.string().trim().max(SYNDICATE_TERMS_MAX_LENGTH).nullable().optional(),
    idempotencyKey: z.string().min(8).max(140).optional(),
  });

  const userId = resolveAuthenticatedUserId(request);
  const payload = bodySchema.parse(request.body ?? {});
  await ensureUserExists(userId);

  if (payload.maxContributionGbp < payload.minContributionGbp) {
    reply.code(422);
    return {
      ok: false,
      error: 'maxContributionGbp must be at least minContributionGbp',
      code: 'SYNDICATE_CONTRIBUTION_BAND_INVALID',
    };
  }

  const assetResult = await db.query<{ id: string; total_units: number }>(
    `SELECT id, total_units FROM coOwn_assets WHERE id = $1 LIMIT 1`,
    [payload.assetId]
  );
  const asset = assetResult.rows[0];
  if (!asset) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found', code: 'COOWN_ASSET_NOT_FOUND' };
  }
  if (payload.unitsTarget > asset.total_units) {
    reply.code(422);
    return {
      ok: false,
      error: `unitsTarget exceeds the asset's total units (${asset.total_units})`,
      code: 'SYNDICATE_UNITS_TARGET_INVALID',
    };
  }

  const creatorResult = await db.query<{ username: string }>(
    `SELECT username FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  const creatorUsername = creatorResult.rows[0]?.username ?? 'member';

  const syndicateId = createRuntimeId('syn');
  const memberId = createRuntimeId('synm');
  const executionId = createRuntimeId('sye');

  const requestHash = payload.idempotencyKey
    ? hashWalletIdempotencyPayload({
        name: payload.name,
        assetId: payload.assetId,
        memberCap: payload.memberCap,
        unitsTarget: payload.unitsTarget,
        minContributionGbp: roundTo(payload.minContributionGbp, 4),
        maxContributionGbp: roundTo(payload.maxContributionGbp, 4),
        termsNote: payload.termsNote?.trim() ? payload.termsNote.trim() : null,
      })
    : null;

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    if (payload.idempotencyKey && requestHash) {
      if (!(await walletIdempotencyKeysAvailable(client))) {
        // Fail closed: silently ignoring the client's replay intent would
        // open a second pool on retry while the client believes dedupe held.
        await client.query('ROLLBACK');
        reply.code(503);
        return {
          ok: false,
          error: 'Idempotency receipt storage is unavailable. Run migrations first.',
          code: 'IDEMPOTENCY_STORE_UNAVAILABLE',
        };
      }

      const claim = await claimWalletIdempotencyKey(client, {
        userId,
        operation: 'syndicate_create',
        idempotencyKey: payload.idempotencyKey,
        requestHash,
      });

      if (claim.status === 'replay') {
        await client.query('COMMIT');
        return claim.responsePayload;
      }
      if (claim.status === 'in_progress') {
        await client.query('COMMIT');
        reply.code(409);
        return {
          ok: false,
          error: 'A pool creation with this idempotency key is still in progress. Retry to fetch the result.',
          code: 'IDEMPOTENCY_IN_PROGRESS',
        };
      }
    }

    // SEP21-FIN-F parity: opening a pool solicits GBP commitments from other
    // members, so the creator must be eligible to participate in co-own
    // markets at all — the shared policy (halt → exit → eligibility →
    // capability), evaluated inside the transaction after the replay
    // handling so a legitimately-opened pool still replays for a since-
    // ineligible creator. orderNotionalGbp is 0 — the same convention the
    // standalone eligibility probe uses: the notional-bearing limits bind
    // at /execute (the real fill); here the identity/jurisdiction gates do
    // the work.
    const createDenial = await denySyndicateTradingPolicy(request, client, {
      assetId: payload.assetId,
      actorUserId: userId,
      orderNotionalGbp: 0,
      syndicateId,
      path: 'create',
    });
    if (createDenial) {
      await client.query('ROLLBACK');
      reply.code(createDenial.httpCode);
      return createDenial.body;
    }

    await client.query(
      `
        INSERT INTO coown_syndicates (
          id, name, creator_user_id, asset_id, member_cap, units_target,
          min_contribution_gbp, max_contribution_gbp, terms_note, status,
          funding_deadline
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open',
          NOW() + INTERVAL '${SYNDICATE_FUNDING_WINDOW_DAYS} days')
      `,
      [
        syndicateId,
        payload.name,
        userId,
        payload.assetId,
        payload.memberCap,
        payload.unitsTarget,
        roundTo(payload.minContributionGbp, 4),
        roundTo(payload.maxContributionGbp, 4),
        payload.termsNote?.trim() ? payload.termsNote.trim() : null,
      ]
    );
    await client.query(
      `
        INSERT INTO coown_syndicate_members (id, syndicate_id, user_id, role)
        VALUES ($1, $2, $3, 'organizer')
      `,
      [memberId, syndicateId, userId]
    );
    // Pool-opened milestone — matches the session-created history line
    // both clients render ("Pool opened by @x.").
    await client.query(
      `
        INSERT INTO coown_syndicate_executions (id, syndicate_id, kind, actor_user_id, note, status)
        VALUES ($1, $2, 'note', $3, $4, 'recorded')
      `,
      [executionId, syndicateId, userId, `Pool opened by @${creatorUsername}.`]
    );

    // The creator is the organizer — the response carries the full members
    // projection for them. Serialized inside the transaction so the stored
    // replay receipt commits atomically with the pool rows.
    const syndicate = await serializeSyndicateById(client, syndicateId, userId);
    const responseBody: Record<string, unknown> = { ok: true, syndicate };

    if (payload.idempotencyKey && requestHash) {
      await completeWalletIdempotencyClaim(client, {
        userId,
        operation: 'syndicate_create',
        idempotencyKey: payload.idempotencyKey,
        requestHash,
        responsePayload: responseBody,
      });
    }

    await client.query('COMMIT');
    reply.code(201);
    return responseBody;
  } catch (error) {
    await client.query('ROLLBACK');
    const apiError = getApiError(error);
    if (apiError) {
      // IDEMPOTENCY_KEY_REUSED / claim conflicts are domain answers, not
      // crashes — surface them with their status instead of a generic 500.
      reply.code(apiError.statusCode ?? 500);
      return {
        ok: false,
        error: apiError.message,
        code: apiError.code,
        details: apiError.details,
      };
    }
    throw error;
  } finally {
    client.release();
  }
});

// GET /co-own/syndicates/:id — pool detail with members and order history.
// Public route: member detail (userId + per-member contributionGbp) is
// returned only to the organizer or a pool member; guests and non-members
// get pool-level aggregates only.
app.get('/co-own/syndicates/:syndicateId', async (request, reply) => {
  const paramsSchema = z.object({ syndicateId: z.string().min(2).max(128) });
  const { syndicateId } = paramsSchema.parse(request.params);

  const syndicate = await serializeSyndicateById(
    db,
    syndicateId,
    request.authUser?.userId ?? null
  );
  if (!syndicate) {
    reply.code(404);
    return { ok: false, error: 'Syndicate not found', code: 'SYNDICATE_NOT_FOUND' };
  }
  return { ok: true, syndicate };
});

// POST /co-own/syndicates/:syndicateId/contributions — commit funds. Join is
// folded in: a valid contribution from a non-member inserts the member row.
// Idempotent on (syndicate, user, idempotencyKey) — a retried POST replays
// the stored response instead of double-committing.
app.post('/co-own/syndicates/:syndicateId/contributions', async (request, reply) => {
  const paramsSchema = z.object({ syndicateId: z.string().min(2).max(128) });
  const bodySchema = z.object({
    amountGbp: z.number(),
    idempotencyKey: z.string().min(8).max(140),
  });
  const { syndicateId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body ?? {});
  const userId = resolveAuthenticatedUserId(request);

  if (!Number.isFinite(payload.amountGbp) || payload.amountGbp <= 0) {
    reply.code(422);
    return {
      ok: false,
      error: 'amountGbp must be a positive number',
      code: 'SYNDICATE_AMOUNT_INVALID',
      issue: 'below_min',
    };
  }
  const amountGbp = round2(payload.amountGbp);
  if (amountGbp <= 0) {
    reply.code(422);
    return {
      ok: false,
      error: 'amountGbp must be a positive number',
      code: 'SYNDICATE_AMOUNT_INVALID',
      issue: 'below_min',
    };
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Lock the pool first — every contribution/withdrawal serializes on it,
    // which makes the cap/remaining checks below race-free.
    const syndicate = await loadSyndicateRow(client, syndicateId, { forUpdate: true });
    if (!syndicate) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Syndicate not found', code: 'SYNDICATE_NOT_FOUND' };
    }

    // Idempotent replay before any validation: the stored response is the
    // answer to this key regardless of how the pool has since moved.
    const existing = await client.query<MoneyRow>(
      `
        SELECT id, amount_gbp::text, response_body
        FROM coown_syndicate_contributions
        WHERE syndicate_id = $1 AND user_id = $2 AND idempotency_key = $3
        LIMIT 1
      `,
      [syndicateId, userId, payload.idempotencyKey]
    );
    if (existing.rows[0]) {
      const replay = replayOrRejectIdempotent(existing.rows[0], amountGbp);
      await client.query('COMMIT');
      reply.code(replay.httpCode);
      return replay.body;
    }

    const membersByPool = await loadMembers(client, [syndicateId]);
    const members = membersByPool.get(syndicateId) ?? [];
    const member = members.find((m) => m.user_id === userId) ?? null;

    // The checks run in the order a member hits them (the clients'
    // checkContribution contract): pool open, then join capacity, then the
    // per-member band, then the funding gap.
    if (syndicate.status !== 'open' || isFunded(syndicate, members)) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'This pool is no longer accepting funds',
        code: 'SYNDICATE_POOL_CLOSED',
        issue: 'pool_closed',
      };
    }

    // C4: never take money for a pool whose asset can no longer deliver
    // the pooled buy — a closed/delisted asset or an empty primary
    // allocation would strand every commitment until the deadline sweep.
    // The check runs inside the pool lock so it can't race a delisting.
    if (
      syndicate.asset_is_open === false ||
      (syndicate.asset_listing_tier != null &&
        syndicate.asset_listing_tier !== 'listed' &&
        syndicate.asset_listing_tier !== 'badged') ||
      (syndicate.asset_available_units != null && syndicate.asset_available_units <= 0)
    ) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'This pool\u2019s asset is not currently available for the pooled buy',
        code: 'SYNDICATE_ASSET_UNAVAILABLE',
      };
    }

    // SEP21-FIN-F parity — the INFLOW gate. The shared pre-settlement
    // trading policy (halt \u2192 exit \u2192 market eligibility \u2192 wallet capability)
    // evaluated inside the pool lock on this contribution's notional,
    // before any wallet effect: a halt or exit declared mid-flight binds,
    // and a KYC-unverified / sanctioned / jurisdiction-blocked member can
    // no more commit GBP into this escrow than place a direct order. The
    // replay check above already ran, so a stored same-key response still
    // wins over any policy state — a commitment made while eligible is
    // never re-litigated. Outflows (withdrawal, deadline refund,
    // dissolution) are deliberately NOT gated — see the asymmetry note
    // above denySyndicateTradingPolicy.
    const contributionDenial = await denySyndicateTradingPolicy(request, client, {
      assetId: syndicate.asset_id,
      actorUserId: userId,
      orderNotionalGbp: amountGbp,
      syndicateId,
      path: 'contribution',
    });
    if (contributionDenial) {
      await client.query('ROLLBACK');
      reply.code(contributionDenial.httpCode);
      return contributionDenial.body;
    }

    if (!member && members.length >= syndicate.member_cap) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'This pool has reached its member cap',
        code: 'SYNDICATE_MEMBER_CAP',
        issue: 'member_cap',
      };
    }
    if (amountGbp < Number(syndicate.min_contribution_gbp) - GBP_EPSILON) {
      await client.query('ROLLBACK');
      reply.code(422);
      return {
        ok: false,
        error: `Minimum contribution is ${Number(syndicate.min_contribution_gbp)} GBP`,
        code: 'SYNDICATE_BELOW_MIN',
        issue: 'below_min',
      };
    }
    const memberCommitted = member ? Number(member.contribution_gbp) : 0;
    if (memberCommitted + amountGbp > Number(syndicate.max_contribution_gbp) + GBP_EPSILON) {
      await client.query('ROLLBACK');
      reply.code(422);
      return {
        ok: false,
        error: `Total commitment can't exceed ${Number(syndicate.max_contribution_gbp)} GBP`,
        code: 'SYNDICATE_ABOVE_MAX',
        issue: 'above_max',
      };
    }
    if (amountGbp > remainingGbp(syndicate, members) + GBP_EPSILON) {
      await client.query('ROLLBACK');
      reply.code(422);
      return {
        ok: false,
        error: `Only ${remainingGbp(syndicate, members)} GBP left to fund`,
        code: 'SYNDICATE_OVER_REMAINING',
        issue: 'over_remaining',
      };
    }

    // ── Money leg: debit the member's 1ZE wallet into the pool escrow ──
    // GBP→1ZE goes through the versioned settlement quote the co-own
    // reserve/trade paths use (resolveCoOwnSettlementRateContext once per
    // request so quote time = decision time), principal only — the trade
    // fee is charged by the pooled buy at execution, never on commitment.
    // buyerDebitUnits is the payer-side convention (ceil), so the escrow
    // can never come up a rounding-unit short of the committed GBP.
    // The debit itself is the canonical co-own spend:
    // debitCoOwnOnezeUnits re-verifies SPENDABLE balance (gross minus the
    // member's live order reservations — a committed unit can't fund two
    // intents), throws INSUFFICIENT_1ZE_BALANCE when short, drains
    // 'earned' before 'purchased', and stamps wallet_ledger +
    // oneze_balance_origin_events in this same transaction. Any throw
    // rolls back the whole accept — no commitment row survives a failed
    // debit.
    const contributionId = createRuntimeId('syc');
    const settlementRate = await resolveCoOwnSettlementRateContext(client);
    const contributionUnits = computeCoOwnSettlementUnits(settlementRate, {
      notionalGbp: amountGbp,
      feeGbp: 0,
    }).buyerDebitUnits;
    if (!Number.isSafeInteger(contributionUnits) || contributionUnits <= 0) {
      await client.query('ROLLBACK');
      reply.code(422);
      return {
        ok: false,
        error: 'amountGbp is too small to settle in 1ZE units',
        code: 'SYNDICATE_AMOUNT_INVALID',
        issue: 'below_min',
      };
    }

    await debitCoOwnOnezeUnits(client, {
      userId,
      txId: contributionId,
      amountUnits: contributionUnits,
      kind: 'CO_OWN_SYNDICATE',
      refType: 'coown_syndicate_contribution',
      refId: contributionId,
      metadata: {
        escrow: 'coown_syndicate',
        syndicateId,
        leg: 'contribution',
        contributionId,
        amountGbp,
        quoteVersion: settlementRate.quoteVersion,
        settlementCurrency: settlementRate.settlementCurrency,
        anchorCurrency: settlementRate.anchorCurrency,
        anchorValue: settlementRate.anchorValue,
        anchorToSettlementRate: settlementRate.anchorToSettlementRate,
        rateSource: settlementRate.rateSource,
        rateResolvedAt: settlementRate.rateResolvedAt,
      },
    });

    // A non-member with a valid contribution joins the pool; an existing
    // member's amount folds into their commitment (derived, no counter).
    if (!member) {
      await client.query(
        `
          INSERT INTO coown_syndicate_members (id, syndicate_id, user_id, role)
          VALUES ($1, $2, $3, 'member')
          ON CONFLICT (syndicate_id, user_id) DO NOTHING
        `,
        [createRuntimeId('synm'), syndicateId, userId]
      );
    }

    await client.query(
      `
        INSERT INTO coown_syndicate_contributions (
          id, syndicate_id, user_id, amount_gbp, status, idempotency_key,
          settled_1ze_units, settled_at
        ) VALUES ($1, $2, $3, $4, 'settled', $5, $6, NOW())
      `,
      [
        contributionId,
        syndicateId,
        userId,
        roundTo(amountGbp, 4),
        payload.idempotencyKey,
        contributionUnits,
      ]
    );

    await insertExecutionLine(client, {
      syndicateId,
      kind: 'contribution',
      actorUserId: userId,
      amountGbp,
    });

    const membersAfter = [...members];
    if (!member) {
      membersAfter.push({
        id: '', user_id: userId, role: 'member', joined_at: '',
        username: '', display_name: null, avatar: null,
        contribution_gbp: amountGbp,
      });
    } else {
      member.contribution_gbp = round2(memberCommitted + amountGbp);
    }
    const funded = isFunded(syndicate, membersAfter);
    if (funded) {
      // C1: the first crossing stamps the funded clock — execution_deadline
      // bounds how long escrow can sit waiting on the organizer, and
      // funded_price_gbp records the price the target was measured against
      // (C4 drift disclosure). The funded_at IS NULL guard makes the stamp
      // exactly-once; later contributions are already rejected above.
      const fundedStamp = await client.query<{
        funded_at: string;
        execution_deadline: string;
      }>(
        `
          UPDATE coown_syndicates
          SET funded_at = NOW(),
              execution_deadline = NOW() + INTERVAL '${SYNDICATE_EXECUTION_WINDOW_DAYS} days',
              funded_price_gbp = $2,
              updated_at = NOW()
          WHERE id = $1 AND funded_at IS NULL
          RETURNING funded_at::text, execution_deadline::text
        `,
        [syndicateId, Number(syndicate.unit_price_gbp ?? 0)]
      );
      const fundedRow = fundedStamp.rows[0];

      // The target-closed milestone both clients render on a funded pool —
      // names the organizer action honestly (the buy does NOT auto-run).
      await insertExecutionLine(client, {
        syndicateId,
        kind: 'note',
        note: 'Pool target reached — the organizer can now execute the pooled buy.',
      });

      // C11: durable lifecycle event → the outbox drain notifies every
      // member that the pool is funded and the buy is theirs to watch.
      await appendDomainEvent(client, {
        aggregateType: 'coown_syndicate',
        aggregateId: `coown_syndicate:${syndicateId}`,
        eventType: 'coown.syndicate.funded',
        payload: {
          syndicateId,
          assetId: syndicate.asset_id,
          name: syndicate.name,
          organizerId: syndicate.creator_user_id,
          memberCount: membersAfter.length,
          executionDeadline: fundedRow?.execution_deadline
            ? new Date(fundedRow.execution_deadline).toISOString()
            : null,
        },
        actorId: userId,
        idempotencyKey: `coown_syndicate_funded_${syndicateId}`,
        deduplicationKey: `coown_syndicate_funded_${syndicateId}`,
      });
    }

    // The actor is a member by this point (a valid contribution either
    // folded into an existing membership or inserted one above), so the
    // response carries the full members projection for them.
    const serialized = await serializeSyndicateById(client, syndicateId, userId);
    const responseBody = { ok: true as const, syndicate: serialized, funded };
    await client.query(
      `UPDATE coown_syndicate_contributions SET response_body = $2::jsonb, updated_at = NOW() WHERE id = $1`,
      [contributionId, toJsonString(responseBody)]
    );

    await client.query('COMMIT');
    reply.code(201);
    return responseBody;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);

    // Unique-key race: another same-key request won the insert — replay it.
    if ((error as { code?: string }).code === '23505') {
      const replay = await db.query<MoneyRow>(
        `
          SELECT id, amount_gbp::text, response_body
          FROM coown_syndicate_contributions
          WHERE syndicate_id = $1 AND user_id = $2 AND idempotency_key = $3
          LIMIT 1
        `,
        [syndicateId, userId, payload.idempotencyKey]
      );
      if (replay.rows[0]?.response_body) {
        return replay.rows[0].response_body;
      }
    }

    const apiError = getApiError(error);
    if (apiError) {
      reply.code(apiError.statusCode ?? 500);
      return {
        ok: false,
        error: apiError.message,
        code: apiError.code,
        details: apiError.details,
      };
    }
    reply.code(500);
    return { ok: false, error: `Unable to record contribution: ${(error as Error).message}` };
  } finally {
    client.release();
  }
});

// POST /co-own/syndicates/:syndicateId/withdrawals — release a commitment
// while the pool is still raising. A full withdrawal removes the member row
// (the wire contract: "your commitment is released and you leave the pool").
app.post('/co-own/syndicates/:syndicateId/withdrawals', async (request, reply) => {
  const paramsSchema = z.object({ syndicateId: z.string().min(2).max(128) });
  const bodySchema = z.object({
    amountGbp: z.number(),
    idempotencyKey: z.string().min(8).max(140),
  });
  const { syndicateId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body ?? {});
  const userId = resolveAuthenticatedUserId(request);

  if (!Number.isFinite(payload.amountGbp) || payload.amountGbp <= 0) {
    reply.code(422);
    return {
      ok: false,
      error: 'amountGbp must be a positive number',
      code: 'SYNDICATE_AMOUNT_INVALID',
    };
  }
  const amountGbp = round2(payload.amountGbp);
  if (amountGbp <= 0) {
    reply.code(422);
    return {
      ok: false,
      error: 'amountGbp must be a positive number',
      code: 'SYNDICATE_AMOUNT_INVALID',
    };
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const syndicate = await loadSyndicateRow(client, syndicateId, { forUpdate: true });
    if (!syndicate) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Syndicate not found', code: 'SYNDICATE_NOT_FOUND' };
    }

    const existing = await client.query<MoneyRow>(
      `
        SELECT id, amount_gbp::text, response_body
        FROM coown_syndicate_withdrawals
        WHERE syndicate_id = $1 AND user_id = $2 AND idempotency_key = $3
        LIMIT 1
      `,
      [syndicateId, userId, payload.idempotencyKey]
    );
    if (existing.rows[0]) {
      const replay = replayOrRejectIdempotent(existing.rows[0], amountGbp);
      await client.query('COMMIT');
      reply.code(replay.httpCode);
      return replay.body;
    }

    const membersByPool = await loadMembers(client, [syndicateId]);
    const members = membersByPool.get(syndicateId) ?? [];
    const member = members.find((m) => m.user_id === userId) ?? null;

    // Commitments lock once the pool is funded — the same gate the clients
    // apply ("Commitments are locked once the pool is funded.").
    if (syndicate.status !== 'open' || isFunded(syndicate, members)) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'Commitments are locked once the pool is funded or closed',
        code: 'SYNDICATE_POOL_CLOSED',
        issue: 'pool_closed',
      };
    }
    if (!member) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'You have no commitment in this pool',
        code: 'SYNDICATE_NO_COMMITMENT',
      };
    }

    const committed = Number(member.contribution_gbp);
    if (committed <= GBP_EPSILON) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'You have no commitment in this pool',
        code: 'SYNDICATE_NO_COMMITMENT',
      };
    }
    if (amountGbp > committed + GBP_EPSILON) {
      await client.query('ROLLBACK');
      reply.code(422);
      return {
        ok: false,
        error: `Withdrawal exceeds your commitment of ${round2(committed)} GBP`,
        code: 'SYNDICATE_WITHDRAWAL_EXCEEDS_COMMITMENT',
      };
    }

    // ── Money leg: release escrowed 1ZE back to the member's wallet ──
    // The escrow is denominated in the units the contribution debits
    // actually moved (settled_1ze_units), not in GBP — every contribution
    // converted at its own locked rate, so an FX drift between contribute
    // and withdraw must return units, not re-quoted pounds. A release
    // returns the pro-rata unit share of the settled escrow; a full
    // release returns every remaining unit exactly, so no dust is ever
    // stranded in the pool.
    // The release share is pro-rated against SETTLED commitment only:
    // a 'pending' row carries committed GBP but escrowed no units, so it
    // must not draw units out of the pool.
    const withdrawalId = createRuntimeId('syw');
    const escrow = await loadMemberEscrowState(client, syndicateId, userId);
    const isFullRelease = amountGbp >= committed - GBP_EPSILON;
    const refundUnits = isFullRelease
      ? escrow.units
      : escrow.settledGbp > 0
        ? Math.min(
            escrow.units,
            Math.max(0, Math.round(escrow.units * (amountGbp / escrow.settledGbp)))
          )
        : 0;

    if (refundUnits > 0) {
      // Refund into the same wallet segments the escrow was debited from
      // (see loadMemberEscrowSegmentSplit): crediting everything to
      // 'earned' would let a contribute→withdraw cycle launder
      // redemption-locked 'purchased' units into redeemable ones.
      const split = splitEscrowRefundUnits(
        refundUnits,
        await loadMemberEscrowSegmentSplit(client, syndicateId, userId)
      );
      const legMetadata = {
        escrow: 'coown_syndicate',
        syndicateId,
        leg: 'withdrawal',
        withdrawalId,
        amountGbp,
        refundUnits,
      };
      // One ledger leg per non-empty segment — suffixed tx ids keep the
      // wallet_ledger (wallet_id, tx_id, asset, kind, amount) uniqueness
      // intact when both legs happen to be the same size.
      if (split.earnedUnits > 0) {
        await creditCoOwnOnezeUnits(client, {
          userId,
          txId: `${withdrawalId}:earned`,
          amountUnits: split.earnedUnits,
          kind: 'CO_OWN_SYNDICATE',
          refType: 'coown_syndicate_withdrawal',
          refId: withdrawalId,
          segment: 'earned',
          metadata: legMetadata,
        });
      }
      if (split.purchasedUnits > 0) {
        await creditCoOwnOnezeUnits(client, {
          userId,
          txId: `${withdrawalId}:purchased`,
          amountUnits: split.purchasedUnits,
          kind: 'CO_OWN_SYNDICATE',
          refType: 'coown_syndicate_withdrawal',
          refId: withdrawalId,
          segment: 'purchased',
          metadata: legMetadata,
        });
      }
    }

    await client.query(
      `
        INSERT INTO coown_syndicate_withdrawals (
          id, syndicate_id, user_id, amount_gbp, status, idempotency_key,
          settled_1ze_units, settled_at
        ) VALUES ($1, $2, $3, $4, 'settled', $5, $6, NOW())
      `,
      [withdrawalId, syndicateId, userId, roundTo(amountGbp, 4), payload.idempotencyKey, refundUnits]
    );

    // Full release → the member leaves the pool (wire contract).
    if (isFullRelease) {
      await client.query(
        `DELETE FROM coown_syndicate_members WHERE syndicate_id = $1 AND user_id = $2`,
        [syndicateId, userId]
      );
    }

    await insertExecutionLine(client, {
      syndicateId,
      kind: 'refund',
      actorUserId: userId,
      amountGbp,
      note: `@${member.username} withdrew their commitment.`,
    });

    // The actor's membership was verified above — the response carries the
    // full members projection for them.
    const serialized = await serializeSyndicateById(client, syndicateId, userId);
    const responseBody = { ok: true as const, syndicate: serialized };
    await client.query(
      `UPDATE coown_syndicate_withdrawals SET response_body = $2::jsonb, updated_at = NOW() WHERE id = $1`,
      [withdrawalId, toJsonString(responseBody)]
    );

    await client.query('COMMIT');

    // OUTFLOW ASYMMETRY: this withdrawal released the member's own escrow
    // and was deliberately NOT eligibility-gated (blocking it would strand
    // funds — see the note above denySyndicateTradingPolicy). The audit
    // row is the compliance trail's record that escrow left the pool,
    // written after COMMIT so it can never audit a rolled-back refund.
    await auditSyndicateOutflow(request, {
      syndicateId,
      assetId: syndicate.asset_id,
      userId,
      amountGbp,
      reason: 'withdrawal',
    });

    reply.code(201);
    return responseBody;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);

    if ((error as { code?: string }).code === '23505') {
      const replay = await db.query<MoneyRow>(
        `
          SELECT id, amount_gbp::text, response_body
          FROM coown_syndicate_withdrawals
          WHERE syndicate_id = $1 AND user_id = $2 AND idempotency_key = $3
          LIMIT 1
        `,
        [syndicateId, userId, payload.idempotencyKey]
      );
      if (replay.rows[0]?.response_body) {
        return replay.rows[0].response_body;
      }
    }

    const apiError = getApiError(error);
    if (apiError) {
      reply.code(apiError.statusCode ?? 500);
      return {
        ok: false,
        error: apiError.message,
        code: apiError.code,
        details: apiError.details,
      };
    }
    reply.code(500);
    return { ok: false, error: `Unable to record withdrawal: ${(error as Error).message}` };
  } finally {
    client.release();
  }
});

// GET /co-own/syndicates/:syndicateId/executions — the pool's order
// history, newest first (same convention as /co-own/assets/:id/executions).
// POST /co-own/syndicates/:syndicateId/execute — organizer settles the
// queued pooled buy. Primary-pool fill only: units are drawn from the
// asset's available_units at unit_price_gbp (the same primary allocation
// the direct order path fills first), so a pool can never move the market
// or consume resting asks. The fee is the direct-trade 1%. Each member's
// unit share is pro-rata to their committed GBP (largest-remainder
// rounding so Σ shares == bought units); each member's leftover escrow
// (escrowed units minus their pro-rata share of the spend) refunds into
// the same wallet segments it was debited from.
app.post('/co-own/syndicates/:syndicateId/execute', async (request, reply) => {
  const paramsSchema = z.object({ syndicateId: z.string().min(2) });
  const { syndicateId } = paramsSchema.parse(request.params);
  const userId = resolveAuthenticatedUserId(request, undefined);
  await ensureUserExists(userId);

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const syndicate = await loadSyndicateRow(client, syndicateId, { forUpdate: true });
    if (!syndicate) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Syndicate not found', code: 'SYNDICATE_NOT_FOUND' };
    }
    if (syndicate.creator_user_id !== userId) {
      await client.query('ROLLBACK');
      reply.code(403);
      return { ok: false, error: 'Only the pool organizer can execute the pooled buy', code: 'SYNDICATE_NOT_ORGANIZER' };
    }
    if (syndicate.status !== 'open') {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: `Pool is ${syndicate.status} — it cannot be executed`, code: 'SYNDICATE_NOT_OPEN' };
    }

    const memberRows = (await loadMembers(client, [syndicateId])).get(syndicateId) ?? [];
    if (!isFunded(syndicate, memberRows)) {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Pool is not fully funded yet', code: 'SYNDICATE_NOT_FUNDED' };
    }

    const assetResult = await client.query<{
      id: string; issuer_id: string; unit_price_gbp: string;
      available_units: number; is_open: boolean;
    }>(
      `SELECT id, issuer_id, unit_price_gbp::text, available_units, is_open
       FROM coOwn_assets WHERE id = $1 FOR UPDATE`,
      [syndicate.asset_id]
    );
    const asset = assetResult.rows[0];
    if (!asset || !asset.is_open || asset.available_units <= 0) {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'The target asset has no primary allocation left', code: 'SYNDICATE_ASSET_UNAVAILABLE' };
    }

    const priceGbp = Number(asset.unit_price_gbp);
    const settlementRate = await resolveCoOwnSettlementRateContext(client);

    // Escrow totals per member (settled contributions − settled withdrawals).
    const escrowByMember = new Map<string, MemberEscrowState>();
    let pooledUnits = 0;
    const pool = pooledGbp(memberRows);
    for (const m of memberRows) {
      const state = await loadMemberEscrowState(client, syndicateId, m.user_id);
      escrowByMember.set(m.user_id, state);
      pooledUnits += state.units;
    }

    // Largest affordable fill: ≤ target, ≤ primary pool, ≤ escrow. The fee
    // rides the same 1% rate so affordability must include it.
    let buyUnits = Math.min(syndicate.units_target, asset.available_units);
    let notionalGbp = 0;
    let feeGbp = 0;
    let buyerDebitUnits = 0;
    let sellerCreditUnits = 0;
    for (; buyUnits > 0; buyUnits -= 1) {
      notionalGbp = roundTo(buyUnits * priceGbp, 4);
      feeGbp = roundTo(notionalGbp * CO_OWN_TRADE_FEE_RATE, 4);
      const legs = computeCoOwnSettlementUnits(settlementRate, {
        notionalGbp,
        feeGbp,
      });
      if (legs.buyerDebitUnits <= pooledUnits) {
        buyerDebitUnits = legs.buyerDebitUnits;
        sellerCreditUnits = legs.sellerCreditUnits;
        break;
      }
    }
    if (buyUnits <= 0) {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Pooled escrow cannot afford any units at the current price', code: 'SYNDICATE_UNDERFUNDED' };
    }

    // SEP21-FIN-F parity — the pooled buy is a trade and enforces the
    // shared pre-settlement trading policy, re-evaluated INSIDE the pool
    // lock on the REAL fill notional (the affordability scan above is pure
    // computation — no wallet or share effect has happened yet): a halt or
    // exit declared between the funded check and this point still binds.
    // The organizer is the buyer of record — the actor committing the
    // pooled escrow into this buy. Members passed the inflow gate at
    // contribution; a member's later ineligibility must not strand the
    // pool's escrow — their unspent share still refunds through the
    // ungated outflow path below (the asymmetry note above applies).
    const executeDenial = await denySyndicateTradingPolicy(request, client, {
      assetId: asset.id,
      actorUserId: userId,
      orderNotionalGbp: notionalGbp,
      syndicateId,
      path: 'execute',
    });
    if (executeDenial) {
      await client.query('ROLLBACK');
      reply.code(executeDenial.httpCode);
      return executeDenial.body;
    }

    // Pro-rata allocation by committed GBP — floor shares then hand the
    // dust to the largest remainders so Σ member units == buyUnits.
    const shares = memberRows
      .map((m) => {
        const exact = pool > 0 ? (buyUnits * Number(m.contribution_gbp)) / pool : 0;
        return { userId: m.user_id, username: m.username, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
      })
      .filter((s) => Number(escrowByMember.get(s.userId)?.units ?? 0) > 0);
    const floored = shares.reduce((sum, s) => sum + s.floor, 0);
    const dust = buyUnits - floored;
    shares
      .slice()
      .sort((a, b) => b.rem - a.rem || (a.userId < b.userId ? -1 : 1))
      .slice(0, Math.max(0, dust))
      .forEach((s) => { s.floor += 1; });
    const allocByMember = new Map(shares.map((s) => [s.userId, s.floor]));

    const executionId = createRuntimeId('syx');
    let settledMembers = 0;
    for (const [memberId, units] of allocByMember) {
      if (units <= 0) continue;
      const holding = await getCoOwnHoldingForUpdate(client, memberId, asset.id);
      const before = holding?.units_owned ?? 0;
      const avgBefore = Number(holding?.avg_entry_price_gbp ?? 0);
      const after = before + units;
      const avgAfter = after > 0 ? (avgBefore * before + priceGbp * units) / after : priceGbp;
      await client.query(
        `
          INSERT INTO coOwn_holdings (user_id, asset_id, units_owned, avg_entry_price_gbp, realized_pnl_gbp, updated_at)
          VALUES ($1, $2, $3, $4, $5, NOW())
          ON CONFLICT (user_id, asset_id) DO UPDATE SET
            units_owned = EXCLUDED.units_owned,
            avg_entry_price_gbp = EXCLUDED.avg_entry_price_gbp,
            realized_pnl_gbp = EXCLUDED.realized_pnl_gbp,
            updated_at = NOW()
        `,
        [memberId, asset.id, after, roundTo(Math.max(0, avgAfter), 4), roundTo(Number(holding?.realized_pnl_gbp ?? 0), 4)]
      );
      const memberNotional = roundTo(units * priceGbp, 4);
      const memberFee = roundTo(memberNotional * CO_OWN_TRADE_FEE_RATE, 4);
      await client.query(
        `
          INSERT INTO coOwn_trades (
            asset_id, buy_order_id, sell_order_id, buyer_id, seller_id,
            units, unit_price_gbp, notional_gbp, fee_gbp,
            settlement_status, settled_at
          ) VALUES ($1, NULL, NULL, $2, $3, $4, $5, $6, $7, 'settled', NOW())
        `,
        [asset.id, memberId, asset.issuer_id, units, priceGbp, memberNotional, memberFee]
      );
      settledMembers += 1;
    }

    // Payment leg: the issuer receives the seller-side units for the whole
    // fill — the member wallets were already debited at contribution time.
    await creditCoOwnOnezeUnits(client, {
      userId: asset.issuer_id,
      txId: executionId,
      amountUnits: sellerCreditUnits,
      kind: 'CO_OWN_SYNDICATE',
      refType: 'coown_syndicate_execution',
      refId: executionId,
      segment: 'earned',
      metadata: {
        escrow: 'coown_syndicate',
        syndicateId,
        leg: 'execution_payout',
        assetId: asset.id,
        units: buyUnits,
        notionalGbp,
        feeGbp,
        quoteVersion: settlementRate.quoteVersion,
        rateSource: settlementRate.rateSource,
      },
    });

    // Platform fee legs — same double-entry the direct trade writes, so
    // pooled-buy revenue lands in the same platform_revenue account.
    if (feeGbp > 0 && ledgerTablesAvailable && ensureLedgerAccount && appendLedgerEntry
      && (await ledgerTablesAvailable(client))) {
      const platformAccountId = await ensureLedgerAccount(client, 'platform', 'platform', 'platform_revenue');
      const sellerFeeAccountId = await ensureLedgerAccount(client, 'user', asset.issuer_id, 'seller_payable');
      await appendLedgerEntry(client, {
        accountId: sellerFeeAccountId,
        counterpartyAccountId: platformAccountId,
        direction: 'debit',
        amountGbp: feeGbp,
        sourceType: 'coOwn_trade',
        sourceId: `syndicate_${syndicateId}`,
        lineType: 'coOwn_trade_seller_fee_debit',
      });
      await appendLedgerEntry(client, {
        accountId: platformAccountId,
        counterpartyAccountId: sellerFeeAccountId,
        direction: 'credit',
        amountGbp: feeGbp,
        sourceType: 'coOwn_trade',
        sourceId: `syndicate_${syndicateId}`,
        lineType: 'coOwn_trade_seller_fee_credit',
      });
    }

    // Refund each member's leftover escrow (escrow minus pro-rata spend)
    // back into the segments it was debited from.
    let remainingSpend = buyerDebitUnits;
    const spendOrder = [...allocByMember.entries()].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)
    );
    for (const [memberId, units] of spendOrder) {
      const escrow = escrowByMember.get(memberId);
      if (!escrow || escrow.units <= 0) continue;
      const shareSpend = units > 0
        ? Math.min(escrow.units, Math.max(0, Math.round(buyerDebitUnits * (units / buyUnits))))
        : Math.min(escrow.units, remainingSpend);
      remainingSpend = Math.max(0, remainingSpend - shareSpend);
      const refundUnits = Math.max(0, escrow.units - shareSpend);
      if (refundUnits <= 0) continue;
      const split = splitEscrowRefundUnits(
        refundUnits,
        await loadMemberEscrowSegmentSplit(client, syndicateId, memberId)
      );
      const legMetadata = {
        escrow: 'coown_syndicate',
        syndicateId,
        leg: 'execution_refund',
        executionId,
        refundUnits,
      };
      if (split.earnedUnits > 0) {
        await creditCoOwnOnezeUnits(client, {
          userId: memberId,
          txId: `${executionId}:ref:${memberId}:earned`,
          amountUnits: split.earnedUnits,
          kind: 'CO_OWN_SYNDICATE',
          refType: 'coown_syndicate_execution',
          refId: executionId,
          segment: 'earned',
          metadata: legMetadata,
        });
      }
      if (split.purchasedUnits > 0) {
        await creditCoOwnOnezeUnits(client, {
          userId: memberId,
          txId: `${executionId}:ref:${memberId}:purchased`,
          amountUnits: split.purchasedUnits,
          kind: 'CO_OWN_SYNDICATE',
          refType: 'coown_syndicate_execution',
          refId: executionId,
          segment: 'purchased',
          metadata: legMetadata,
        });
      }
      if (refundUnits > 0) {
        const member = memberRows.find((m) => m.user_id === memberId);
        await insertExecutionLine(client, {
          syndicateId,
          kind: 'refund',
          actorUserId: memberId,
          note: `@${member?.username ?? 'member'} received their unspent share back.`,
        });
      }
    }
    // Any spend remainder (rounding) belongs to the largest contributor —
    // already covered by the spendOrder pass above.

    // Asset tape: primary pool drains, holders recount, 24h volume accrues.
    const holdersResult = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM coOwn_holdings WHERE asset_id = $1 AND units_owned > 0`,
      [asset.id]
    );
    await client.query(
      `
        UPDATE coOwn_assets
        SET available_units = available_units - $2,
            holders = $3,
            volume_24h_gbp = volume_24h_gbp + $4,
            total_traded_value_gbp = total_traded_value_gbp + $4,
            updated_at = NOW()
        WHERE id = $1
      `,
      [asset.id, buyUnits, Number(holdersResult.rows[0]?.count ?? '0'), notionalGbp]
    );

    await insertExecutionLine(client, {
      syndicateId,
      kind: 'purchase',
      actorUserId: userId,
      amountGbp: notionalGbp,
      units: buyUnits,
      priceGbp,
      note: `Pooled buy executed — ${buyUnits} units across ${settledMembers} members.`,
    });

    await client.query(
      `UPDATE coown_syndicates SET status = 'executed', updated_at = NOW() WHERE id = $1`,
      [syndicateId]
    );

    // C11: durable lifecycle event → the outbox drain notifies every
    // member with their pro-rata unit allocation. allocations is bounded
    // by member_cap (≤ 20) so the payload stays small.
    await appendDomainEvent(client, {
      aggregateType: 'coown_syndicate',
      aggregateId: `coown_syndicate:${syndicateId}`,
      eventType: 'coown.syndicate.executed',
      payload: {
        syndicateId,
        assetId: asset.id,
        name: syndicate.name,
        organizerId: syndicate.creator_user_id,
        units: buyUnits,
        notionalGbp,
        priceGbp,
        allocations: [...allocByMember.entries()]
          .filter(([, units]) => units > 0)
          .map(([memberUserId, units]) => ({ userId: memberUserId, units })),
      },
      actorId: userId,
      idempotencyKey: `coown_syndicate_executed_${syndicateId}`,
      deduplicationKey: `coown_syndicate_executed_${syndicateId}`,
    });

    // Organizer-only route — the response carries the full members projection.
    const serialized = await serializeSyndicateById(client, syndicateId, userId);
    await client.query('COMMIT');
    reply.code(200);
    return { ok: true, syndicate: serialized };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    const apiError = getApiError(error);
    if (apiError) {
      reply.code(apiError.statusCode ?? 500);
      return { ok: false, error: apiError.message, code: apiError.code, details: apiError.details };
    }
    request.log.error({ err: error }, 'POST /co-own/syndicates/:id/execute failed');
    reply.code(500);
    return { ok: false, error: 'Unable to execute the pooled buy' };
  } finally {
    client.release();
  }
});

// POST /co-own/syndicates/:syndicateId/dissolve — organizer releases the
// pool early (C1). Every member's remaining commitment refunds to their
// wallet in the same segments it was debited from, inside this
// transaction; the pool closes 'dissolved'. Allowed on funded pools too —
// an organizer who can't or won't run the pooled buy must always have a
// recourse path that returns the money rather than locking it.
app.post('/co-own/syndicates/:syndicateId/dissolve', async (request, reply) => {
  const paramsSchema = z.object({ syndicateId: z.string().min(2).max(128) });
  const { syndicateId } = paramsSchema.parse(request.params);
  const userId = resolveAuthenticatedUserId(request, undefined);
  await ensureUserExists(userId);

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const syndicate = await loadSyndicateRow(client, syndicateId, { forUpdate: true });
    if (!syndicate) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Syndicate not found', code: 'SYNDICATE_NOT_FOUND' };
    }
    if (syndicate.creator_user_id !== userId) {
      await client.query('ROLLBACK');
      reply.code(403);
      return { ok: false, error: 'Only the pool organizer can dissolve the pool', code: 'SYNDICATE_NOT_ORGANIZER' };
    }
    if (syndicate.status !== 'open') {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: `Pool is ${syndicate.status} — it cannot be dissolved`, code: 'SYNDICATE_NOT_OPEN' };
    }

    const members = (await loadMembers(client, [syndicateId])).get(syndicateId) ?? [];
    const dissolution = await dissolveSyndicatePool(client, {
      syndicate,
      members,
      reason: 'organizer',
      actorUserId: userId,
    });

    // Organizer-only route — the response carries the full members projection.
    const serialized = await serializeSyndicateById(client, syndicateId, userId);
    await client.query('COMMIT');

    // OUTFLOW ASYMMETRY: the dissolution refunded every member's own
    // escrow and was deliberately NOT eligibility-gated (see the note above
    // denySyndicateTradingPolicy). One audit row records the release with
    // the actor context the durable domain event doesn't carry; written
    // after COMMIT so it can never audit a rolled-back dissolution. The
    // deadline sweep runs the same dissolve without this row — its
    // coown.syndicate.dissolved domain event already carries the full
    // per-member refunds array.
    await auditSyndicateOutflow(request, {
      syndicateId,
      assetId: syndicate.asset_id,
      userId,
      amountGbp: dissolution.refunds.reduce((sum, refund) => sum + refund.amountGbp, 0),
      reason: 'dissolution',
    });

    reply.code(200);
    return { ok: true, syndicate: serialized };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    const apiError = getApiError(error);
    if (apiError) {
      reply.code(apiError.statusCode ?? 500);
      return { ok: false, error: apiError.message, code: apiError.code, details: apiError.details };
    }
    request.log.error({ err: error }, 'POST /co-own/syndicates/:id/dissolve failed');
    reply.code(500);
    return { ok: false, error: 'Unable to dissolve the pool' };
  } finally {
    client.release();
  }
});

app.get('/co-own/syndicates/:syndicateId/executions', async (request, reply) => {
  const paramsSchema = z.object({ syndicateId: z.string().min(2).max(128) });
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(500).default(200),
  });
  const { syndicateId } = paramsSchema.parse(request.params);
  const { limit } = querySchema.parse(request.query);

  const exists = await db.query<{ id: string }>(
    `SELECT id FROM coown_syndicates WHERE id = $1 LIMIT 1`,
    [syndicateId]
  );
  if (exists.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'Syndicate not found', code: 'SYNDICATE_NOT_FOUND' };
  }

  const result = await db.query<SyndicateExecutionRow>(
    `
      SELECT
        e.id,
        e.kind,
        u.username AS actor_username,
        e.amount_gbp::text,
        e.units,
        e.note,
        e.created_at
      FROM coown_syndicate_executions e
      LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE e.syndicate_id = $1
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT $2
    `,
    [syndicateId, limit]
  );

  return {
    ok: true,
    serverTimestamp: new Date().toISOString(),
    items: result.rows.map(serializeExecutionRow),
  };
});

// ── C1: dissolve + deadline sweep ──────────────────────────────────────
// dissolveSyndicatePool is the single refund path — the organizer's
// /dissolve route and the deadline sweep both run it inside their own
// transaction while holding the syndicate row lock. For every member it
// credits the escrowed 1ZE back into the SAME wallet segments the
// contributions were debited from (loadMemberEscrowSegmentSplit +
// splitEscrowRefundUnits — the same laundering guard the withdrawal path
// uses), records a settled withdrawal row so the derived commitment drops
// to zero, writes per-member refund history lines, flips the pool to
// 'dissolved', and appends the durable lifecycle event the outbox drain
// turns into member notifications.

interface DissolveRefund {
  userId: string;
  amountGbp: number;
  units: number;
}

async function dissolveSyndicatePool(
  client: PoolClient,
  input: {
    syndicate: SyndicateRow;
    members: SyndicateMemberRow[];
    reason: 'organizer' | 'deadline';
    actorUserId: string | null;
  }
): Promise<{ refundedMembers: number; refundedUnits: number; refunds: DissolveRefund[] }> {
  const { syndicate, members, reason, actorUserId } = input;
  const refunds: DissolveRefund[] = [];

  for (const member of members) {
    const committed = Number(member.contribution_gbp);
    const escrow = await loadMemberEscrowState(client, syndicate.id, member.user_id);
    // Nothing owed — no commitment and no escrowed units.
    if (committed <= GBP_EPSILON && escrow.units <= 0) continue;

    const refundUnits = Math.max(0, escrow.units);
    const withdrawalId = createRuntimeId('syw');
    if (refundUnits > 0) {
      const split = splitEscrowRefundUnits(
        refundUnits,
        await loadMemberEscrowSegmentSplit(client, syndicate.id, member.user_id)
      );
      const legMetadata = {
        escrow: 'coown_syndicate',
        syndicateId: syndicate.id,
        leg: 'dissolution',
        reason,
        withdrawalId,
      };
      if (split.earnedUnits > 0) {
        await creditCoOwnOnezeUnits(client, {
          userId: member.user_id,
          txId: `${withdrawalId}:earned`,
          amountUnits: split.earnedUnits,
          kind: 'CO_OWN_SYNDICATE',
          refType: 'coown_syndicate_dissolution',
          refId: syndicate.id,
          segment: 'earned',
          metadata: legMetadata,
        });
      }
      if (split.purchasedUnits > 0) {
        await creditCoOwnOnezeUnits(client, {
          userId: member.user_id,
          txId: `${withdrawalId}:purchased`,
          amountUnits: split.purchasedUnits,
          kind: 'CO_OWN_SYNDICATE',
          refType: 'coown_syndicate_dissolution',
          refId: syndicate.id,
          segment: 'purchased',
          metadata: legMetadata,
        });
      }
    }

    // The release row zeroes the member's derived commitment. Its
    // idempotency key is deterministic per (pool, member) — a pool can
    // only dissolve once, so the key can never collide with a real
    // withdrawal, and a retried transaction replays cleanly.
    await client.query(
      `
        INSERT INTO coown_syndicate_withdrawals (
          id, syndicate_id, user_id, amount_gbp, status, idempotency_key,
          settled_1ze_units, settled_at
        ) VALUES ($1, $2, $3, $4, 'settled', $5, $6, NOW())
      `,
      [
        withdrawalId,
        syndicate.id,
        member.user_id,
        roundTo(committed, 4),
        `dissolve_${syndicate.id}_${member.user_id}`,
        refundUnits,
      ]
    );

    refunds.push({ userId: member.user_id, amountGbp: round2(committed), units: refundUnits });
    await insertExecutionLine(client, {
      syndicateId: syndicate.id,
      kind: 'refund',
      actorUserId: member.user_id,
      amountGbp: round2(committed),
      note: `@${member.username} received their commitment back — the pool dissolved.`,
    });
  }

  const updated = await client.query<{ id: string }>(
    `UPDATE coown_syndicates SET status = 'dissolved', updated_at = NOW()
     WHERE id = $1 AND status = 'open' RETURNING id`,
    [syndicate.id]
  );
  if (updated.rows.length === 0) {
    // Caller held the row lock and checked status — unreachable in
    // practice; throwing rolls the whole refund back rather than
    // committing a half-dissolved pool.
    throw createApiError('SYNDICATE_STATE_CHANGED', 'Pool state changed during dissolve', { statusCode: 409 });
  }

  await insertExecutionLine(client, {
    syndicateId: syndicate.id,
    kind: 'note',
    note:
      reason === 'organizer'
        ? 'Pool dissolved by the organizer — all commitments returned.'
        : 'Pool dissolved at its deadline — all commitments returned.',
  });

  await appendDomainEvent(client, {
    aggregateType: 'coown_syndicate',
    aggregateId: `coown_syndicate:${syndicate.id}`,
    eventType: 'coown.syndicate.dissolved',
    payload: {
      syndicateId: syndicate.id,
      assetId: syndicate.asset_id,
      name: syndicate.name,
      reason,
      refunds,
    },
    actorId: actorUserId,
    idempotencyKey: `coown_syndicate_dissolved_${syndicate.id}`,
    deduplicationKey: `coown_syndicate_dissolved_${syndicate.id}`,
  });

  return {
    refundedMembers: refunds.length,
    refundedUnits: refunds.reduce((sum, r) => sum + r.units, 0),
    refunds,
  };
}

// Pools whose deadline passed get dissolved+refunded — the C1 guarantee
// that escrowed commitments can never be locked by organizer inaction.
// Each pool dissolves in its own transaction so one bad pool can't roll
// back the batch; the row lock + status re-check inside the tx keeps it
// idempotent against a concurrent organizer /dissolve or /execute.
async function runCoOwnSyndicateDeadlineSweep(): Promise<number> {
  const candidates = await db.query<{ id: string }>(
    `
      SELECT id
      FROM coown_syndicates
      WHERE status = 'open'
        AND (
          (funded_at IS NULL AND funding_deadline IS NOT NULL AND funding_deadline <= NOW())
          OR (funded_at IS NOT NULL AND execution_deadline IS NOT NULL AND execution_deadline <= NOW())
        )
      ORDER BY COALESCE(execution_deadline, funding_deadline) ASC
      LIMIT 50
    `
  );

  let dissolved = 0;
  for (const candidate of candidates.rows) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const syndicate = await loadSyndicateRow(client, candidate.id, { forUpdate: true });
      if (!syndicate || syndicate.status !== 'open') {
        await client.query('ROLLBACK');
        continue;
      }
      // Re-verify expiry in DB time — the candidate list was read outside
      // this transaction and a concurrent execute/dissolve may have moved
      // the pool since.
      const stillExpired = await client.query<{ id: string }>(
        `
          SELECT id FROM coown_syndicates
          WHERE id = $1 AND status = 'open'
            AND (
              (funded_at IS NULL AND funding_deadline IS NOT NULL AND funding_deadline <= NOW())
              OR (funded_at IS NOT NULL AND execution_deadline IS NOT NULL AND execution_deadline <= NOW())
            )
        `,
        [candidate.id]
      );
      if (stillExpired.rows.length === 0) {
        await client.query('ROLLBACK');
        continue;
      }
      const members = (await loadMembers(client, [candidate.id])).get(candidate.id) ?? [];
      const result = await dissolveSyndicatePool(client, {
        syndicate,
        members,
        reason: 'deadline',
        actorUserId: null,
      });
      await client.query('COMMIT');
      dissolved += 1;
      app.log.info(
        { syndicateId: candidate.id, refundedMembers: result.refundedMembers, refundedUnits: result.refundedUnits },
        'Co-Own syndicate dissolved at deadline — commitments refunded'
      );
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      app.log.error({ err: error, syndicateId: candidate.id }, 'Co-Own syndicate deadline dissolve failed');
    } finally {
      client.release();
    }
  }
  return dissolved;
}

// Same in-process scheduler posture as the recurring-order sweep in
// coOwn.ts: a 60s interval + one startup tick, unref'd so it never holds
// the process open. Runs wherever the routes register (the API process).
function startCoOwnSyndicateDeadlineScheduler(): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runCoOwnSyndicateDeadlineSweep();
    } catch (error) {
      app.log.error({ err: error }, 'Co-Own syndicate deadline sweep failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 60_000);
  timer.unref?.();
  const startup = setTimeout(() => void tick(), 15_000);
  startup.unref?.();
  return () => {
    clearInterval(timer);
    clearTimeout(startup);
  };
}

startCoOwnSyndicateDeadlineScheduler();

};
