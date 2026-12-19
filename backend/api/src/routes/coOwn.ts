import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import type { Redis } from 'ioredis';
import crypto from 'node:crypto';
import { z } from 'zod';
import { parseCoOwnAssetRead } from '../../../../packages/contracts/coown.js';
import type { AuthRole, AuthenticatedUser } from '../lib/auth.js';
import { COOWN_POLICY, COMMERCE_POLICY_VERSION } from '../lib/commercePolicies.js';
import { formatGbp } from '../lib/moneyFormat.js';
import { startCoOwnRecurringOrderScheduler } from '../lib/coOwnRecurringScheduler.js';
import { loadCoOwnPriceHistory, loadCoOwnWindowMetricsPage } from '../lib/coOwnWindowMetrics.js';
import { evaluateProtectionCap } from '../lib/coOwnProtection.js';
import { estimateCoOwnFills, isValidCoOwnReferencePrice } from '../lib/coOwnPreviewEstimate.js';
import { publishRealtimeEvent } from '../lib/realtime.js';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import { evaluateRisk } from '../lib/riskDecision.js';
import {
  createAmlAlert,
  evaluateAmlRisk,
  evaluateMarketEligibility,
  evaluateWalletCapability,
} from '../lib/compliance.js';
import {
  lockCoOwnWalletsForUsers,
} from '../lib/coOwnSettlement.js';
import {
  evaluateCoOwnTradingPolicy,
} from '../lib/coOwnEligibility.js';
import {
  applyCoOwnTransfer,
  getCoOwnHoldingForUpdate,
} from '../lib/coOwnTransfer.js';
import {
  computeCoOwnSettlementUnits,
  resolveCoOwnSettlementRateContext,
  type CoOwnSettlementRateContext,
} from '../lib/pricingEngine.js';
import {
  COOWN_CLAIM_PROVENANCE,
  appraisalAgeDays,
  isAppraisalValuedAtUsable,
  resolveAuthenticityProjection,
  resolveClaimProvenance,
} from '../lib/coOwnClaimProvenance.js';

// ── Local types ──

interface ApiError extends Error {
  code: string;
  details?: Record<string, unknown>;
  statusCode?: number;
}

type DbQueryable = Pick<PoolClient, 'query'>;

type LedgerOwnerType = 'platform' | 'user';

type LedgerAccountCode =
  | 'escrow_liability'
  | 'platform_revenue'
  | 'platform_operating'
  | 'seller_payable'
  | 'buyer_spend'
  | 'withdrawal_pending'
  | 'withdrawable_balance'
  | 'ize_wallet'
  | 'ize_pending_redemption'
  | 'ize_outstanding'
  | 'ize_fiat_received'
  | 'reserve_hold'
  | 'provider_cash_clearing'
  | 'revenue_fx';

type CoOwnOrderStatus = 'open' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected';
// Protected market orders are executable market instructions with a
// caller-supplied worst-price guard. Preserve that type through persistence
// and history responses so the client does not relabel a protected order as
// an uncapped market order.
type CoOwnOrderType = 'market' | 'limit' | 'protected_market';

// ── Constants ──

const CO_OWN_TRADE_FEE_RATE = 0.01;
const CO_OWN_ELIGIBILITY_TTL_MS = 5 * 60_000; // 5 minutes
const CO_OWN_RESERVATION_TTL_MS = 60_000; // 60 seconds

// ── Asset lifecycle projection helpers ──
// Computed (non-persisted) fields that separate offering status from
// secondary-market status. These are additive to the existing `isOpen` flag,
// which is retained for backward compatibility. No schema changes are
// required — both fields are derived from existing columns and runtime state.

type CoOwnOfferingStatus = 'offering' | 'allocated' | 'failed' | 'closed';

function computeOfferingStatus(isOpen: boolean, availableUnits: number): CoOwnOfferingStatus {
  if (isOpen && availableUnits > 0) return 'offering';
  if (isOpen && availableUnits === 0) return 'allocated';
  if (!isOpen && availableUnits > 0) return 'failed';
  return 'closed'; // !isOpen && availableUnits === 0
}

type CoOwnMarketStatus = 'pre_market' | 'trading' | 'paused' | 'closed';

function computeMarketStatus(
  offeringStatus: CoOwnOfferingStatus,
  hasExitAction: boolean,
  isReconciliationHalted: boolean
): CoOwnMarketStatus {
  // An exited asset is terminally closed regardless of other state.
  if (hasExitAction) return 'closed';
  // An active 1ZE reconciliation pause suspends secondary trading.
  if (isReconciliationHalted) return 'paused';
  // A failed offering is closed before allocation completes. It has no
  // executable primary or secondary market and must not be advertised as
  // pre-market to clients.
  if (offeringStatus === 'failed') return 'paused';
  // Allocation ending is not the same as an operator-closed asset. New
  // allocations remain open for secondary trading; an explicitly closed
  // asset is terminal until a separate lifecycle transition reopens it.
  if (offeringStatus === 'allocated') return 'trading';
  if (offeringStatus === 'closed') return 'closed';
  // 'offering' is still allocating primary units; the secondary market is not
  // active until allocation closes.
  return 'pre_market';
}

// ── Capability policy ──
// B10: One consistent lifecycle/capability policy across list, detail, preview,
// and command endpoints. The policy maps the computed market status to the set
// of capabilities a client may attempt. Command endpoints must reject with a
// clear error message when a capability is not available in the current state.
//
// Capability semantics:
//   buy          — place a buy order (preview + place)
//   sell         — place a sell order (preview + place)
//   cancel       — cancel an open/partially_filled resting order
//   buyoutAccept — accept a buyout offer (intentionally allowed during exit)
//   vote         — cast a governance vote
//
// Policy matrix:
//   pre_market: buy=true,  sell=false, cancel=true,  buyoutAccept=false, vote=true
//   trading:    buy=true,  sell=true,  cancel=true,  buyoutAccept=true,  vote=true
//   paused:     buy=false, sell=false, cancel=true,  buyoutAccept=false, vote=true
//   closed:     buy=false, sell=false, cancel=false, buyoutAccept=true,  vote=true
//
// SEP21-FIN-E: 'pre_market' is the offering phase — the SECONDARY market has
// not opened (sell/buyout stay closed: nobody but the issuer pool holds
// units), but a buy IS the primary subscription and must be permitted so a
// normal issuance buy works exactly like the DRIP reinvestment purchase.
// The place route only fills such a buy from the primary available_units
// pool — secondary matching stays gated on marketStatus === 'trading'.

export interface CoOwnCapabilities {
  buy: boolean;
  sell: boolean;
  cancel: boolean;
  buyoutAccept: boolean;
  vote: boolean;
}

function resolveCoOwnCapabilities(marketStatus: CoOwnMarketStatus): CoOwnCapabilities {
  switch (marketStatus) {
    case 'trading':
      return { buy: true, sell: true, cancel: true, buyoutAccept: true, vote: true };
    case 'paused':
      return { buy: false, sell: false, cancel: true, buyoutAccept: false, vote: true };
    case 'closed':
      return { buy: false, sell: false, cancel: false, buyoutAccept: true, vote: true };
    case 'pre_market':
      return { buy: true, sell: false, cancel: true, buyoutAccept: false, vote: true };
    default:
      return { buy: false, sell: false, cancel: false, buyoutAccept: false, vote: true };
  }
}

// Checks whether a specific capability is available for an asset given its
// market status. Returns an error object when the capability is not available,
// or null when it is. Command endpoints use this to enforce the same policy.
function checkCoOwnCapability(
  marketStatus: CoOwnMarketStatus,
  capability: keyof CoOwnCapabilities,
): { code: string; message: string } | null {
  const caps = resolveCoOwnCapabilities(marketStatus);
  if (caps[capability]) {
    return null;
  }
  const reasonMap: Record<keyof CoOwnCapabilities, string> = {
    buy: 'Buying is not available in the current market state',
    sell: 'Selling is not available in the current market state',
    cancel: 'Cancelling orders is not available in the current market state',
    buyoutAccept: 'Accepting buyout offers is not available in the current market state',
    vote: 'Voting is not available in the current market state',
  };
  return {
    code: 'CO_OWN_CAPABILITY_UNAVAILABLE',
    message: reasonMap[capability],
  };
}

// ── Dependency injection ──

type CoOwnRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: { authUser?: AuthenticatedUser }, requestedUserId?: string) => string;
  ensureUserExists: (userId: string) => Promise<void>;
  createApiError: (code: string, message: string, details?: Record<string, unknown>) => ApiError;
  getApiError: (error: unknown) => ApiError | null;
  createRuntimeId: (prefix: string) => string;
  toJsonString: (value: unknown) => string;
  roundTo: (value: number, decimals: number) => number;
  parseQueryBoolean: (value: unknown, fallback?: boolean) => boolean;
  appendComplianceAuditSafe: (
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
  queueUserNotification: (input: {
    userId: string;
    title: string;
    body: string;
    payload?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    eventType?: string;
    actorUserId?: string;
    imageUrl?: string;
    route?: Record<string, unknown>;
    idempotencyKey?: string;
  }) => Promise<string | null>;
  getOnezeMintBurnHaltState: () => Promise<{
    halted: boolean;
    reason?: string;
    reconciliationId?: string | null;
  }>;
  ledgerTablesAvailable: (client: DbQueryable) => Promise<boolean>;
  ensureLedgerAccount: (
    client: DbQueryable,
    ownerType: LedgerOwnerType,
    ownerId: string,
    accountCode: LedgerAccountCode,
    currency?: string
  ) => Promise<number>;
  appendLedgerEntry: (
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
  /** R52 surveillance: advisory risk pipeline deps. Order placement and
   *  cancel emit `coown.order` risk events (velocity, IP reputation,
   *  rule-engine signals) for ops review — advisory only, never blocks. */
  redis?: Redis;
  fraudShadowService?: {
    scoreShadow(input: unknown): Promise<unknown>;
    logScoreComparison(
      eventId: string,
      eventType: string,
      userId: string | null,
      ruleEngineResult: unknown,
      shadowResult: unknown,
      input: unknown,
    ): Promise<void>;
  } | null;
  ipReputationProvider?: import('../lib/riskDecision.js').IpReputationProvider;
};

export const registerCoOwnRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
  ensureUserExists,
  createApiError,
  getApiError,
  createRuntimeId,
  toJsonString,
  roundTo,
  parseQueryBoolean,
  appendComplianceAuditSafe,
  queueUserNotification,
  getOnezeMintBurnHaltState,
  ledgerTablesAvailable,
  ensureLedgerAccount,
  appendLedgerEntry,
  redis,
  fraudShadowService,
  ipReputationProvider,
}: CoOwnRouteDependencies): void => {

// Ledger deps handed to the extracted applyCoOwnTransfer settlement
// primitive (lib/coOwnTransfer.ts) — injected so tests can drive the real
// transfer path against workerRuntime implementations.
const coOwnTransferLedgerDeps = { ledgerTablesAvailable, ensureLedgerAccount, appendLedgerEntry };

// ── Co-Own helper functions (moved from index.ts, co-own only) ──

async function allocateMarketSequence(
  client: DbQueryable,
  assetId: string
): Promise<number> {
  const result = await client.query<{ next_sequence: string }>(
    `
      INSERT INTO coown_market_sequences (asset_id, next_sequence)
      VALUES ($1, 1)
      ON CONFLICT (asset_id)
      DO UPDATE SET next_sequence = coown_market_sequences.next_sequence + 1
      RETURNING next_sequence::text
    `,
    [assetId]
  );
  return Number(result.rows[0].next_sequence);
}

async function getCoOwnReservationIdempotentResponse(
  client: DbQueryable,
  input: {
    assetId: string;
    userId: string;
    idempotencyKey: string;
    requestHash: string;
  }
): Promise<Record<string, unknown> | null> {
  const result = await client.query<{
    request_hash: string;
    response_body: Record<string, unknown>;
  }>(
    `
      SELECT request_hash, response_body
      FROM coown_reservation_idempotency
      WHERE asset_id = $1
        AND user_id = $2
        AND idempotency_key = $3
      LIMIT 1
    `,
    [input.assetId, input.userId, input.idempotencyKey]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  if (row.request_hash !== input.requestHash) {
    throw createApiError(
      'IDEMPOTENCY_KEY_REUSED',
      'Idempotency key was already used with a different reservation payload'
    );
  }

  // A pending claim marker is never committed by the claim flow (the final
  // body is written in the same transaction), but if one is ever observed
  // here, treat it as unclaimed — the in-transaction claim below serializes
  // correctly against it instead of replaying the marker as a response.
  if (
    row.response_body
    && typeof row.response_body === 'object'
    && row.response_body[COOWN_RESERVATION_CLAIM_FIELD] === COOWN_RESERVATION_CLAIM_PENDING
  ) {
    return null;
  }

  return row.response_body;
}

// ─── Claim-before-mutate reservation idempotency ────────────────────────────
// Mirrors claimWalletIdempotencyKey/completeWalletIdempotencyClaim in
// lib/walletMoneyPath.ts. The reserve route's pre-transaction read is only a
// fast path: two concurrent same-key requests can both miss it, and the
// losing transaction's stale-reservation expire UPDATE would then retire the
// winner's fresh 'active' reservation while the stored idempotent response
// still points at it — the first client is left holding a reservationId that
// immediately fails CO_OWN_RESERVATION_INVALID on placement.
//
// Claiming the key inside the transaction (INSERT ... ON CONFLICT DO NOTHING
// with a pending marker) serializes same-key requests on the unique index:
// the loser blocks until the winner commits, then replays the stored response
// WITHOUT reaching the expire UPDATE — the winner's reservation stays active.
//
// coown_reservation_idempotency has no status column; the pending marker
// lives inside the JSONB response_body and is never committed (the final
// payload is written in the same transaction).

const COOWN_RESERVATION_CLAIM_FIELD = '__coownReservationClaim';
const COOWN_RESERVATION_CLAIM_PENDING = 'in_progress';

type CoOwnReservationClaimResult =
  | { status: 'claimed' }
  | { status: 'replay'; responseBody: Record<string, unknown> }
  | { status: 'in_progress' };

async function claimCoOwnReservationIdempotencyKey(
  client: DbQueryable,
  input: {
    assetId: string;
    userId: string;
    idempotencyKey: string;
    requestHash: string;
  }
): Promise<CoOwnReservationClaimResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const claim = await client.query<{ id: string }>(
      `
        INSERT INTO coown_reservation_idempotency (
          idempotency_key,
          asset_id,
          user_id,
          request_hash,
          response_status,
          response_body
        )
        VALUES ($1, $2, $3, $4, 0, $5::jsonb)
        ON CONFLICT (asset_id, user_id, idempotency_key)
        DO NOTHING
        RETURNING id
      `,
      [
        input.idempotencyKey,
        input.assetId,
        input.userId,
        input.requestHash,
        toJsonString({ [COOWN_RESERVATION_CLAIM_FIELD]: COOWN_RESERVATION_CLAIM_PENDING }),
      ]
    );

    if (claim.rows[0]) {
      return { status: 'claimed' };
    }

    const existing = await client.query<{
      request_hash: string;
      response_body: Record<string, unknown>;
    }>(
      `
        SELECT request_hash, response_body
        FROM coown_reservation_idempotency
        WHERE asset_id = $1
          AND user_id = $2
          AND idempotency_key = $3
        LIMIT 1
        FOR UPDATE
      `,
      [input.assetId, input.userId, input.idempotencyKey]
    );

    const row = existing.rows[0];
    if (!row) {
      // Conflicting in-flight claim aborted between our insert attempt and
      // the read — loop once to retry the claim.
      continue;
    }

    if (row.request_hash !== input.requestHash) {
      throw createApiError(
        'IDEMPOTENCY_KEY_REUSED',
        'Idempotency key was already used with a different reservation payload'
      );
    }

    const body = row.response_body;
    if (
      body
      && typeof body === 'object'
      && body[COOWN_RESERVATION_CLAIM_FIELD] === COOWN_RESERVATION_CLAIM_PENDING
    ) {
      return { status: 'in_progress' };
    }

    return { status: 'replay', responseBody: body };
  }

  throw createApiError(
    'IDEMPOTENCY_CLAIM_FAILED',
    'Unable to claim idempotency key for this reservation',
    { assetId: input.assetId }
  );
}

async function completeCoOwnReservationIdempotencyClaim(
  client: DbQueryable,
  input: {
    assetId: string;
    userId: string;
    idempotencyKey: string;
    requestHash: string;
    responseStatus: number;
    responseBody: Record<string, unknown>;
  }
): Promise<void> {
  const result = await client.query(
    `
      UPDATE coown_reservation_idempotency
      SET response_status = $5, response_body = $6::jsonb
      WHERE asset_id = $1
        AND user_id = $2
        AND idempotency_key = $3
        AND request_hash = $4
    `,
    [
      input.assetId,
      input.userId,
      input.idempotencyKey,
      input.requestHash,
      input.responseStatus,
      toJsonString(input.responseBody),
    ]
  );

  if (!result.rowCount) {
    throw createApiError(
      'IDEMPOTENCY_CLAIM_LOST',
      'Reservation idempotency claim row is missing — refusing to commit an unrecorded mutation',
      { assetId: input.assetId }
    );
  }
}

function hashCoOwnReservationPayload(payload: {
  side: string;
  units: number;
  orderType: string;
  limitPriceGbp?: number | null;
  maxPriceGbp?: number | null;
  minPriceGbp?: number | null;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({
      side: payload.side,
      units: payload.units,
      orderType: payload.orderType,
      limitPriceGbp: payload.limitPriceGbp ?? null,
      maxPriceGbp: payload.maxPriceGbp ?? null,
      minPriceGbp: payload.minPriceGbp ?? null,
    }))
    .digest('hex');
}

function stableJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableJsonValue);
  if (value == null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, nested]) => [key, stableJsonValue(nested)])
  );
}

async function getCoOwnOrderIdempotentResponse(
  client: DbQueryable,
  input: {
    assetId: string;
    userId: string;
    idempotencyKey: string;
    requestHash: string;
  }
): Promise<Record<string, unknown> | null> {
  const result = await client.query<{
    request_hash: string;
    response_body: Record<string, unknown>;
  }>(
    `
      SELECT request_hash, response_body
      FROM coown_order_idempotency
      WHERE asset_id = $1
        AND user_id = $2
        AND idempotency_key = $3
      LIMIT 1
    `,
    [input.assetId, input.userId, input.idempotencyKey]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  if (row.request_hash !== input.requestHash) {
    throw createApiError(
      'IDEMPOTENCY_KEY_REUSED',
      'Idempotency key was already used with a different order payload'
    );
  }

  return row.response_body;
}

async function saveCoOwnOrderIdempotentResponse(
  client: DbQueryable,
  input: {
    assetId: string;
    userId: string;
    idempotencyKey: string;
    requestHash: string;
    responseStatus: number;
    responseBody: Record<string, unknown>;
  }
): Promise<void> {
  await client.query(
    `
      INSERT INTO coown_order_idempotency (
        idempotency_key, asset_id, user_id, request_hash,
        response_status, response_body
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb)
      ON CONFLICT (asset_id, user_id, idempotency_key)
      DO NOTHING
    `,
    [
      input.idempotencyKey,
      input.assetId,
      input.userId,
      input.requestHash,
      input.responseStatus,
      toJsonString(input.responseBody),
    ]
  );
}

function hashCoOwnOrderPayload(payload: {
  side: string;
  units: number;
  orderType: string;
  limitPriceGbp?: number | null;
  maxPriceGbp?: number | null;
  minPriceGbp?: number | null;
  reservationId?: string | null;
  timeInForce?: string | null;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({
      side: payload.side,
      units: payload.units,
      orderType: payload.orderType,
      limitPriceGbp: payload.limitPriceGbp ?? null,
      maxPriceGbp: payload.maxPriceGbp ?? null,
      minPriceGbp: payload.minPriceGbp ?? null,
      reservationId: payload.reservationId ?? null,
      timeInForce: payload.timeInForce ?? null,
    }))
    .digest('hex');
}

async function recalcCoOwnHolders(client: PoolClient, assetId: string): Promise<number> {
  const result = await client.query<{ count: string }>(
    `
      SELECT COUNT(*)::text AS count
      FROM coOwn_holdings
      WHERE asset_id = $1
        AND units_owned > 0
    `,
    [assetId]
  );

  return Number(result.rows[0]?.count ?? '0');
}

// Exit lifecycle enforcement: an active exit corporate action (announced or
// executing) terminally closes the secondary market. Mutating trade handlers
// must reject with 423 when this returns true, even if `is_open` is still true.
// The buyout accept handler is intentionally exempt — holders must be able to
// accept buyout offers during exit proceedings.
async function hasActiveExitAction(assetId: string): Promise<boolean> {
  const result = await db.query<{ exists: number }>(
    `
      SELECT 1 FROM coown_corporate_actions
      WHERE asset_id = $1
        AND action_type = 'exit'
        AND status IN ('announced', 'executing')
      LIMIT 1
    `,
    [assetId]
  );
  return result.rows.length > 0;
}

// B10: Resolves the market status for a single asset. This is the shared guard
// used by preview, place, cancel, and buyout-accept handlers so they all apply
// the same lifecycle policy. Uses the same exit-action check as
// hasActiveExitAction (announced/executing only) so cancelled or completed exits
// do not terminally close the market in command endpoints.
async function resolveCoOwnMarketStatus(
  client: { query: <T = any>(text: string, values?: any[]) => Promise<{ rows: T[]; rowCount?: number }> },
  assetId: string,
): Promise<{
  marketStatus: CoOwnMarketStatus;
  isOpen: boolean;
  lockupEndsAt: string | null;
  /** True while the contractual lockup window is still in force. */
  lockupActive: boolean;
  /** Remaining primary issuance pool — drives the lockup buy gate. */
  availableUnits: number;
}> {
  // FIN-07: the contractual lockup (lockup_end_date, else created_at +
  // lockup_months) is read here in the shared guard — it was previously only
  // serialized to clients and never enforced on execution paths.
  const assetResult = await client.query<{
    is_open: boolean;
    available_units: number;
    effective_lockup_end: string | Date | null;
  }>(
    `SELECT is_open, available_units,
            COALESCE(lockup_end_date, created_at + (lockup_months * INTERVAL '1 month')) AS effective_lockup_end
     FROM coOwn_assets WHERE id = $1 LIMIT 1`,
    [assetId],
  );
  const asset = assetResult.rows[0];
  if (!asset) {
    return {
      marketStatus: 'closed',
      isOpen: false,
      lockupEndsAt: null,
      lockupActive: false,
      availableUnits: 0,
    };
  }

  const exitResult = await client.query<{ status: string }>(
    `SELECT status FROM coown_corporate_actions
     WHERE asset_id = $1 AND action_type = 'exit'
       AND status IN ('announced', 'executing')
     LIMIT 1`,
    [assetId],
  );
  const hasActiveExit = exitResult.rows.length > 0;

  const haltState = await getOnezeMintBurnHaltState();
  const offeringStatus = computeOfferingStatus(asset.is_open, asset.available_units);
  let marketStatus = computeMarketStatus(offeringStatus, hasActiveExit, haltState.halted);

  const rawLockupEnd = asset.effective_lockup_end;
  const lockupEndsAt = rawLockupEnd == null ? null : new Date(rawLockupEnd).toISOString();
  const lockupActive = lockupEndsAt !== null && Date.parse(lockupEndsAt) > Date.now();
  // A live lockup suspends SECONDARY resale — the market reads 'paused' so
  // sell/buyoutAccept capabilities close while cancel stays available
  // (cancelling a resting order is not a transfer). Primary-pool buys during
  // an active offering ('pre_market') are governed by the kind-aware lockup
  // gate in the command endpoints, not this fold. A terminally closed market
  // stays closed.
  if (lockupActive && marketStatus === 'trading') {
    marketStatus = 'paused';
  }

  return {
    marketStatus,
    isOpen: asset.is_open,
    lockupEndsAt,
    lockupActive,
    availableUnits: asset.available_units,
  };
}

// FIN-07: distinct lockup rejection for command endpoints. While the shared
// capability check reports 'paused' generically, trade/transfer entries name
// the lockup so the caller knows exactly why — and when — the market reopens.
function coOwnLockupCapabilityError(
  lockupEndsAt: string | null
): { code: string; message: string } | null {
  if (!lockupEndsAt || Date.parse(lockupEndsAt) <= Date.now()) {
    return null;
  }
  return {
    code: 'CO_OWN_LOCKUP_ACTIVE',
    message: `This asset is in its lockup period until ${lockupEndsAt} — secondary trading and transfers are not permitted yet`,
  };
}

// ── Co-Own route handlers ──

/* ── Co-Own Price Alerts ── */

// GET /co-own/price-alerts — list user's Co-Own price alerts
app.get('/co-own/price-alerts', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    id: string;
    asset_id: string;
    condition: string;
    target_price_gbp_minor: string | number;
    active: boolean;
    triggered_at: string | null;
    created_at: string;
  }>(
    `SELECT id, asset_id, condition, target_price_gbp_minor, active, triggered_at, created_at
     FROM coown_price_alerts WHERE user_id = $1 ORDER BY created_at DESC`,
    [request.authUser.userId]
  );

  return {
    ok: true,
    alerts: result.rows.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      condition: row.condition,
      targetPriceGbpMinor: Number(row.target_price_gbp_minor),
      active: row.active,
      triggeredAt: row.triggered_at,
      createdAt: row.created_at,
    })),
  };
});

// POST /co-own/price-alerts — create a Co-Own price alert
app.post('/co-own/price-alerts', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    assetId: z.string().min(2).max(128),
    condition: z.enum(['above', 'below']),
    targetPriceGbpMinor: z.number().int().positive(),
  });

  const { assetId, condition, targetPriceGbpMinor } = bodySchema.parse(request.body ?? {});

  const result = await db.query<{
    id: string;
    created_at: string;
  }>(
    `INSERT INTO coown_price_alerts (user_id, asset_id, condition, target_price_gbp_minor)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, asset_id, condition, target_price_gbp_minor) WHERE active = TRUE
     DO UPDATE SET active = TRUE, updated_at = NOW()
     RETURNING id, created_at`,
    [request.authUser.userId, assetId, condition, targetPriceGbpMinor]
  );

  reply.code(201);
  return {
    ok: true,
    alert: {
      id: result.rows[0].id,
      assetId,
      condition,
      targetPriceGbpMinor,
      active: true,
      createdAt: result.rows[0].created_at,
    },
  };
});

// DELETE /co-own/price-alerts/:id — delete a Co-Own price alert
app.delete('/co-own/price-alerts/:id', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const paramsSchema = z.object({ id: z.string().min(1) });
  const { id } = paramsSchema.parse(request.params);

  await db.query(
    `DELETE FROM coown_price_alerts WHERE id = $1 AND user_id = $2`,
    [id, request.authUser.userId]
  );

  return { ok: true };
});

// PATCH /co-own/price-alerts/:id — toggle active state of a Co-Own price alert
app.patch('/co-own/price-alerts/:id', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const paramsSchema = z.object({ id: z.string().min(1) });
  const { id } = paramsSchema.parse(request.params);

  const bodySchema = z.object({
    active: z.boolean(),
  });
  const { active } = bodySchema.parse(request.body ?? {});

  const result = await db.query<{
    id: string;
    asset_id: string;
    condition: string;
    target_price_gbp_minor: string | number;
    active: boolean;
    triggered_at: string | null;
    activation_seq: number;
    created_at: string;
  }>(
    // Re-activation re-arms the alert: triggered_at must clear or the
    // evaluator (which only scans triggered_at IS NULL) would never look
    // at the alert again — a silent dead toggle.
    //
    // SEP20-FIN-12: re-arming also advances activation_seq so the next
    // trigger produces a NEW outbox event + notification instead of
    // colliding with the previous activation's deduplication keys.
    `UPDATE coown_price_alerts
     SET active = $3,
         triggered_at = CASE WHEN $3 THEN NULL ELSE triggered_at END,
         activation_seq = CASE
           WHEN $3 AND triggered_at IS NOT NULL THEN activation_seq + 1
           ELSE activation_seq
         END,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING id, asset_id, condition, target_price_gbp_minor, active, triggered_at, activation_seq, created_at`,
    [id, request.authUser.userId, active]
  );

  if (result.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'Alert not found' };
  }

  const row = result.rows[0];
  return {
    ok: true,
    alert: {
      id: row.id,
      assetId: row.asset_id,
      condition: row.condition,
      targetPriceGbpMinor: Number(row.target_price_gbp_minor),
      active: row.active,
      triggeredAt: row.triggered_at,
      activationSeq: row.activation_seq,
      createdAt: row.created_at,
    },
  };
});

/* ── Co-Own Distributions ── */

// GET /co-own/distributions — list distributions.
//
// coown_distributions rows are per-recipient (each row is one holder's
// payment), so the listing is identity-scoped:
//   • Authenticated callers receive only their own distributions, optionally
//     filtered by assetId, cursor-paginated on (created_at, id).
//   • Anonymous callers receive per-asset aggregate facts only (total
//     distributed, distribution count, latest per-unit rate, latest
//     distribution date). recipient_user_id and individual amounts are never
//     exposed on the public path.
app.get('/co-own/distributions', async (request, reply) => {
  const querySchema = z.object({
    assetId: z.string().min(2).max(128).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().optional(),
  });
  const query = querySchema.parse(request.query);

  const authUserId = request.authUser?.userId;

  if (authUserId) {
    // Cursor is base64-encoded "createdAt|id" (same scheme as /feed/discover)
    // so pagination stays stable when distributions share a created_at
    // (NOW() is transaction-scoped, so batched inserts share timestamps).
    // created_at::text preserves microsecond precision across the round-trip.
    let cursorCreatedAt: string | null = null;
    let cursorId: string | null = null;
    if (query.cursor) {
      try {
        const decoded = Buffer.from(query.cursor, 'base64').toString('utf-8');
        const parts = decoded.split('|');
        if (parts.length === 2) {
          [cursorCreatedAt, cursorId] = parts;
        }
      } catch {
        // Invalid cursor — treat as first page
      }
    }

    const result = await db.query<{
      id: string;
      asset_id: string;
      amount_gbp_minor: string | number;
      units_at_record: string | number;
      per_unit_gbp_minor: string | number;
      distribution_type: string;
      status: string;
      reference: string | null;
      created_at: string;
      created_at_text: string;
      settled_at: string | null;
      projected_payable_date: Date | null;
      record_date: Date | null;
      ex_date: Date | null;
    }>(
      `SELECT id, asset_id, amount_gbp_minor, units_at_record, per_unit_gbp_minor,
              distribution_type, status, reference, created_at,
              created_at::text AS created_at_text, settled_at,
              projected_payable_date, record_date, ex_date
       FROM coown_distributions
       WHERE recipient_user_id = $1
         AND ($2::text IS NULL OR asset_id = $2)
         AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::text))
       ORDER BY created_at DESC, id DESC
       LIMIT $5`,
      [authUserId, query.assetId ?? null, cursorCreatedAt, cursorId, query.limit + 1]
    );

    // Fetch one extra row so "exactly limit rows remain" is distinguishable
    // from "limit rows and more remain" — no empty final page.
    const hasMore = result.rows.length > query.limit;
    const pageRows = hasMore ? result.rows.slice(0, query.limit) : result.rows;
    const lastRow = pageRows[pageRows.length - 1];

    return {
      ok: true,
      scope: 'user',
      items: pageRows.map((row) => ({
        id: row.id,
        assetId: row.asset_id,
        amountGbpMinor: Number(row.amount_gbp_minor),
        unitsAtRecord: Number(row.units_at_record),
        perUnitGbpMinor: Number(row.per_unit_gbp_minor),
        distributionType: row.distribution_type,
        status: row.status,
        reference: row.reference,
        createdAt: row.created_at,
        settledAt: row.settled_at,
        projectedPayableDate: row.projected_payable_date ? row.projected_payable_date.toISOString() : null,
        recordDate: row.record_date ? row.record_date.toISOString() : null,
        exDate: row.ex_date ? row.ex_date.toISOString() : null,
      })),
      nextCursor: hasMore && lastRow
        ? Buffer.from(`${lastRow.created_at_text}|${lastRow.id}`).toString('base64')
        : null,
    };
  }

  // Anonymous callers get per-asset aggregates only — never per-recipient rows.
  // An explicit assetId must reference a real asset; unknown IDs are a 404,
  // not a silent empty aggregate.
  if (query.assetId) {
    const assetExists = await db.query<{ exists: number }>(
      `SELECT 1 FROM coOwn_assets WHERE id = $1 LIMIT 1`,
      [query.assetId]
    );
    if (assetExists.rows.length === 0) {
      reply.code(404);
      return { ok: false, error: 'Co-Own asset not found' };
    }
  }

  const aggregateResult = await db.query<{
    asset_id: string;
    total_distributed_gbp_minor: string | number;
    distribution_count: string | number;
    latest_per_unit_gbp_minor: string | number | null;
    latest_distribution_at: string | null;
  }>(
    `SELECT asset_id,
            COALESCE(SUM(amount_gbp_minor), 0)::bigint AS total_distributed_gbp_minor,
            COUNT(*)::int AS distribution_count,
            (array_agg(per_unit_gbp_minor ORDER BY created_at DESC, id DESC))[1] AS latest_per_unit_gbp_minor,
            MAX(created_at) AS latest_distribution_at
     FROM coown_distributions
     WHERE ($1::text IS NULL OR asset_id = $1)
     GROUP BY asset_id
     ORDER BY MAX(created_at) DESC, asset_id ASC
     LIMIT $2`,
    [query.assetId ?? null, query.limit]
  );

  return {
    ok: true,
    scope: 'asset_aggregates',
    items: [],
    nextCursor: null,
    aggregates: aggregateResult.rows.map((row) => ({
      assetId: row.asset_id,
      totalDistributedGbpMinor: Number(row.total_distributed_gbp_minor),
      distributionCount: Number(row.distribution_count),
      latestPerUnitGbpMinor: row.latest_per_unit_gbp_minor == null ? null : Number(row.latest_per_unit_gbp_minor),
      latestDistributionAt: row.latest_distribution_at,
    })),
  };
});

/* ── Co-Own Price History (OHLCV) ── */

// GET /co-own/assets/:assetId/price-history — aggregated OHLCV candles
app.get('/co-own/assets/:assetId/price-history', async (request, reply) => {
  const { assetId } = z.object({ assetId: z.string().min(2).max(128) }).parse(request.params);
  const { interval, limit, from, to } = z.object({
    interval: z.enum(['1h', '4h', '1d', '1w']).default('1d'),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
  }).parse(request.query);

  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;
  if (fromDate && toDate && fromDate > toDate) {
    return reply.code(400).send({ ok: false, error: 'Invalid date range: from must precede to' });
  }

  const candles = await loadCoOwnPriceHistory(db, assetId, interval, limit, fromDate, toDate);
  return { ok: true, interval, candles };
});

/* ── Co-Own Corporate Actions (public market data) ── */

interface CoOwnCorporateActionRow {
  id: string;
  asset_id: string;
  action_type: string;
  title: string;
  description: string | null;
  per_unit_value_gbp_minor: string | number | null;
  total_value_gbp_minor: string | number | null;
  record_date: string | null;
  ex_date: string | null;
  payable_date: string | null;
  quorum_units: string | number | null;
  pass_threshold_pct: string | number | null;
  voting_deadline: Date | null;
  status: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

// DB row → public payload. Corporate actions are public market information;
// the table carries every column the client contract expects (title is
// NOT NULL in migration 103), so the mapping is a direct snake→camel pass.
function toCorporateActionPayload(row: CoOwnCorporateActionRow) {
  return {
    id: row.id,
    assetId: row.asset_id,
    actionType: row.action_type,
    title: row.title,
    description: row.description,
    perUnitValueGbpMinor: row.per_unit_value_gbp_minor == null ? null : Number(row.per_unit_value_gbp_minor),
    totalValueGbpMinor: row.total_value_gbp_minor == null ? null : Number(row.total_value_gbp_minor),
    recordDate: row.record_date,
    exDate: row.ex_date,
    payableDate: row.payable_date,
    quorumUnits: row.quorum_units != null ? Number(row.quorum_units) : null,
    passThresholdPct: row.pass_threshold_pct != null ? Number(row.pass_threshold_pct) : null,
    votingDeadline: row.voting_deadline ? row.voting_deadline.toISOString() : null,
    status: row.status,
    metadata: row.metadata ?? null,
    createdAt: row.created_at,
  };
}

// GET /co-own/corporate-actions — list corporate actions across assets
app.get('/co-own/corporate-actions', async (request) => {
  const querySchema = z.object({
    assetId: z.string().min(2).max(128).optional(),
    type: z.string().trim().min(1).max(64).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  });
  const { assetId, type, limit } = querySchema.parse(request.query);

  const result = await db.query<CoOwnCorporateActionRow>(
    `SELECT id, asset_id, action_type, title, description,
            per_unit_value_gbp_minor, total_value_gbp_minor,
            record_date, ex_date, payable_date,
            quorum_units, pass_threshold_pct, voting_deadline,
            status, metadata, created_at
     FROM coown_corporate_actions
     WHERE ($1::text IS NULL OR asset_id = $1)
       AND ($2::text IS NULL OR action_type = $2)
     ORDER BY created_at DESC
     LIMIT $3`,
    [assetId ?? null, type ?? null, limit]
  );

  return { ok: true, items: result.rows.map(toCorporateActionPayload) };
});

// GET /co-own/assets/:assetId/corporate-actions — corporate actions for one asset
app.get('/co-own/assets/:assetId/corporate-actions', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2).max(128) });
  const { assetId } = paramsSchema.parse(request.params);

  const querySchema = z.object({
    type: z.string().trim().min(1).max(64).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  });
  const { type, limit } = querySchema.parse(request.query);

  const assetExists = await db.query('SELECT id FROM coOwn_assets WHERE id = $1 LIMIT 1', [assetId]);
  if (!assetExists.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found' };
  }

  const result = await db.query<CoOwnCorporateActionRow>(
    `SELECT id, asset_id, action_type, title, description,
            per_unit_value_gbp_minor, total_value_gbp_minor,
            record_date, ex_date, payable_date,
            quorum_units, pass_threshold_pct, voting_deadline,
            status, metadata, created_at
     FROM coown_corporate_actions
     WHERE asset_id = $1
       AND ($2::text IS NULL OR action_type = $2)
     ORDER BY created_at DESC
     LIMIT $3`,
    [assetId, type ?? null, limit]
  );

  return { ok: true, items: result.rows.map(toCorporateActionPayload) };
});

/* ── Co-Own Governance Voting ── */

// GET /co-own/corporate-actions/:actionId/votes — list votes for a governance action
app.get('/co-own/corporate-actions/:actionId/votes', async (request) => {
  const paramsSchema = z.object({ actionId: z.string().min(2).max(128) });
  const { actionId } = paramsSchema.parse(request.params);

  const result = await db.query<{
    vote: string;
    voting_power_units: string | number;
    count: string | number;
    total_power: string | number;
  }>(
    `SELECT vote, SUM(voting_power_units)::bigint AS voting_power_units,
            COUNT(*)::int AS count,
            SUM(SUM(voting_power_units)) OVER ()::bigint AS total_power
     FROM coown_governance_votes
     WHERE corporate_action_id = $1
     GROUP BY vote
     ORDER BY vote`,
    [actionId]
  );

  const summary = result.rows.map((row) => ({
    vote: row.vote,
    votingPowerUnits: Number(row.voting_power_units),
    voteCount: Number(row.count),
  }));

  const totalPower = result.rows.length > 0 ? Number(result.rows[0].total_power) : 0;

  // Check if the current user has voted
  const authUserId = request.authUser?.userId;
  let myVote: string | null = null;
  if (authUserId) {
    const myVoteResult = await db.query<{ vote: string }>(
      `SELECT vote FROM coown_governance_votes WHERE corporate_action_id = $1 AND user_id = $2`,
      [actionId, authUserId]
    );
    if (myVoteResult.rows.length > 0) myVote = myVoteResult.rows[0].vote;
  }

  // U48: Return server-authoritative voting eligibility so the frontend can
  // gate the voting form and show a reason when ineligible. Mirrors the
  // eligibility logic in the POST /vote handler: status must be 'open', the
  // record date must not be in the future, and the user must hold units
  // (current holdings, or record-date reconstructed holdings when a record
  // date is set and has passed).
  let eligibility: {
    eligible: boolean;
    reason: string;
    votingPowerUnits: number;
    recordDate: string | null;
    status: string;
  } | undefined;

  const actionResult = await db.query<{
    status: string;
    action_type: string;
    asset_id: string;
    record_date: string | null;
    voting_deadline: string | null;
  }>(
    `SELECT status, action_type, asset_id, record_date, voting_deadline
     FROM coown_corporate_actions
     WHERE id = $1`,
    [actionId]
  );

  const action = actionResult.rows[0];
  if (action) {
    let votingPowerUnits = 0;
    let reason = '';

    if (action.action_type !== 'governance') {
      reason = 'Voting is only available for governance actions';
    } else if (action.status !== 'open') {
      reason = action.status === 'completed'
        ? 'This vote has closed'
        : `Voting is ${action.status}`;
    } else if (action.voting_deadline != null) {
      // Deadline honesty: an 'open' action whose voting_deadline has passed
      // is closed for new votes. The client hides the ballot, but the server
      // must be the authority — a client-side check cannot stop a stale or
      // manipulated client from casting a late vote.
      const deadlineMs = new Date(action.voting_deadline).getTime();
      if (Number.isFinite(deadlineMs) && deadlineMs <= Date.now()) {
        reason = 'The voting deadline has passed';
      } else if (action.record_date != null) {
        const recordDateMs = new Date(action.record_date).getTime();
        if (Number.isFinite(recordDateMs) && recordDateMs > Date.now()) {
          reason = 'Voting opens at the record date';
        }
      }
    } else if (action.record_date != null) {
      const recordDateMs = new Date(action.record_date).getTime();
      if (Number.isFinite(recordDateMs) && recordDateMs > Date.now()) {
        reason = 'Voting opens at the record date';
      }
    }

    // Compute voting power only when no blocking reason so far and the user
    // is authenticated. This mirrors the POST handler's record-date replay.
    if (!reason && authUserId) {
      if (action.record_date != null) {
        const recordDateMs = new Date(action.record_date).getTime();
        if (Number.isFinite(recordDateMs) && recordDateMs <= Date.now()) {
          const historicalResult = await db.query<{ units: string | number }>(
            `SELECT COALESCE(
              SUM(CASE
                WHEN buyer_id = $2 THEN units
                WHEN seller_id = $2 THEN -units
                ELSE 0
              END), 0
            )::bigint AS units
             FROM coown_trades
             WHERE asset_id = $1
               AND (buyer_id = $2 OR seller_id = $2)
               AND created_at <= $3`,
            [action.asset_id, authUserId, action.record_date]
          );
          votingPowerUnits = Number(historicalResult.rows[0]?.units ?? 0);
        } else {
          const holdingsResult = await db.query<{ units: string | number }>(
            `SELECT COALESCE(SUM(units_owned), 0)::bigint AS units
             FROM coown_holdings
             WHERE asset_id = $1 AND user_id = $2`,
            [action.asset_id, authUserId]
          );
          votingPowerUnits = Number(holdingsResult.rows[0]?.units ?? 0);
        }
      } else {
        const holdingsResult = await db.query<{ units: string | number }>(
          `SELECT COALESCE(SUM(units_owned), 0)::bigint AS units
           FROM coown_holdings
           WHERE asset_id = $1 AND user_id = $2`,
          [action.asset_id, authUserId]
        );
        votingPowerUnits = Number(holdingsResult.rows[0]?.units ?? 0);
      }

      if (votingPowerUnits <= 0) {
        reason = 'You must hold units of this asset to vote';
      }
    }

    const eligible = !reason && !!authUserId;
    eligibility = {
      eligible,
      reason,
      votingPowerUnits,
      recordDate: action.record_date,
      status: action.status,
    };
  }

  return {
    ok: true,
    summary,
    totalVotingPower: totalPower,
    myVote,
    eligibility,
  };
});

// POST /co-own/corporate-actions/:actionId/vote — cast a governance vote
app.post('/co-own/corporate-actions/:actionId/vote', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const paramsSchema = z.object({ actionId: z.string().min(2).max(128) });
  const { actionId } = paramsSchema.parse(request.params);

  const bodySchema = z.object({
    assetId: z.string().min(2).max(128),
    vote: z.enum(['for', 'against', 'abstain']),
    rationale: z.string().trim().max(2000).optional(),
  });

  const { assetId, vote, rationale } = bodySchema.parse(request.body ?? {});

  // Verify the corporate action exists, belongs to the submitted asset, is a
  // governance action, and is still open. record_date and voting_deadline are
  // fetched here so we can enforce record-date eligibility and the ballot
  // deadline before reading holdings.
  const actionResult = await db.query<{
    status: string;
    action_type: string;
    asset_id: string;
    record_date: string | null;
    voting_deadline: string | null;
  }>(
    `SELECT status, action_type, asset_id, record_date, voting_deadline
     FROM coown_corporate_actions
     WHERE id = $1`,
    [actionId]
  );

  if (actionResult.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'Corporate action not found' };
  }

  const action = actionResult.rows[0];

  // Bug B: enforce that the action belongs to the asset submitted in the body.
  // Without this check a user could vote on an action for asset A using their
  // holdings in asset B.
  if (action.asset_id !== assetId) {
    reply.code(400);
    return { ok: false, error: 'Corporate action does not belong to this asset' };
  }

  if (action.action_type !== 'governance') {
    reply.code(400);
    return { ok: false, error: 'Voting is only available for governance actions' };
  }

  if (action.status !== 'open') {
    reply.code(400);
    return { ok: false, error: 'Voting has closed for this action' };
  }

  // Deadline honesty: an 'open' action whose voting_deadline has passed is
  // closed for new votes. Nothing auto-transitions the action's status at
  // the deadline, so without this check a vote could be cast indefinitely
  // after the ballot closed — the client's deadlinePassed gate is only a
  // visual affordance, never the enforcement point.
  if (action.voting_deadline != null) {
    const deadlineMs = new Date(action.voting_deadline).getTime();
    if (Number.isFinite(deadlineMs) && deadlineMs <= Date.now()) {
      reply.code(400);
      return { ok: false, error: 'Voting deadline has passed for this action' };
    }
  }

  // B10: Apply the unified capability policy for vote. Vote is available in
  // all market states, but the check is applied for consistency so that a
  // future policy change is enforced everywhere.
  const { marketStatus: voteMarketStatus } = await resolveCoOwnMarketStatus(db, assetId);
  const voteCapabilityError = checkCoOwnCapability(voteMarketStatus, 'vote');
  if (voteCapabilityError) {
    reply.code(423);
    return { ok: false, error: voteCapabilityError.code, message: voteCapabilityError.message };
  }

  // Bug C: record-date eligibility. When a record date is set and is in the
  // future, voting is not yet open. When the record date is in the past,
  // eligibility is based on a holdings snapshot reconstructed at that date by
  // replaying the coown_trades ledger (buyer_id gains units, seller_id loses
  // units) up to and including the record date. When record_date is null,
  // current holdings apply directly.
  if (action.record_date != null) {
    const recordDateMs = new Date(action.record_date).getTime();
    if (Number.isFinite(recordDateMs) && recordDateMs > Date.now()) {
      reply.code(403);
      return { ok: false, error: 'Voting is not yet open' };
    }
  }

  // Verify the user holds units of this asset and compute voting power.
  // The coown_holdings table uses `user_id` (not `holder_user_id`, which
  // belongs to coown_buyout_responses) and `units_owned` (not `units`).
  // The coown_trades table uses `buyer_id`/`seller_id` and `created_at`.
  let votingPower: number;
  if (action.record_date != null) {
    const recordDateMs = new Date(action.record_date).getTime();
    if (Number.isFinite(recordDateMs) && recordDateMs <= Date.now()) {
      // Reconstruct holdings at the record date from the trade ledger.
      // Sum buys (positive) and sells (negative) executed up to and including
      // the record date. This is more accurate than current holdings because
      // it excludes trades that occurred after the record date.
      const historicalResult = await db.query<{ units: string | number }>(
        `SELECT COALESCE(
          SUM(CASE
            WHEN buyer_id = $2 THEN units
            WHEN seller_id = $2 THEN -units
            ELSE 0
          END), 0
        )::bigint AS units
         FROM coown_trades
         WHERE asset_id = $1
           AND (buyer_id = $2 OR seller_id = $2)
           AND created_at <= $3`,
        [assetId, request.authUser.userId, action.record_date]
      );
      votingPower = Number(historicalResult.rows[0]?.units ?? 0);
    } else {
      // Record date is in the future — voting not yet open (already handled
      // above). This branch shouldn't be reached, but use current holdings as
      // a safe fallback.
      const holdingsResult = await db.query<{ units: string | number }>(
        `SELECT COALESCE(SUM(units_owned), 0)::bigint AS units
         FROM coown_holdings
         WHERE asset_id = $1 AND user_id = $2`,
        [assetId, request.authUser.userId]
      );
      votingPower = Number(holdingsResult.rows[0]?.units ?? 0);
    }
  } else {
    // No record date — use current holdings.
    const holdingsResult = await db.query<{ units: string | number }>(
      `SELECT COALESCE(SUM(units_owned), 0)::bigint AS units
       FROM coown_holdings
       WHERE asset_id = $1 AND user_id = $2`,
      [assetId, request.authUser.userId]
    );
    votingPower = Number(holdingsResult.rows[0]?.units ?? 0);
  }

  if (votingPower <= 0) {
    reply.code(403);
    return { ok: false, error: 'You must hold units of this asset to vote' };
  }

  // Upsert the vote (user can change their vote while open)
  const result = await db.query<{ created_at: string }>(
    `INSERT INTO coown_governance_votes (corporate_action_id, user_id, asset_id, vote, voting_power_units, rationale)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (corporate_action_id, user_id)
     DO UPDATE SET vote = $4, voting_power_units = $5, rationale = $6, created_at = NOW()
     RETURNING created_at`,
    [actionId, request.authUser.userId, assetId, vote, votingPower, rationale ?? null]
  );

  return {
    ok: true,
    vote: {
      actionId,
      vote,
      votingPowerUnits: votingPower,
      createdAt: result.rows[0].created_at,
    },
  };
});

/* ── Co-Own DRIP ── */

// GET /co-own/drip/enrollments — list user's DRIP enrollments
app.get('/co-own/drip/enrollments', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    asset_id: string;
    enrolled: boolean;
    enrolled_at: string | null;
  }>(
    `SELECT asset_id, enrolled, enrolled_at FROM coown_drip_enrollments WHERE user_id = $1`,
    [request.authUser.userId]
  );

  return {
    ok: true,
    enrollments: result.rows.map((row) => ({
      assetId: row.asset_id,
      enrolled: row.enrolled,
      enrolledAt: row.enrolled_at,
    })),
  };
});

// POST /co-own/drip/enroll — enroll or unenroll from DRIP for an asset
app.post('/co-own/drip/enroll', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    assetId: z.string().min(2).max(128),
    enrolled: z.boolean(),
  });

  const { assetId, enrolled } = bodySchema.parse(request.body ?? {});

  await db.query(
    `INSERT INTO coown_drip_enrollments (user_id, asset_id, enrolled, enrolled_at)
     VALUES ($1, $2, $3, CASE WHEN $3 THEN NOW() ELSE NULL END)
     ON CONFLICT (user_id, asset_id)
     DO UPDATE SET enrolled = $3, enrolled_at = CASE WHEN $3 THEN NOW() ELSE NULL END, updated_at = NOW()`,
    [request.authUser.userId, assetId, enrolled]
  );

  return { ok: true, assetId, enrolled };
});

/* ── Co-Own Recurring Orders ── */

function exactMinorUnits(value: string | number | null): string | null {
  if (value === null) return null;
  const text = String(value);
  if (!/^-?\d+$/.test(text)) return null;
  try {
    const integer = BigInt(text);
    return integer > BigInt(Number.MAX_SAFE_INTEGER) || integer < BigInt(Number.MIN_SAFE_INTEGER)
      ? integer.toString()
      : null;
  } catch {
    return null;
  }
}

function safeMinorUnits(value: string | number | null): number | null {
  if (value === null) return null;
  const exact = exactMinorUnits(value);
  if (exact !== null) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

// GET /co-own/recurring-orders — list user's recurring orders
app.get('/co-own/recurring-orders', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    id: string;
    asset_id: string;
    side: string;
    units_per_execution: number;
    frequency: string;
    next_execution_at: string;
    max_price_gbp_minor: string | number | null;
    active: boolean;
    executions_count: number;
    created_at: string;
    last_execution_status: string | null;
    last_execution_at: string | null;
    last_execution_error: string | null;
    last_order_id: string | null;
  }>(
    `SELECT id, asset_id, side, units_per_execution, frequency, next_execution_at,
            max_price_gbp_minor::text AS max_price_gbp_minor, active, executions_count, created_at,
            last_execution_status, last_execution_at, last_execution_error, last_order_id
     FROM coown_recurring_orders WHERE user_id = $1 ORDER BY created_at DESC`,
    [request.authUser.userId]
  );

  return {
    ok: true,
    orders: result.rows.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      side: row.side,
      unitsPerExecution: row.units_per_execution,
      frequency: row.frequency,
      nextExecutionAt: row.next_execution_at,
      // Keep legacy BIGINT caps exact. The numeric field remains safe for
      // existing clients; the additive exact field carries values that cannot
      // be represented as a JavaScript integer without rounding.
      maxPriceGbpMinor: safeMinorUnits(row.max_price_gbp_minor),
      maxPriceGbpMinorExact: exactMinorUnits(row.max_price_gbp_minor),
      active: row.active,
      executionsCount: row.executions_count,
      createdAt: row.created_at,
      lastExecutionStatus: row.last_execution_status,
      lastExecutionAt: row.last_execution_at,
      lastExecutionError: row.last_execution_error,
      lastOrderId: row.last_order_id,
    })),
  };
});

// C3: first-run timestamp must be computed in UTC — the scheduler
// advances cadence with setUTCDate/setUTCMonth, so a server-local
// setDate/setMonth here would shift the first execution by the host TZ
// offset. Monthly clamps to the target month's last day (Jan 31 → Feb
// 28/29), matching addFrequency in coOwnRecurringScheduler.ts.
function nextRecurringExecutionUtc(
  from: Date,
  frequency: 'weekly' | 'biweekly' | 'monthly'
): Date {
  const next = new Date(from);
  if (frequency === 'weekly') {
    next.setUTCDate(next.getUTCDate() + 7);
  } else if (frequency === 'biweekly') {
    next.setUTCDate(next.getUTCDate() + 14);
  } else {
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, lastDay));
  }
  return next;
}

// POST /co-own/recurring-orders — create a recurring order
app.post('/co-own/recurring-orders', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    assetId: z.string().min(2).max(128),
    unitsPerExecution: z.number().int().min(1).max(COOWN_POLICY.maxOrderUnits),
    frequency: z.enum(['weekly', 'biweekly', 'monthly']),
    maxPriceGbpMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  });

  const { assetId, unitsPerExecution, frequency, maxPriceGbpMinor } = bodySchema.parse(request.body ?? {});

  // Validate asset exists and check buy capability
  const assetCheck = await db.query<{ id: string }>(
    `SELECT id FROM coOwn_assets WHERE id = $1`,
    [assetId]
  );
  if (assetCheck.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'Asset not found' };
  }
  const { marketStatus } = await resolveCoOwnMarketStatus(db, assetId);
  const capabilityError = checkCoOwnCapability(marketStatus, 'buy');
  if (capabilityError) {
    reply.code(403);
    return { ok: false, error: capabilityError };
  }

  // C3: one ACTIVE schedule per (user, asset) — duplicate schedules would
  // fire N identical buys every period. The partial unique index
  // (migration 396) is the hard backstop; this check gives the honest 409.
  const duplicateCheck = await db.query<{ id: string }>(
    `SELECT id FROM coown_recurring_orders
     WHERE user_id = $1 AND asset_id = $2 AND active = TRUE
     LIMIT 1`,
    [request.authUser.userId, assetId]
  );
  if (duplicateCheck.rows.length > 0) {
    reply.code(409);
    return {
      ok: false,
      error: 'An active recurring order already exists for this asset — cancel it before creating another',
      code: 'RECURRING_ORDER_EXISTS',
    };
  }

  const nextExecutionDate = nextRecurringExecutionUtc(new Date(), frequency);

  let result: { rows: Array<{ id: string; next_execution_at: string; created_at: string }> };
  try {
    result = await db.query<{ id: string; next_execution_at: string; created_at: string }>(
      `INSERT INTO coown_recurring_orders
         (user_id, asset_id, side, units_per_execution, frequency, next_execution_at, max_price_gbp_minor)
       VALUES ($1, $2, 'buy', $3, $4, $5, $6)
       RETURNING id, next_execution_at, created_at`,
      [request.authUser.userId, assetId, unitsPerExecution, frequency, nextExecutionDate, maxPriceGbpMinor ?? null]
    );
  } catch (error) {
    // Unique-index race: a concurrent create won — same honest 409.
    if ((error as { code?: string }).code === '23505') {
      reply.code(409);
      return {
        ok: false,
        error: 'An active recurring order already exists for this asset — cancel it before creating another',
        code: 'RECURRING_ORDER_EXISTS',
      };
    }
    throw error;
  }

  reply.code(201);
  return {
    ok: true,
    order: {
      id: result.rows[0].id,
      assetId,
      side: 'buy',
      unitsPerExecution,
      frequency,
      nextExecutionAt: result.rows[0].next_execution_at,
      maxPriceGbpMinor: maxPriceGbpMinor ?? null,
      active: true,
      executionsCount: 0,
      createdAt: result.rows[0].created_at,
    },
  };
});

// DELETE /co-own/recurring-orders/:id — cancel a recurring order.
// C3: soft-delete stays (active=FALSE preserves execution history), but
// an unmatched id — wrong id or another user's schedule — now answers
// 404 instead of a silent {ok:true} that implied the cancel landed.
app.delete('/co-own/recurring-orders/:id', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const paramsSchema = z.object({ id: z.string().min(1) });
  const { id } = paramsSchema.parse(request.params);

  const result = await db.query(
    `UPDATE coown_recurring_orders SET active = FALSE, updated_at = NOW() WHERE id = $1 AND user_id = $2`,
    [id, request.authUser.userId]
  );

  if ((result.rowCount ?? 0) === 0) {
    reply.code(404);
    return { ok: false, error: 'Recurring order not found', code: 'RECURRING_ORDER_NOT_FOUND' };
  }

  return { ok: true };
});

// GET /co-own/recurring-orders/:id/executions — durable per-run history
// (C3). The scheduler writes one row per scheduled fire with its outcome;
// this exposes them so clients can show "last N runs" and the real
// failure reason instead of only the last_execution_* scalars.
app.get('/co-own/recurring-orders/:id/executions', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const paramsSchema = z.object({ id: z.string().min(1) });
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
  });
  const { id } = paramsSchema.parse(request.params);
  const { limit } = querySchema.parse(request.query);

  const ownerCheck = await db.query<{ id: string }>(
    `SELECT id FROM coown_recurring_orders WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [id, request.authUser.userId]
  );
  if (ownerCheck.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'Recurring order not found', code: 'RECURRING_ORDER_NOT_FOUND' };
  }

  const result = await db.query<{
    id: string;
    scheduled_for: string;
    status: string;
    order_id: string | null;
    error_code: string | null;
    error_message: string | null;
    attempted_at: string;
    completed_at: string | null;
  }>(
    `SELECT id, scheduled_for::text, status, order_id, error_code, error_message,
            attempted_at::text, completed_at::text
     FROM coown_recurring_order_executions
     WHERE recurring_order_id = $1
     ORDER BY scheduled_for DESC, attempted_at DESC
     LIMIT $2`,
    [id, limit]
  );

  return {
    ok: true,
    items: result.rows.map((row) => ({
      id: row.id,
      scheduledFor: row.scheduled_for,
      status: row.status,
      orderId: row.order_id,
      errorCode: row.error_code,
      errorMessage: row.error_message,
      attemptedAt: row.attempted_at,
      completedAt: row.completed_at,
    })),
  };
});

app.get('/co-own/policy', async () => ({
  ok: true,
  policy: COOWN_POLICY,
}));

// ── Co-Own eligibility (authoritative, server-evidenced) ──
// GET /co-own/eligibility/:assetId
//
// Returns a server-side eligibility decision for the authenticated user
// against a specific Co-Own asset. This is the source of truth for the
// frontend's disabled-state UI. It is ADVISORY for the UI only — every
// money-mutating endpoint (order placement, buyout, reservation) re-runs
// `evaluateMarketEligibility` transactionally inside its own DB transaction
// and rejects on failure, so a tampered or stale client response can never
// authorise a trade.
//
// The decision is short-lived (TTL below) so the frontend must re-fetch
// before showing the trade ticket after the window expires.

app.get('/co-own/eligibility/:assetId', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const paramsSchema = z.object({ assetId: z.string().min(2).max(128) });
  const { assetId } = paramsSchema.parse(request.params);
  const userId = request.authUser.userId;

  const evaluatedAt = new Date();
  const expiresAt = new Date(evaluatedAt.getTime() + CO_OWN_ELIGIBILITY_TTL_MS);

  // Listing-status checks are server-owned and cannot be derived from
  // client state. A missing or closed asset is never eligible.
  const assetResult = await db.query<{ id: string; is_open: boolean; listing_tier: string }>(
    `SELECT id, is_open, listing_tier FROM coOwn_assets WHERE id = $1`,
    [assetId]
  );
  const asset = assetResult.rows[0];
  if (!asset) {
    return {
      ok: true,
      eligible: false,
      reasonCodes: ['ASSET_NOT_FOUND'],
      policyVersion: COMMERCE_POLICY_VERSION,
      evaluatedAt: evaluatedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
  }

  const reasonCodes: string[] = [];
  if (!asset.is_open) {
    reasonCodes.push('ASSET_CLOSED');
  }
  // Preview assets are unsigned drafts — recourse must be signed before
  // they trade; delisted assets are gone markets.
  if (asset.listing_tier !== 'listed' && asset.listing_tier !== 'badged') {
    reasonCodes.push('ASSET_NOT_LIVE');
  }

  // Compliance / jurisdiction / KYC / sanctions / limits. orderNotionalGbp
  // is 0 for the standalone eligibility probe — per-order notional limits
  // are re-evaluated transactionally at order placement time.
  const decision = await evaluateMarketEligibility(db, {
    userId,
    market: 'co-own',
    orderNotionalGbp: 0,
  });

  if (!decision.allowed) {
    reasonCodes.push(decision.code);
  }

  // Prior-ownership check: a user who already holds 100% of the asset
  // cannot buy more units (the backend enforces this at order time too).
  if (asset.is_open && decision.allowed) {
    const holdingsResult = await db.query<{ units_owned: string; total_units: number }>(
      `SELECT h.units_owned::text AS units_owned, a.total_units
         FROM coOwn_holdings h
         JOIN coOwn_assets a ON a.id = h.asset_id
        WHERE h.asset_id = $1 AND h.user_id = $2`,
      [assetId, userId]
    );
    const held = Number(holdingsResult.rows[0]?.units_owned ?? 0);
    const total = Math.max(1, holdingsResult.rows[0]?.total_units ?? 1);
    if (held >= total) {
      reasonCodes.push('ALREADY_FULL_OWNER');
    }
  }

  // Build a UI-facing message from the first applicable reason. The
  // authoritative message at execution time comes from the transactional
  // re-evaluation, so this is purely for the disabled-state copy.
  let message: string | undefined;
  if (reasonCodes.length > 0) {
    if (reasonCodes.includes('ASSET_NOT_FOUND')) {
      message = 'Co-Own asset not found.';
    } else if (reasonCodes.includes('ASSET_CLOSED')) {
      message = 'Co-Own asset is closed for trading.';
    } else if (reasonCodes.includes('ALREADY_FULL_OWNER')) {
      message = 'You already own 100% of this asset.';
    } else if (!decision.allowed) {
      message = decision.message;
    }
  }

  return {
    ok: true,
    eligible: reasonCodes.length === 0,
    reasonCodes,
    policyVersion: COMMERCE_POLICY_VERSION,
    evaluatedAt: evaluatedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    message,
  };
});

/** Shared list-row shape + serializer — GET /co-own/assets and
 *  /co-own/watchlist emit identical asset payloads. */
interface CoOwnAssetListRow {
  id: string;
  listing_id: string;
  issuer_id: string;
  title: string;
  image_url: string | null;
  total_units: number;
  available_units: number;
  unit_price_gbp: number | string;
  unit_price_stable: number | string;
  settlement_mode: 'GBP' | 'TVUSD' | 'HYBRID' | 'ONEZE';
  issuer_jurisdiction: string | null;
  market_move_pct_24h: number | string;
  holders: number;
  volume_24h_gbp: number | string;
  best_bid_gbp: number | string | null;
  best_ask_gbp: number | string | null;
  bid_depth_units: number | string;
  ask_depth_units: number | string;
  is_open: boolean;
  created_at: string;
  updated_at: string;
  has_exit: boolean;
  last_trade_price_gbp: number | string | null;
  category: string | null;
  issuer_username: string | null;
  issuer_display_name: string | null;
  issuer_avatar: string | null;
  issuer_location: string | null;
  issuer_verification_tier: string | null;
  listing_tier: 'preview' | 'listed' | 'badged' | 'delisted';
}

/** Match Fastify's JSON date serialization before validating provider output.
 * PostgreSQL may hydrate timestamp columns as Date objects while already
 * projected strings must retain their original spelling. */
function serializeCoOwnDateValues(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serializeCoOwnDateValues);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [key, serializeCoOwnDateValues(field)]),
    );
  }
  return value;
}

function toCoOwnAssetListItem(row: CoOwnAssetListRow, isReconciliationHalted: boolean) {
  const offeringStatus = computeOfferingStatus(row.is_open, row.available_units);
  const marketStatus = computeMarketStatus(offeringStatus, row.has_exit, isReconciliationHalted);
  return parseCoOwnAssetRead(serializeCoOwnDateValues({
    id: row.id,
    listingId: row.listing_id,
    issuerId: row.issuer_id,
    // Issuer identity + verification tier — the same object the detail
    // payload emits, joined here so market/watchlist rows carry the
    // seller's face, not just a raw id.
    issuer: row.issuer_username
      ? {
          username: row.issuer_username,
          displayName: row.issuer_display_name,
          avatar: row.issuer_avatar,
          location: row.issuer_location,
        }
      : null,
    issuerVerification: row.issuer_verification_tier
      ? {
          tier: row.issuer_verification_tier,
          kycVerified:
            row.issuer_verification_tier === 'id' || row.issuer_verification_tier === 'seller',
        }
      : null,
    title: row.title,
    imageUrl: row.image_url,
    category: row.category,
    totalUnits: row.total_units,
    availableUnits: row.available_units,
    unitPriceGbp: Number(row.unit_price_gbp),
    unitPriceStable: Number(row.unit_price_stable),
    settlementMode: row.settlement_mode,
    issuerJurisdiction: row.issuer_jurisdiction,
    marketMovePct24h: row.market_move_pct_24h == null ? null : Number(row.market_move_pct_24h),
    holders: row.holders,
    volume24hGbp: row.volume_24h_gbp == null ? null : Number(row.volume_24h_gbp),
    // The tier a market sits at — 'preview' (unsigned) only ever reaches
    // the issuer's own read; the public WHERE clause lists listed/badged.
    listingTier: row.listing_tier,
    bestBidGbp: row.best_bid_gbp == null ? null : Number(row.best_bid_gbp),
    bestAskGbp: row.best_ask_gbp == null ? null : Number(row.best_ask_gbp),
    bidDepthUnits: Number(row.bid_depth_units),
    askDepthUnits: Number(row.ask_depth_units),
    isOpen: row.is_open,
    offeringStatus,
    marketStatus,
    capabilities: resolveCoOwnCapabilities(marketStatus),
    lastTradePriceGbp: row.last_trade_price_gbp == null ? null : Number(row.last_trade_price_gbp),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

app.get('/co-own/assets', async (request) => {
  const querySchema = z.object({
    openOnly: z.union([z.string(), z.boolean()]).optional(),
    issuerId: z.string().min(2).max(128).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(80),
    // Opaque offset cursor (base64-encoded integer). Absent = first page.
    // Keyset pagination would couple the cursor to the volume-weighted
    // ordering, which drifts as markets trade; a bounded offset keeps page
    // boundaries simple and the client dedupes boundary rows by id.
    cursor: z.string().max(64).optional(),
    // Free-text filter over title, category, issuer username and jurisdiction.
    // search. Without it the client can only filter already-loaded pages.
    search: z.string().max(200).optional(),
    category: z.string().trim().min(1).max(100).optional(),
    segment: z.enum(['offerings', 'trading']).optional(),
    // Server-side ordering — the hub's sort control must be true across
    // all pages, not a client re-sort of whatever pages happened to load.
    sort: z
      .enum(['volume', 'price_asc', 'price_desc', 'newest', 'movers'])
      .default('volume'),
    // Screener-only projection: candle rows for this page, keeping large
    // catalogue reads at one API request per page instead of one per asset.
    priceInterval: z.enum(['1h','4h','1d','1w']).optional(),
  });
  const parsedQuery = querySchema.parse(request.query);
  const openOnly = parseQueryBoolean(parsedQuery.openOnly, false);
  const { limit, issuerId, search, sort } = parsedQuery;
  const haltState = await getOnezeMintBurnHaltState();
  const isReconciliationHalted = haltState.halted;
  const orderClause =
    sort === 'price_asc'
      ? 'ORDER BY sa.unit_price_gbp ASC, sa.id ASC'
      : sort === 'price_desc'
        ? 'ORDER BY sa.unit_price_gbp DESC, sa.id ASC'
        : sort === 'movers'
          ? 'ORDER BY ABS(sa.market_move_pct_24h) DESC NULLS LAST, sa.id DESC'
        : sort === 'newest'
          ? 'ORDER BY sa.created_at DESC, sa.id DESC'
          : 'ORDER BY sa.volume_24h_gbp DESC, sa.created_at DESC, sa.id DESC';

  let offset = 0;
  if (parsedQuery.cursor) {
    try {
      const decoded = Number(Buffer.from(parsedQuery.cursor, 'base64').toString('utf-8'));
      // Bound the offset so a malformed cursor cannot force a deep scan.
      if (Number.isInteger(decoded) && decoded >= 0 && decoded <= 100_000) {
        offset = decoded;
      }
    } catch {
      // Invalid cursor — treat as first page.
    }
  }

  // Only live markets appear on the public tape — 'preview' assets are the
  // issuer's unsigned drafts and 'delisted' rows are gone markets. The one
  // exception is the issuer reading their own issuances (?issuerId=me):
  // an unsigned or delisted market is still theirs to finish or audit.
  const ownIssuances =
    !!issuerId && !!request.authUser && issuerId === request.authUser.userId;
  const whereConditions: string[] = ownIssuances
    ? []
    : [`sa.listing_tier IN ('listed', 'badged')`];
  const whereParams: Array<string | number> = [];

  if (openOnly) {
    whereConditions.push('sa.is_open = TRUE');
  }

  // Match computeOfferingStatus / computeMarketStatus before pagination.
  // Filtering page rows afterwards can hide matching markets on later pages.
  if (parsedQuery.segment === 'offerings') {
    whereConditions.push('sa.is_open = TRUE AND sa.available_units > 0');
  } else if (parsedQuery.segment === 'trading') {
    whereConditions.push(isReconciliationHalted ? 'FALSE' : `sa.is_open = TRUE AND sa.available_units = 0
      AND NOT EXISTS (SELECT 1 FROM coown_corporate_actions ca
        WHERE ca.asset_id = sa.id AND ca.action_type = 'exit'
          AND ca.status IN ('announced', 'executing'))`);
  }

  if (issuerId) {
    whereParams.push(issuerId);
    whereConditions.push(`sa.issuer_id = $${whereParams.length}`);
  }

  if (parsedQuery.category) {
    whereParams.push(parsedQuery.category);
    whereConditions.push(`LOWER(l.category) = LOWER($${whereParams.length})`);
  }

  const searchTerm = search?.trim();
  if (searchTerm) {
    // Escape ILIKE metacharacters so user input can't act as a pattern.
    const escaped = searchTerm.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    whereParams.push(`%${escaped}%`);
    whereConditions.push(
      `(sa.title ILIKE $${whereParams.length} OR sa.issuer_jurisdiction ILIKE $${whereParams.length} OR u.username ILIKE $${whereParams.length} OR l.category ILIKE $${whereParams.length})`,
    );
  }

  // Fetch one extra row so "exactly limit rows remain" is distinguishable
  // from "limit rows and more remain" — no empty final page.
  whereParams.push(limit + 1, offset);
  const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';
  const limitPlaceholder = `$${whereParams.length - 1}`;
  const offsetPlaceholder = `$${whereParams.length}`;

  const result = await db.query<CoOwnAssetListRow>(
    `
      SELECT
        sa.id,
        sa.listing_id,
        sa.issuer_id,
        sa.title,
        sa.image_url,
        sa.total_units,
        sa.available_units,
        sa.unit_price_gbp,
        sa.unit_price_stable,
        sa.settlement_mode,
        sa.issuer_jurisdiction,
        sa.market_move_pct_24h,
        sa.holders,
        sa.volume_24h_gbp,
        book.best_bid_gbp,
        book.best_ask_gbp,
        book.bid_depth_units,
        book.ask_depth_units,
        sa.is_open,
        sa.created_at,
        sa.updated_at,
        sa.listing_tier,
        EXISTS (
          SELECT 1 FROM coown_corporate_actions ca
          WHERE ca.asset_id = sa.id AND ca.action_type = 'exit'
            AND ca.status IN ('announced', 'executing')
        ) AS has_exit,
        (
          SELECT t.unit_price_gbp
          FROM coOwn_trades t
          WHERE t.asset_id = sa.id AND t.settlement_status = 'settled'
          ORDER BY t.created_at DESC, t.id DESC
          LIMIT 1
        ) AS last_trade_price_gbp,
        l.category,
        u.username AS issuer_username,
        u.display_name AS issuer_display_name,
        u.avatar AS issuer_avatar,
        u.location AS issuer_location,
        ivp.verification_tier AS issuer_verification_tier
      FROM coOwn_assets sa
      LEFT JOIN listings l ON l.id = sa.listing_id
      LEFT JOIN users u ON u.id = sa.issuer_id
      LEFT JOIN coown_issuer_verification_profile ivp ON ivp.user_id = sa.issuer_id
      LEFT JOIN LATERAL (
        SELECT
          MAX(o.unit_price_gbp) FILTER (WHERE o.side = 'buy') AS best_bid_gbp,
          MIN(o.unit_price_gbp) FILTER (WHERE o.side = 'sell') AS best_ask_gbp,
          COALESCE(SUM(o.remaining_units) FILTER (WHERE o.side = 'buy'), 0)::int AS bid_depth_units,
          COALESCE(SUM(o.remaining_units) FILTER (WHERE o.side = 'sell'), 0)::int AS ask_depth_units
        FROM coOwn_orders o
        WHERE o.asset_id = sa.id
          AND o.status IN ('open', 'partially_filled')
          AND o.remaining_units > 0
          AND (o.expires_at IS NULL OR o.expires_at > NOW())
      ) book ON TRUE
      ${whereClause}
      ${orderClause}
      LIMIT ${limitPlaceholder}
      OFFSET ${offsetPlaceholder}
    `,
    whereParams
  );

  // Use the same halt snapshot for query membership and lifecycle projection.
  const hasMore = result.rows.length > limit;
  const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;

  const items=pageRows.map((row) => toCoOwnAssetListItem(row, isReconciliationHalted));
  const windowMetrics=parsedQuery.priceInterval
    ? await loadCoOwnWindowMetricsPage(db,items.map((item)=>item.id),parsedQuery.priceInterval)
    : undefined;

  return {
    ok: true,
    nextCursor: hasMore
      ? Buffer.from(String(offset + limit)).toString('base64')
      : null,
    items,
    ...(windowMetrics?{windowMetrics}:{}),
  };
});

// ── Watchlist — the coown_watchlist table (migration 104) backs the star
// toggles both clients already render. Rows are idempotent by primary key
// (user_id, asset_id): a repeat add is a no-op, a delete of an unwatched
// asset is too. ──────────────────────────────────────────────────────────────

app.get('/co-own/watchlist', async (request) => {
  const userId = resolveAuthenticatedUserId(request);
  // Same paging contract as the public catalogue — an opaque offset cursor,
  // bounded page size, and server-side search/sort so the hub's watchlist
  // segment reads one convention instead of two.
  const parsedQuery = z
    .object({
      limit: z.coerce.number().int().min(1).max(200).default(50),
      // Opaque offset cursor (base64-encoded integer). Absent = first page.
      cursor: z.string().max(64).optional(),
      // Free-text filter over title, category, issuer username and
      // jurisdiction — identical fields to the catalogue search.
      search: z.string().max(200).optional(),
      category: z.string().trim().min(1).max(100).optional(),
      // 'watched' preserves the historical ordering (most recently starred
      // first); the market sorts reuse the catalogue's clause semantics.
      sort: z
        .enum(['watched', 'volume', 'price_asc', 'price_desc', 'newest', 'movers'])
        .default('watched'),
    })
    .parse(request.query);
  const { limit, search, sort } = parsedQuery;

  const haltState = await getOnezeMintBurnHaltState();

  const orderClause =
    sort === 'price_asc'
      ? 'ORDER BY sa.unit_price_gbp ASC, sa.id ASC'
      : sort === 'price_desc'
        ? 'ORDER BY sa.unit_price_gbp DESC, sa.id ASC'
        : sort === 'movers'
          ? 'ORDER BY ABS(sa.market_move_pct_24h) DESC NULLS LAST, sa.id DESC'
          : sort === 'newest'
            ? 'ORDER BY sa.created_at DESC, sa.id DESC'
            : sort === 'volume'
              ? 'ORDER BY sa.volume_24h_gbp DESC, sa.created_at DESC, sa.id DESC'
              : 'ORDER BY w.created_at DESC, w.asset_id DESC';

  let offset = 0;
  if (parsedQuery.cursor) {
    try {
      const decoded = Number(Buffer.from(parsedQuery.cursor, 'base64').toString('utf-8'));
      // Bound the offset so a malformed cursor cannot force a deep scan.
      if (Number.isInteger(decoded) && decoded >= 0 && decoded <= 100_000) {
        offset = decoded;
      }
    } catch {
      // Invalid cursor — treat as first page.
    }
  }

  const whereConditions: string[] = [];
  const whereParams: Array<string | number> = [userId];
  whereConditions.push('w.user_id = $1');

  if (parsedQuery.category) {
    whereParams.push(parsedQuery.category);
    whereConditions.push(`LOWER(l.category) = LOWER($${whereParams.length})`);
  }

  const searchTerm = search?.trim();
  if (searchTerm) {
    // Escape ILIKE metacharacters so user input can't act as a pattern.
    const escaped = searchTerm.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    whereParams.push(`%${escaped}%`);
    whereConditions.push(
      `(sa.title ILIKE $${whereParams.length} OR sa.issuer_jurisdiction ILIKE $${whereParams.length} OR u.username ILIKE $${whereParams.length} OR l.category ILIKE $${whereParams.length})`,
    );
  }

  // Fetch one extra row so "exactly limit rows remain" is distinguishable
  // from "limit rows and more remain" — no empty final page.
  whereParams.push(limit + 1, offset);
  const whereClause = `WHERE ${whereConditions.join(' AND ')}`;
  const limitPlaceholder = `$${whereParams.length - 1}`;
  const offsetPlaceholder = `$${whereParams.length}`;

  const result = await db.query<CoOwnAssetListRow>(
    `
      SELECT
        sa.id,
        sa.listing_id,
        sa.issuer_id,
        sa.title,
        sa.image_url,
        sa.total_units,
        sa.available_units,
        sa.unit_price_gbp,
        sa.unit_price_stable,
        sa.settlement_mode,
        sa.issuer_jurisdiction,
        sa.market_move_pct_24h,
        sa.holders,
        sa.volume_24h_gbp,
        book.best_bid_gbp,
        book.best_ask_gbp,
        book.bid_depth_units,
        book.ask_depth_units,
        sa.is_open,
        sa.created_at,
        sa.updated_at,
        sa.listing_tier,
        EXISTS (
          SELECT 1 FROM coown_corporate_actions ca
          WHERE ca.asset_id = sa.id AND ca.action_type = 'exit'
            AND ca.status IN ('announced', 'executing')
        ) AS has_exit,
        (
          SELECT t.unit_price_gbp
          FROM coOwn_trades t
          WHERE t.asset_id = sa.id AND t.settlement_status = 'settled'
          ORDER BY t.created_at DESC, t.id DESC
          LIMIT 1
        ) AS last_trade_price_gbp,
        l.category,
        u.username AS issuer_username,
        u.display_name AS issuer_display_name,
        u.avatar AS issuer_avatar,
        u.location AS issuer_location,
        ivp.verification_tier AS issuer_verification_tier
      FROM coown_watchlist w
      JOIN coOwn_assets sa ON sa.id = w.asset_id
      LEFT JOIN listings l ON l.id = sa.listing_id
      LEFT JOIN users u ON u.id = sa.issuer_id
      LEFT JOIN coown_issuer_verification_profile ivp ON ivp.user_id = sa.issuer_id
      LEFT JOIN LATERAL (
        SELECT
          MAX(o.unit_price_gbp) FILTER (WHERE o.side = 'buy') AS best_bid_gbp,
          MIN(o.unit_price_gbp) FILTER (WHERE o.side = 'sell') AS best_ask_gbp,
          COALESCE(SUM(o.remaining_units) FILTER (WHERE o.side = 'buy'), 0)::int AS bid_depth_units,
          COALESCE(SUM(o.remaining_units) FILTER (WHERE o.side = 'sell'), 0)::int AS ask_depth_units
        FROM coOwn_orders o
        WHERE o.asset_id = sa.id
          AND o.status IN ('open', 'partially_filled')
          AND o.remaining_units > 0
          AND (o.expires_at IS NULL OR o.expires_at > NOW())
      ) book ON TRUE
      ${whereClause}
      ${orderClause}
      LIMIT ${limitPlaceholder}
      OFFSET ${offsetPlaceholder}
    `,
    whereParams
  );

  const hasMore = result.rows.length > limit;
  const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;

  return {
    ok: true,
    nextCursor: hasMore
      ? Buffer.from(String(offset + limit)).toString('base64')
      : null,
    items: pageRows.map((row) => toCoOwnAssetListItem(row, haltState.halted)),
  };
});

app.post('/co-own/watchlist', async (request, reply) => {
  const userId = resolveAuthenticatedUserId(request);
  const { assetId } = z
    .object({ assetId: z.string().min(2).max(128) })
    .parse(request.body);

  const exists = await db.query('SELECT id FROM coOwn_assets WHERE id = $1 LIMIT 1', [assetId]);
  if (!exists.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found' };
  }

  await db.query(
    'INSERT INTO coown_watchlist (user_id, asset_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [userId, assetId]
  );
  return { ok: true };
});

app.delete('/co-own/watchlist/:assetId', async (request) => {
  const userId = resolveAuthenticatedUserId(request);
  const { assetId } = z
    .object({ assetId: z.string().min(2).max(128) })
    .parse(request.params);

  await db.query('DELETE FROM coown_watchlist WHERE user_id = $1 AND asset_id = $2', [
    userId,
    assetId,
  ]);
  return { ok: true };
});

// GET /co-own/issuer-verification/:userId — the issuance preflight. Native's
// create flow gates on this read before showing the studio; it reads the same
// coown_issuer_verification_profile row POST /co-own/assets enforces against
// (the write remains the authoritative gate — this is advisory UI state).
// Self-or-admin only: a user's verification tier is their own business.
app.get('/co-own/issuer-verification/:userId', async (request) => {
  const { userId: requestedUserId } = z
    .object({ userId: z.string().min(2).max(128) })
    .parse(request.params);
  // Throws UNAUTHORIZED when signed out, FORBIDDEN_USER_CONTEXT on a
  // non-admin user asking about someone else.
  resolveAuthenticatedUserId(request, requestedUserId);

  const result = await db.query<{
    verification_tier: 'email' | 'id' | 'seller';
    verification_tier_set_at: string;
    kyc_case_id: string | null;
    seller_standards_met: boolean;
  }>(
    `SELECT verification_tier, verification_tier_set_at::text, kyc_case_id, seller_standards_met
     FROM coown_issuer_verification_profile
     WHERE user_id = $1`,
    [requestedUserId]
  );

  const row = result.rows[0];
  if (!row) {
    return { ok: true, verification: null };
  }
  return {
    ok: true,
    verification: {
      tier: row.verification_tier,
      tierSetAt: row.verification_tier_set_at,
      kycVerified: row.verification_tier !== 'email' || row.kyc_case_id != null,
      sellerStandardsMet: row.seller_standards_met,
    },
  };
});

// POST /co-own/assets/:assetId/issues — persist an authenticated user report.
// Reports are private support records; this response intentionally returns
// only the reporter-safe acknowledgement fields.
app.post('/co-own/assets/:assetId/issues', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ assetId: z.string().min(2).max(128) });
  const bodySchema = z.object({
    category: z.enum(['dispute', 'technical', 'fraud', 'other']),
    description: z.string().trim().min(10).max(4000),
  });
  const { assetId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body);

  const assetResult = await db.query<{ id: string }>(
    'SELECT id FROM coOwn_assets WHERE id = $1 LIMIT 1',
    [assetId]
  );
  if (!assetResult.rows[0]) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found', code: 'COOWN_ASSET_NOT_FOUND' };
  }

  await ensureUserExists(actorUserId);
  const issueId = createRuntimeId('coown_issue');
  const createdAt = new Date().toISOString();
  await db.query(
    `
      INSERT INTO coown_asset_issues (
        id, asset_id, reporter_id, category, description, status, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, 'open', $6, $6)
    `,
    [issueId, assetId, actorUserId, payload.category, payload.description, createdAt]
  );

  await appendComplianceAuditSafe(request, {
    eventType: 'coown.asset_issue.created',
    actorUserId,
    subjectUserId: actorUserId,
    payload: {
      issueId,
      assetId,
      category: payload.category,
    },
  });

  reply.code(201);
  return {
    ok: true,
    issue: {
      id: issueId,
      status: 'open' as const,
      createdAt,
    },
  };
});

app.post('/co-own/assets', async (request, reply) => {
  const bodySchema = z.object({
    id: z.string().min(4).max(64).optional(),
    listingId: z.string().min(2),
    issuerId: z.string().min(2),
    title: z.string().min(3).max(180).optional(),
    imageUrl: z.string().url().optional(),
    totalUnits: z.number().int().min(1).max(COOWN_POLICY.maxIssuanceUnits),
    unitPriceGbp: z.number().positive(),
    unitPriceStable: z.number().positive(),
    settlementMode: z.literal('ONEZE'),
    issuerJurisdiction: z.string().trim().min(2).max(120).optional(),
    // ── Trust profile (WS1) ──
    legalVehicleType: z.enum(['spv', 'llc', 'trust', 'series_llc', 'none']),
    legalVehicleName: z.string().min(2).max(180).optional(),
    legalVehicleJurisdiction: z.string().min(2).max(64).optional(),
    custodianName: z.string().min(2).max(180).optional(),
    custodianLocation: z.string().min(2).max(180).optional(),
    custodyInsured: z.boolean().optional(),
    custodyInsurer: z.string().min(2).max(180).optional(),
    custodyPolicyRef: z.string().min(2).max(180).optional(),
    custodyCoverageGbp: z.number().nonnegative().optional(),
    authenticityStatus: z.enum(['unverified', 'pending', 'verified']).optional(),
    authenticityMethod: z.string().min(2).max(180).optional(),
    provenance: z.string().min(2).max(2000).optional(),
    conditionGrade: z.string().min(1).max(64).optional(),
    appraisalValueGbp: z.number().nonnegative().optional(),
    appraisalValuedAt: z.string().datetime().optional(),
    appraisalValuer: z.string().min(2).max(180).optional(),
    // Document identity of the valuation the figure was filed against.
    // Optional at issuance (the declaration is stamped issuer_reported
    // regardless); required on the refresh path.
    appraisalEvidenceRef: z.string().min(2).max(500).optional(),
    buyerProtection: z.boolean().optional(),
    buyerProtectionTermsUrl: z.string().url().optional(),
  });

  const payload = bodySchema.parse(request.body);

  // Issuers may submit an authentication method, but cannot self-attest a
  // verified status. Verification is an evidence-review outcome owned by the
  // platform and must be awarded through the review workflow.
  if (payload.authenticityStatus === 'verified') {
    reply.code(400);
    return {
      ok: false,
      error: 'Authenticity must be reviewed before it can be marked verified',
      code: 'AUTHENTICITY_REVIEW_REQUIRED',
    };
  }
  if (payload.appraisalValuedAt !== undefined && !isAppraisalValuedAtUsable(payload.appraisalValuedAt)) {
    reply.code(400);
    return {
      ok: false,
      error: 'appraisalValuedAt must be a parseable valuation date and cannot be in the future',
      code: 'APPRAISAL_DATE_INVALID',
    };
  }

  // Truthfulness invariant: if custody is insured, the insurer must be named.
  if (payload.custodyInsured && !payload.custodyInsurer) {
    reply.code(400);
    return { ok: false, error: 'custodyInsured requires custodyInsurer', code: 'INSURER_REQUIRED' };
  }
  // If a legal vehicle other than 'none' is declared, a name is required.
  if (payload.legalVehicleType !== 'none' && !payload.legalVehicleName) {
    reply.code(400);
    return { ok: false, error: 'legalVehicleName required for the chosen vehicle type', code: 'VEHICLE_NAME_REQUIRED' };
  }

  await ensureUserExists(payload.issuerId);

  // ── WS2: KYC gate ──
  const issuerVerification = await db.query<{ verification_tier: string | null }>(
    'SELECT verification_tier FROM coown_issuer_verification_profile WHERE user_id = $1',
    [payload.issuerId]
  );
  const tier = issuerVerification.rows[0]?.verification_tier ?? 'email';
  if (tier !== 'id' && tier !== 'seller') {
    reply.code(403);
    return {
      ok: false,
      error: 'Identity verification (KYC) is required to issue Co-Own assets',
      code: 'ISSUER_KYC_REQUIRED',
      currentTier: tier,
    };
  }

  const assetId = payload.id ?? `s_${Date.now()}_${Math.floor(Math.random() * 10000)}`;

  const client = await db.connect();
  let result: { rows: { id: string; listing_id: string; issuer_id: string; title: string; image_url: string | null; total_units: number; available_units: number; unit_price_gbp: number | string; unit_price_stable: number | string; settlement_mode: 'GBP' | 'TVUSD' | 'HYBRID' | 'ONEZE'; issuer_jurisdiction: string | null; market_move_pct_24h: number | string; holders: number; volume_24h_gbp: number | string; is_open: boolean; created_at: string; updated_at: string }[] };
  try {
    await client.query('BEGIN');

    const listingResult = await client.query<{ id: string; title: string; image_url: string | null; status: string }>(
      'SELECT id, title, image_url, status FROM listings WHERE id = $1 AND seller_id = $2 LIMIT 1 FOR UPDATE',
      [payload.listingId, payload.issuerId]
    );

    const listing = listingResult.rows[0];
    if (!listing) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Listing not found or not owned by issuer', code: 'LISTING_OWNERSHIP_DENIED' };
    }

    if (listing.status !== 'active') {
      // An ambiguous successful POST pauses the source listing in this same
      // transaction. Resolve that committed result before rejecting the
      // retry; the listing itself is the stable issuance identity.
      const replay = await client.query<{
        id: string; listing_id: string; issuer_id: string; title: string;
        image_url: string | null; total_units: number; available_units: number;
        unit_price_gbp: number | string; unit_price_stable: number | string;
        settlement_mode: 'GBP' | 'TVUSD' | 'HYBRID' | 'ONEZE'; issuer_jurisdiction: string | null;
        is_open: boolean; created_at: string; updated_at: string;
      }>(
        `SELECT id, listing_id, issuer_id, title, image_url, total_units, available_units,
                unit_price_gbp, unit_price_stable, settlement_mode, issuer_jurisdiction,
                is_open, created_at, updated_at
         FROM coOwn_assets WHERE listing_id = $1 AND issuer_id = $2 ORDER BY created_at DESC LIMIT 1`,
        [payload.listingId, payload.issuerId],
      );
      if (replay.rows[0]) {
        await client.query('ROLLBACK');
        const asset = replay.rows[0];
        return {
          ok: true,
          asset: {
            id: asset.id, listingId: asset.listing_id, issuerId: asset.issuer_id,
            title: asset.title, imageUrl: asset.image_url, totalUnits: asset.total_units,
            availableUnits: asset.available_units, unitPriceGbp: Number(asset.unit_price_gbp),
            unitPriceStable: Number(asset.unit_price_stable), settlementMode: asset.settlement_mode,
            issuerJurisdiction: asset.issuer_jurisdiction, isOpen: asset.is_open,
            listingTier: 'preview', createdAt: asset.created_at, updatedAt: asset.updated_at,
          },
        };
      }
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Listing is not available for co-own (it may already be sold, paused, or fractionalized)', code: 'LISTING_NOT_COOWNABLE' };
    }

    const resolvedTitle = payload.title ?? listing.title;
    const resolvedImage = payload.imageUrl ?? listing.image_url;

    result = await client.query<{
      id: string;
      listing_id: string;
      issuer_id: string;
      title: string;
      image_url: string | null;
      total_units: number;
      available_units: number;
      unit_price_gbp: number | string;
      unit_price_stable: number | string;
      settlement_mode: 'GBP' | 'TVUSD' | 'HYBRID' | 'ONEZE';
      issuer_jurisdiction: string | null;
      market_move_pct_24h: number | string;
      holders: number;
      volume_24h_gbp: number | string;
      is_open: boolean;
      created_at: string;
      updated_at: string;
    }>(
      `
        INSERT INTO coOwn_assets (
          id,
          listing_id,
          issuer_id,
          title,
          image_url,
          total_units,
          available_units,
          unit_price_gbp,
          unit_price_stable,
          settlement_mode,
          issuer_jurisdiction,
          market_move_pct_24h,
          holders,
          volume_24h_gbp,
          is_open,
          legal_vehicle_type,
          legal_vehicle_name,
          legal_vehicle_jurisdiction,
          custodian_name,
          custodian_location,
          custody_insured,
          custody_insurer,
          custody_policy_ref,
          custody_coverage_gbp,
          authenticity_status,
          authenticity_method,
          provenance,
          condition_grade,
          appraisal_value_gbp,
          appraisal_valued_at,
          appraisal_valuer,
          buyer_protection,
          buyer_protection_terms_url,
          listing_tier,
          appraisal_evidence_ref,
          appraisal_provenance,
          custody_insurance_provenance
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $6, $7, $8, $9, $10, 0, 0, 0, TRUE,
          $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28,
          'preview', $29, $30, $31
        )
        RETURNING
          id,
          listing_id,
          issuer_id,
          title,
          image_url,
          total_units,
          available_units,
          unit_price_gbp,
          unit_price_stable,
          settlement_mode,
          issuer_jurisdiction,
          market_move_pct_24h,
          holders,
          volume_24h_gbp,
          is_open,
          created_at,
          updated_at
      `,
      [
        assetId,
        payload.listingId,
        payload.issuerId,
        resolvedTitle,
        resolvedImage,
        payload.totalUnits,
        roundTo(payload.unitPriceGbp, 4),
        roundTo(payload.unitPriceStable, 4),
        payload.settlementMode,
        payload.issuerJurisdiction ?? null,
        payload.legalVehicleType,
        payload.legalVehicleName ?? null,
        payload.legalVehicleJurisdiction ?? null,
        payload.custodianName ?? null,
        payload.custodianLocation ?? null,
        payload.custodyInsured ?? false,
        payload.custodyInsurer ?? null,
        payload.custodyPolicyRef ?? null,
        payload.custodyCoverageGbp != null ? roundTo(payload.custodyCoverageGbp, 2) : null,
        payload.authenticityStatus ?? 'unverified',
        payload.authenticityMethod ?? null,
        payload.provenance ?? null,
        payload.conditionGrade ?? null,
        payload.appraisalValueGbp != null ? roundTo(payload.appraisalValueGbp, 2) : null,
        payload.appraisalValuedAt ?? null,
        payload.appraisalValuer ?? null,
        payload.buyerProtection ?? false,
        payload.buyerProtectionTermsUrl ?? null,
        payload.appraisalEvidenceRef ?? null,
        // Issuance-time claims are issuer declarations. They are persisted
        // with an honest provenance class and can only be upgraded to
        // independently_verified through the reviewer path — never here.
        payload.appraisalValueGbp != null ? COOWN_CLAIM_PROVENANCE.issuerReported : null,
        payload.custodyInsured === true ? COOWN_CLAIM_PROVENANCE.issuerReported : null,
      ]
    );

    await client.query(
      `UPDATE listings
       SET status = 'paused', pause_source = 'coown_asset', updated_at = NOW()
       WHERE id = $1 AND status = 'active'`,
      [payload.listingId]
    );

    try {
      await client.query(
        `INSERT INTO coown_asset_trust_events (asset_id, event_type, changed_by, new_payload)
         VALUES ($1, 'trust_profile_created', $2, $3)`,
        [
          result.rows[0].id,
          payload.issuerId,
          JSON.stringify({
            legalVehicleType: payload.legalVehicleType,
            legalVehicleName: payload.legalVehicleName ?? null,
            custodyInsured: payload.custodyInsured ?? false,
            authenticityStatus: payload.authenticityStatus ?? 'unverified',
            buyerProtection: payload.buyerProtection ?? false,
          }),
        ]
      );
    } catch (auditErr) {
      app.log.warn({ err: auditErr, assetId: result.rows[0].id }, 'trust audit log write failed (non-fatal)');
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    app.log.error({ err }, 'POST /co-own/assets failed');
    reply.code(500);
    return { ok: false, error: 'Failed to create co-own asset' };
  } finally {
    client.release();
  }

  reply.code(201);
  return {
    ok: true,
    asset: {
      id: result.rows[0].id,
      listingId: result.rows[0].listing_id,
      issuerId: result.rows[0].issuer_id,
      title: result.rows[0].title,
      imageUrl: result.rows[0].image_url,
      totalUnits: result.rows[0].total_units,
      availableUnits: result.rows[0].available_units,
      unitPriceGbp: Number(result.rows[0].unit_price_gbp),
      unitPriceStable: Number(result.rows[0].unit_price_stable),
      settlementMode: result.rows[0].settlement_mode,
      issuerJurisdiction: result.rows[0].issuer_jurisdiction,
      marketMovePct24h: result.rows[0].market_move_pct_24h == null ? null : Number(result.rows[0].market_move_pct_24h),
      holders: result.rows[0].holders,
      volume24hGbp: result.rows[0].volume_24h_gbp == null ? null : Number(result.rows[0].volume_24h_gbp),
      isOpen: result.rows[0].is_open,
      offeringStatus: computeOfferingStatus(result.rows[0].is_open, result.rows[0].available_units),
      // A freshly created asset has no exit corporate action and no trades yet,
      // so its secondary market is pre-market regardless of global halt state.
      marketStatus: computeMarketStatus(
        computeOfferingStatus(result.rows[0].is_open, result.rows[0].available_units),
        false,
        false
      ),
      lastTradePriceGbp: null,
      createdAt: result.rows[0].created_at,
      updatedAt: result.rows[0].updated_at,
    },
  };
});

// ── Settlement status ──
//
// Consumer map (annotated 2026-12-18 — co-own research item 5 flagged this
// route as an orphan candidate; verification found live consumers, so it
// is NOT internal): the NATIVE client does not consume it — the native UI
// covers settlement facts via /users/:id/market-history and the wallet
// ledger. The WEB client does: fetchCoOwnSettlements (web/src/lib/api/
// services/coownHistory.ts) → useCoOwnSettlements → the portfolio's
// settlements section. Kept live for both; do not remove or repurpose
// without checking the web consumers above.

app.get('/co-own/settlements', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const querySchema = z.object({
    userId: z.string().min(2),
    status: z.enum(['pending', 'settled', 'failed', 'reversed']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().optional(),
  });

  const query = querySchema.parse(request.query);
  // A settlement ledger is private financial history — the caller may
  // only ever read their own (admins keep the operator view).
  if (query.userId !== request.authUser.userId && request.authUser.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'You can only read your own settlements' };
  }
  const cursorDate = query.cursor ? new Date(query.cursor) : new Date(0);

  const result = await db.query<{
    id: string;
    asset_id: string;
    buyer_id: string;
    seller_id: string;
    units: number;
    unit_price_gbp: string;
    notional_gbp: string;
    fee_gbp: string;
    settlement_status: string;
    settled_at: string | null;
    created_at: string;
  }>(
    `
      SELECT
        id, asset_id, buyer_id, seller_id, units,
        unit_price_gbp::text, notional_gbp::text, fee_gbp::text,
        settlement_status, settled_at, created_at
      FROM coOwn_trades
      WHERE (buyer_id = $1 OR seller_id = $1)
        AND ($2::text IS NULL OR settlement_status = $2)
        AND created_at < $3
      ORDER BY created_at DESC
      LIMIT $4
    `,
    [query.userId, query.status ?? null, cursorDate, query.limit]
  );

  reply.code(200);
  return {
    ok: true,
    settlements: result.rows.map((row) => ({
      id: String(row.id),
      assetId: row.asset_id,
      buyerId: row.buyer_id,
      sellerId: row.seller_id,
      units: row.units,
      unitPriceGbp: Number(row.unit_price_gbp),
      notionalGbp: Number(row.notional_gbp),
      feeGbp: Number(row.fee_gbp),
      settlementStatus: row.settlement_status as 'pending' | 'settled' | 'failed' | 'reversed',
      settledAt: row.settled_at,
      createdAt: row.created_at,
      role: row.buyer_id === query.userId ? 'buyer' : 'seller',
    })),
    nextCursor: result.rows.length === query.limit
      ? result.rows[result.rows.length - 1].created_at
      : null,
  };
});

app.get('/co-own/assets/:assetId/orders', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const querySchema = z.object({
    status: z.enum(['open', 'partially_filled', 'filled', 'cancelled', 'rejected']).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(60),
  });

  const { assetId } = paramsSchema.parse(request.params);
  const { status, limit } = querySchema.parse(request.query);

  const assetExists = await db.query('SELECT id FROM coOwn_assets WHERE id = $1 LIMIT 1', [assetId]);
  if (!assetExists.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found' };
  }

  // This endpoint is a public market-history projection. Counterparty
  // identity is private and must never be exposed; owner-scoped history is
  // served by /users/:userId/market-history after authentication.
  const result = await db.query<{
    id: number;
    asset_id: string;
    user_id: string;
    side: 'buy' | 'sell';
    order_type: CoOwnOrderType;
    limit_price_gbp: number | string | null;
    units: number;
    remaining_units: number;
    filled_units: number;
    unit_price_gbp: number | string;
    fee_gbp: number | string;
    total_gbp: number | string;
    status: CoOwnOrderStatus;
    created_at: string;
    updated_at: string;
    expires_at: string | null;
    cancel_reason: string | null;
  }>(
    `
      SELECT
        id,
        asset_id,
        user_id,
        side,
        order_type,
        limit_price_gbp,
        units,
        remaining_units,
        filled_units,
        unit_price_gbp,
        fee_gbp,
        total_gbp,
        status,
        created_at,
        updated_at,
        expires_at,
        cancel_reason
      FROM coOwn_orders
      WHERE asset_id = $1
        AND ($2::text IS NULL OR status = $2)
      ORDER BY created_at DESC
      LIMIT $3
    `,
    [assetId, status ?? null, limit]
  );

  return {
    ok: true,
    items: result.rows.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      side: row.side,
      orderType: row.order_type,
      limitPriceGbp: row.limit_price_gbp === null ? null : Number(row.limit_price_gbp),
      units: row.units,
      remainingUnits: row.remaining_units,
      filledUnits: row.filled_units,
      unitPriceGbp: Number(row.unit_price_gbp),
      feeGbp: Number(row.fee_gbp),
      totalGbp: Number(row.total_gbp),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      expiresAt: row.expires_at,
      cancelReason: row.cancel_reason,
    })),
  };
});

// ---------------------------------------------------------------------------
// GET /co-own/assets/:assetId/my-orders — authenticated, owner-scoped open
// orders for the current user on a specific asset. This is the dedicated
// endpoint the asset-detail screen uses instead of filtering a 200-item
// account-history window. Only open and partially_filled orders are returned.
// ---------------------------------------------------------------------------

app.get('/co-own/assets/:assetId/my-orders', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
  });

  const { assetId } = paramsSchema.parse(request.params);
  const { limit } = querySchema.parse(request.query);
  const userId = request.authUser.userId;

  const assetExists = await db.query('SELECT id FROM coOwn_assets WHERE id = $1 LIMIT 1', [assetId]);
  if (!assetExists.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found' };
  }

  const result = await db.query<{
    id: number;
    side: 'buy' | 'sell';
    order_type: CoOwnOrderType;
    limit_price_gbp: number | string | null;
    protection_price_gbp: number | string | null;
    units: number;
    remaining_units: number;
    filled_units: number;
    unit_price_gbp: number | string;
    fee_gbp: number | string;
    total_gbp: number | string;
    status: CoOwnOrderStatus;
    created_at: string;
    updated_at: string;
    expires_at: string | null;
    cancel_reason: string | null;
    time_in_force: 'GFD' | 'GTC90' | null;
  }>(
    `
      SELECT
        id,
        side,
        order_type,
        limit_price_gbp,
        protection_price_gbp,
        units,
        remaining_units,
        filled_units,
        unit_price_gbp,
        fee_gbp,
        total_gbp,
        status,
        created_at::text,
        updated_at::text,
        expires_at::text,
        cancel_reason,
        time_in_force
      FROM coOwn_orders
      WHERE asset_id = $1
        AND user_id = $2
        AND status IN ('open', 'partially_filled')
        AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC, id DESC
      LIMIT $3
    `,
    [assetId, userId, limit]
  );

  return {
    ok: true,
    items: result.rows.map((row) => ({
      id: row.id,
      assetId,
      side: row.side,
      orderType: row.order_type,
      limitPriceGbp: row.limit_price_gbp === null ? null : Number(row.limit_price_gbp),
      protectionPriceGbp: row.protection_price_gbp === null ? null : Number(row.protection_price_gbp),
      units: row.units,
      remainingUnits: row.remaining_units,
      filledUnits: row.filled_units,
      unitPriceGbp: Number(row.unit_price_gbp),
      feeGbp: Number(row.fee_gbp),
      totalGbp: Number(row.total_gbp),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      expiresAt: row.expires_at,
      cancelReason: row.cancel_reason,
      // Nullable on rows placed before the column existed — the client
      // renders "unknown duration", never a guessed one.
      timeInForce: row.time_in_force,
    })),
  };
});

// ---------------------------------------------------------------------------
// GET /co-own/my-orders — the aggregate counterpart of the per-asset
// my-orders: every open/partially_filled order the caller has across all
// markets, owner-scoped. Clients used to fan out per asset and silently
// missed resting orders on unheld/unwatched/unlisted markets — this is
// the complete read. `assetTitle` rides along so rows render without a
// second asset lookup.
//
// Consumer map (annotated 2026-12-18 — co-own research item 5 flagged
// this route as an orphan candidate; verification found live consumers,
// so it is NOT internal): the NATIVE client does not consume it — native
// covers open-order facts via the per-asset order reads and the
// market-history ledger. The WEB client does: fetchCoOwnMyOrders
// (web/src/lib/api/services/coown.ts) → useCoOwnOrders → the portfolio,
// asset-detail and orders workflows. This is also the ready backend for
// an account-wide activity feed (the Robinhood ACTIVITY_FEED shape) if
// one is ever wanted natively. Kept live; do not remove or repurpose
// without checking the web consumers above.
// ---------------------------------------------------------------------------

app.get('/co-own/my-orders', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(100),
  });
  const { limit } = querySchema.parse(request.query);
  const userId = request.authUser.userId;

  const result = await db.query<{
    id: number;
    asset_id: string;
    asset_title: string;
    side: 'buy' | 'sell';
    order_type: CoOwnOrderType;
    limit_price_gbp: number | string | null;
    protection_price_gbp: number | string | null;
    units: number;
    remaining_units: number;
    filled_units: number;
    unit_price_gbp: number | string;
    fee_gbp: number | string;
    total_gbp: number | string;
    status: CoOwnOrderStatus;
    created_at: string;
    updated_at: string;
    expires_at: string | null;
    cancel_reason: string | null;
    time_in_force: 'GFD' | 'GTC90' | null;
  }>(
    `
      SELECT
        o.id,
        o.asset_id,
        a.title AS asset_title,
        o.side,
        o.order_type,
        o.limit_price_gbp,
        o.protection_price_gbp,
        o.units,
        o.remaining_units,
        o.filled_units,
        o.unit_price_gbp,
        o.fee_gbp,
        o.total_gbp,
        o.status,
        o.created_at::text,
        o.updated_at::text,
        o.expires_at::text,
        o.cancel_reason,
        o.time_in_force
      FROM coOwn_orders o
      JOIN coOwn_assets a ON a.id = o.asset_id
      WHERE o.user_id = $1
        AND o.status IN ('open', 'partially_filled')
        AND (o.expires_at IS NULL OR o.expires_at > NOW())
      ORDER BY o.created_at DESC, o.id DESC
      LIMIT $2
    `,
    [userId, limit]
  );

  return {
    ok: true,
    items: result.rows.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      assetTitle: row.asset_title,
      side: row.side,
      orderType: row.order_type,
      limitPriceGbp: row.limit_price_gbp === null ? null : Number(row.limit_price_gbp),
      protectionPriceGbp: row.protection_price_gbp === null ? null : Number(row.protection_price_gbp),
      units: row.units,
      remainingUnits: row.remaining_units,
      filledUnits: row.filled_units,
      unitPriceGbp: Number(row.unit_price_gbp),
      feeGbp: Number(row.fee_gbp),
      totalGbp: Number(row.total_gbp),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      expiresAt: row.expires_at,
      cancelReason: row.cancel_reason,
      timeInForce: row.time_in_force,
    })),
  };
});

app.get('/co-own/assets/:assetId/orderbook', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(40),
    bidLimit: z.coerce.number().int().min(1).max(200).optional(),
    askLimit: z.coerce.number().int().min(1).max(200).optional(),
  });

  const { assetId } = paramsSchema.parse(request.params);
  const { limit, bidLimit, askLimit } = querySchema.parse(request.query);
  // Public route with optional auth — when the viewer is authenticated,
  // their resting orders are marked per price level (ownUnits/ownOrderCount)
  // so the ticket can highlight "mine" in the book.
  const viewerUserId = request.authUser?.userId ?? null;

  const assetExists = await db.query('SELECT id FROM coOwn_assets WHERE id = $1 LIMIT 1', [assetId]);
  if (!assetExists.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found' };
  }

  const client = await db.connect();
  let result: { rows: { side: 'buy' | 'sell'; unit_price_gbp: string; units: string; order_count: string }[] };
  let ownLevels = new Map<string, { units: number; orderCount: number }>();
  let sequencing: { snapshot_sequence: string; event_sequence: string; last_execution_timestamp: string | null } | undefined;
  try {
    await client.query('BEGIN');
    const bidRows = await client.query<{
      side: 'buy' | 'sell';
      unit_price_gbp: string;
      units: string;
      order_count: string;
    }>(
      `
        SELECT
          side,
          unit_price_gbp::text,
          SUM(remaining_units)::text AS units,
          COUNT(*)::text AS order_count
        FROM coOwn_orders
        WHERE asset_id = $1
          AND side = 'buy'
          AND status IN ('open', 'partially_filled')
          AND remaining_units > 0
          AND (expires_at IS NULL OR expires_at > NOW())
        GROUP BY side, unit_price_gbp
        ORDER BY unit_price_gbp DESC, side ASC
        LIMIT $2
      `,
      [assetId, bidLimit ?? limit]
    );

    const askRows = await client.query<{
      side: 'buy' | 'sell';
      unit_price_gbp: string;
      units: string;
      order_count: string;
    }>(
      `
        SELECT
          side,
          unit_price_gbp::text,
          SUM(remaining_units)::text AS units,
          COUNT(*)::text AS order_count
        FROM coOwn_orders
        WHERE asset_id = $1
          AND side = 'sell'
          AND status IN ('open', 'partially_filled')
          AND remaining_units > 0
          AND (expires_at IS NULL OR expires_at > NOW())
        GROUP BY side, unit_price_gbp
        ORDER BY unit_price_gbp ASC, side ASC
        LIMIT $2
      `,
      [assetId, askLimit ?? limit]
    );

    // Viewer's own resting liquidity per price level — same live-order
    // predicate as the book itself, scoped to user_id. Runs inside the
    // snapshot transaction so the marks match the aggregated levels.
    if (viewerUserId) {
      const ownRows = await client.query<{
        side: 'buy' | 'sell';
        unit_price_gbp: string;
        units: string;
        order_count: string;
      }>(
        `
          SELECT
            side,
            unit_price_gbp::text,
            SUM(remaining_units)::text AS units,
            COUNT(*)::text AS order_count
          FROM coOwn_orders
          WHERE asset_id = $1
            AND user_id = $2
            AND status IN ('open', 'partially_filled')
            AND remaining_units > 0
            AND (expires_at IS NULL OR expires_at > NOW())
          GROUP BY side, unit_price_gbp
        `,
        [assetId, viewerUserId]
      );
      ownLevels = new Map(
        ownRows.rows.map((row) => [
          `${row.side}|${Number(row.unit_price_gbp)}`,
          { units: Number(row.units), orderCount: Number(row.order_count) },
        ])
      );
    }

    const sequencingResult = await client.query<{
      snapshot_sequence: string;
      event_sequence: string;
      last_execution_timestamp: string | null;
    }>(
      `
        SELECT
          COALESCE(
            (SELECT next_sequence - 1 FROM coown_market_sequences WHERE asset_id = $1),
            0
          )::text AS snapshot_sequence,
          COALESCE(
            (SELECT MAX(market_sequence) FROM coOwn_trades WHERE asset_id = $1),
            0
          )::text AS event_sequence,
          (SELECT MAX(created_at)::text FROM coOwn_trades WHERE asset_id = $1) AS last_execution_timestamp
      `,
      [assetId]
    );
    await client.query('COMMIT');

    result = { rows: [...bidRows.rows, ...askRows.rows] };
    sequencing = sequencingResult.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  const haltState = await getOnezeMintBurnHaltState();

  const mapLevel = (row: { side: 'buy' | 'sell'; unit_price_gbp: string; units: string; order_count: string }) => {
    const own = ownLevels.get(`${row.side}|${Number(row.unit_price_gbp)}`);
    return {
      side: row.side,
      unitPriceGbp: Number(row.unit_price_gbp),
      unitPriceGbpStr: formatGbp(row.unit_price_gbp),
      units: Number(row.units),
      orderCount: Number(row.order_count),
      // The viewer's own resting liquidity at this level (0 for guests
      // and for levels where they hold no orders — never absent).
      ownUnits: own?.units ?? 0,
      ownOrderCount: own?.orderCount ?? 0,
    };
  };

  const bids = result.rows.filter((row) => row.side === 'buy').map(mapLevel);
  const asks = result.rows.filter((row) => row.side === 'sell').map(mapLevel);

  // Top-of-book spread — the same derivation /depth serves, so the two
  // market-data surfaces never disagree on the quote. Null sides when a
  // side of the book is empty (crossed books are impossible: the matching
  // engine settles any overlap immediately).
  const bestBidGbp = bids.length > 0 ? bids[0].unitPriceGbp : null;
  const bestAskGbp = asks.length > 0 ? asks[0].unitPriceGbp : null;
  const spread =
    bestBidGbp !== null && bestAskGbp !== null
      ? {
          bestBidGbp,
          bestAskGbp,
          spreadGbp: Number((bestAskGbp - bestBidGbp).toFixed(4)),
          midPriceGbp: Number(((bestBidGbp + bestAskGbp) / 2).toFixed(4)),
        }
      : { bestBidGbp, bestAskGbp, spreadGbp: null, midPriceGbp: null };

  return {
    ok: true,
    snapshotSequence: Number(sequencing?.snapshot_sequence ?? 0),
    snapshotSequenceStr: String(sequencing?.snapshot_sequence ?? 0),
    eventSequence: Number(sequencing?.event_sequence ?? 0),
    eventSequenceStr: String(sequencing?.event_sequence ?? 0),
    serverTimestamp: new Date().toISOString(),
    lastExecutionTimestamp: sequencing?.last_execution_timestamp ?? null,
    stalenessThresholdSeconds: 15,
    reconciliationState: haltState.halted ? 'reconciling' : 'reconciled',
    spread,
    bids,
    asks,
    depthLimits: {
      bid: bidLimit ?? limit,
      ask: askLimit ?? limit,
    },
  };
});

app.get('/co-own/assets/:assetId/executions', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(500).default(200),
  });
  const { assetId } = paramsSchema.parse(request.params);
  const { limit } = querySchema.parse(request.query);

  const result = await db.query<{
    id: number;
    units: number;
    unit_price_gbp: string;
    notional_gbp: string;
    created_at: string;
    settlement_status: string;
    failure_reason: string | null;
    recovery_action: string | null;
  }>(
    `
      SELECT id, units, unit_price_gbp::text, notional_gbp::text, created_at,
             settlement_status, failure_reason, recovery_action
      FROM coOwn_trades
      WHERE asset_id = $1 AND settlement_status IN ('settled', 'failed', 'reversed')
      ORDER BY created_at DESC, id DESC
      LIMIT $2
    `,
    [assetId, limit]
  );

  return {
    ok: true,
    serverTimestamp: new Date().toISOString(),
    items: result.rows.map((row) => ({
      id: row.id,
      assetId,
      units: row.units,
      unitPriceGbp: Number(row.unit_price_gbp),
      notionalGbp: Number(row.notional_gbp),
      executedAt: row.created_at,
      settlementStatus: row.settlement_status,
      failureReason: row.failure_reason,
      recoveryAction: row.recovery_action,
    })),
  };
});

// GET /co-own/executions — the market-wide public tape.
// One bounded read across every Co-Own market so clients don't fan out
// per-asset (the N+1 pattern this replaces). Counterparties and side
// are never exposed — the tape prints units, price and time only.
//
// Consumer map (annotated 2026-12-18 — co-own research item 5 flagged
// this route as an orphan candidate; verification found live consumers,
// so it is NOT internal): the NATIVE client does not consume it — the
// native asset ledger renders per-asset rows through
// /co-own/assets/:assetId/executions. The WEB client does:
// fetchCoOwnGlobalExecutions (web/src/lib/api/services/coown.ts) →
// useMarketTape → MarketTapeView. Kept live; do not remove or repurpose
// without checking the web consumers above.
app.get('/co-own/executions', async (request, reply) => {
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(500).default(100),
    assetId: z.string().min(2).max(128).optional(),
  });
  const { limit, assetId } = querySchema.parse(request.query);

  const result = await db.query<{
    id: number;
    asset_id: string;
    units: number;
    unit_price_gbp: string;
    notional_gbp: string;
    created_at: string;
    settlement_status: string;
  }>(
    `
      SELECT id, asset_id, units, unit_price_gbp::text, notional_gbp::text,
             created_at, settlement_status
      FROM coOwn_trades
      WHERE settlement_status IN ('settled', 'failed', 'reversed')
        AND ($2::text IS NULL OR asset_id = $2)
      ORDER BY created_at DESC, id DESC
      LIMIT $1
    `,
    [limit, assetId ?? null]
  );

  return {
    ok: true,
    serverTimestamp: new Date().toISOString(),
    items: result.rows.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      units: row.units,
      unitPriceGbp: Number(row.unit_price_gbp),
      notionalGbp: Number(row.notional_gbp),
      executedAt: row.created_at,
      settlementStatus: row.settlement_status,
    })),
  };
});

// ── B14: Aggregate portfolio projection ──────────────────────────────
// Returns all holdings with marks, provenance, sellable units, and
// capabilities in one bounded query — replaces the frontend's N+1
// per-holding detail calls.
app.get('/co-own/portfolio', async (request, reply) => {
  const userId = request.authUser?.userId;
  if (!userId) {
    return reply.code(401).send({ ok: false, error: 'Authentication required' });
  }
  try {
    const { getPortfolioProjection } = await import('../lib/coOwnPortfolioProjection.js');
    const result = await getPortfolioProjection(userId);
    return reply.send({ ok: true, ...result });
  } catch (error) {
    app.log.error({ err: error }, '[co-own/portfolio] projection failed');
    return reply.code(500).send({ ok: false, error: 'Portfolio projection failed' });
  }
});

// ── Portfolio valuation history (daily snapshots) ─────────────────────
// The user's own daily valuation series, written by the
// coown_portfolio_snapshot worker from the SAME projection the list above
// renders — a chart point can never disagree with the positions it
// summarises. Honesty contract:
//  - `points` are real snapshot rows only, oldest first. A missed worker
//    tick leaves the day absent; nothing here interpolates a value.
//  - `markedGbp` is null on a day where positions were held but none
//    carried a mark — the day's valuation is unknown, never £0. Clients
//    skip null points; they never draw them as zero.
//  - `firstSnapshotDate` is the honest anchor: the earliest snapshot that
//    actually exists, null when none has been captured yet.
app.get('/co-own/portfolio/history', async (request, reply) => {
  const userId = request.authUser?.userId;
  if (!userId) {
    return reply.code(401).send({ ok: false, error: 'Authentication required' });
  }
  try {
    const result = await db.query<{
      snapshot_date: string;
      marked_gbp_minor: string | number | null;
      cost_basis_gbp_minor: string | number;
      priced_positions: string | number;
      position_count: string | number;
    }>(
      `
        SELECT to_char(snapshot_date, 'YYYY-MM-DD') AS snapshot_date,
               marked_gbp_minor,
               cost_basis_gbp_minor,
               priced_positions,
               position_count
        FROM coown_portfolio_valuation_snapshots
        WHERE user_id = $1
        ORDER BY snapshot_date ASC
      `,
      [userId]
    );

    const points = result.rows.map((row) => ({
      date: row.snapshot_date,
      // GBP minor → major on the wire, matching the portfolio family's
      // major-unit money contract. Null stays null — unknown, never 0.
      markedGbp: row.marked_gbp_minor == null ? null : Number(row.marked_gbp_minor) / 100,
      costBasisGbp: Number(row.cost_basis_gbp_minor) / 100,
      pricedPositions: Number(row.priced_positions),
      positionCount: Number(row.position_count),
    }));

    return reply.send({
      ok: true,
      points,
      firstSnapshotDate: points[0]?.date ?? null,
      lastSnapshotDate: points.length > 0 ? points[points.length - 1].date : null,
    });
  } catch (error) {
    app.log.error({ err: error }, '[co-own/portfolio/history] snapshot read failed');
    return reply.code(500).send({ ok: false, error: 'Portfolio history unavailable' });
  }
});

app.get('/co-own/assets/:assetId/holdings', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(100),
  });

  const { assetId } = paramsSchema.parse(request.params);
  const { limit } = querySchema.parse(request.query);

  const result = await db.query<{
    total_holders: number;
    total_units_held: number;
  }>(
    `
      SELECT
        COUNT(*)::integer AS total_holders,
        COALESCE(SUM(units_owned), 0)::integer AS total_units_held
      FROM coOwn_holdings
      WHERE asset_id = $1
    `,
    [assetId]
  );

  return {
    ok: true,
    aggregate: {
      totalHolders: result.rows[0]?.total_holders ?? 0,
      totalUnitsHeld: result.rows[0]?.total_units_held ?? 0,
    },
  };
});

// ── Order preview (authoritative server-side) ──

app.post('/co-own/assets/:assetId/orders/preview', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const bodySchema = z.object({
    userId: z.string().min(2),
    side: z.enum(['buy', 'sell']),
    units: z.number().int().min(1).max(COOWN_POLICY.maxOrderUnits),
    // R50: bare 'market' is not a public order type — every marketable order
    // must carry a protection price. The matching engine still understands
    // 'market' for stored/internal orders; only the ingest schema narrows.
    orderType: z.enum(['limit', 'protected_market']).default('protected_market'),
    limitPriceGbp: z.number().positive().optional(),
    maxPriceGbp: z.number().positive().optional(),
    minPriceGbp: z.number().positive().optional(),
  }).superRefine((value, ctx) => {
    if (value.orderType === 'limit' && !value.limitPriceGbp) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'limitPriceGbp is required for limit orders',
        path: ['limitPriceGbp'],
      });
    }
    if (value.orderType === 'protected_market') {
      if (value.side === 'buy' && !value.maxPriceGbp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'maxPriceGbp is required for protected_market buy orders',
          path: ['maxPriceGbp'],
        });
      }
      if (value.side === 'sell' && !value.minPriceGbp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'minPriceGbp is required for protected_market sell orders',
          path: ['minPriceGbp'],
        });
      }
    }
  });

  const { assetId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body);
  const authenticatedUserId = request.authUser?.userId;
  if (!authenticatedUserId) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  if (payload.userId !== authenticatedUserId) {
    reply.code(403);
    return { ok: false, error: 'Only the authenticated user can preview orders for their account' };
  }

  const assetResult = await db.query<{
    id: string;
    unit_price_gbp: number | string;
    unit_price_stable: number | string;
    available_units: number;
    total_units: number;
    is_open: boolean;
    listing_tier: string;
  }>(
    `
      SELECT id, unit_price_gbp, unit_price_stable, available_units, total_units, is_open, listing_tier
      FROM coOwn_assets
      WHERE id = $1
    `,
    [assetId]
  );

  const asset = assetResult.rows[0];
  if (!asset) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found' };
  }

  if (!asset.is_open) {
    reply.code(409);
    return { ok: false, error: 'Co-Own asset is closed for trading' };
  }
  if (asset.listing_tier !== 'listed' && asset.listing_tier !== 'badged') {
    reply.code(409);
    return { ok: false, error: 'Co-Own asset is not live for trading yet', code: 'ASSET_NOT_LIVE' };
  }

  // B10: Apply the unified capability policy. The preview endpoint must reject
  // with the same market-state check used by the place endpoint.
  const { marketStatus: previewMarketStatus } = await resolveCoOwnMarketStatus(db, assetId);
  const previewCapabilityError = checkCoOwnCapability(previewMarketStatus, payload.side);
  if (previewCapabilityError) {
    reply.code(423);
    return { ok: false, error: previewCapabilityError.code, message: previewCapabilityError.message };
  }

  const referencePriceGbp = Number(asset.unit_price_gbp);
  if (!isValidCoOwnReferencePrice(referencePriceGbp)) {
    reply.code(409);
    return { ok: false, code: 'ASSET_PRICE_UNAVAILABLE', error: 'This item has no current reference price. Try reviewing your order again later.' };
  }
  const protectionCapGbp =
    payload.orderType === 'protected_market'
      ? payload.side === 'buy'
        ? (payload.maxPriceGbp ?? null)
        : (payload.minPriceGbp ?? null)
      : null;
  const orderPriceGbp =
    payload.orderType === 'limit'
      ? roundTo(payload.limitPriceGbp ?? referencePriceGbp, 4)
      : payload.orderType === 'protected_market' && protectionCapGbp
        ? roundTo(protectionCapGbp, 4)
        : referencePriceGbp;

  const oppositeSide = payload.side === 'buy' ? 'sell' : 'buy';
  const priceFilter =
    payload.orderType === 'limit'
      ? (payload.limitPriceGbp ?? null)
      : protectionCapGbp;
  const restingOrders = await db.query<{
    units: number;
    remaining_units: number;
    unit_price_gbp: string;
  }>(
    `
      SELECT units, remaining_units, unit_price_gbp::text
      FROM coOwn_orders
      WHERE asset_id = $1
        AND side = $2
        AND status IN ('open', 'partially_filled')
        AND (expires_at IS NULL OR expires_at > NOW())
        AND (
          $3::numeric IS NULL
          OR ($4 = 'buy' AND unit_price_gbp <= $3)
          OR ($4 = 'sell' AND unit_price_gbp >= $3)
        )
      ORDER BY
        CASE WHEN $4 = 'buy' THEN unit_price_gbp END ASC,
        CASE WHEN $4 = 'sell' THEN unit_price_gbp END DESC,
        id ASC
    `,
    [assetId, oppositeSide, priceFilter, payload.side]
  );

  // A protected order's bound is only a promise if the market can honour it. The first row the
  // query above returns is the cheapest ask this buy could lift — or the highest bid this sell
  // could hit — which is the price the bound must be measured from. A bound wider than the
  // product's band over that price is a number a client invented, so it is refused here, before
  // the reserve endpoint freezes the buyer's balance against it and before the order is placed.
  const protectionCapViolation = evaluateProtectionCap({
    side: payload.side,
    capGbp: protectionCapGbp,
    restingRows: restingOrders.rows,
  });
  if (protectionCapViolation) {
    reply.code(400);
    return {
      ok: false,
      error: protectionCapViolation.code,
      code: protectionCapViolation.code,
      message: protectionCapViolation.message,
      requestedBoundGbp: protectionCapViolation.rejectedBoundGbp,
      allowedBoundGbp: protectionCapViolation.allowedBoundGbp,
      allowedBoundGbpStr: formatGbp(protectionCapViolation.allowedBoundGbp),
    };
  }

  const canFillPrimary =
    payload.side === 'buy'
    && asset.available_units > 0
    && ((payload.orderType === 'protected_market' && (protectionCapGbp ?? 0) >= referencePriceGbp)
      || (payload.orderType === 'limit' && (payload.limitPriceGbp ?? 0) >= referencePriceGbp));
  const fillEstimate = estimateCoOwnFills({
    side: payload.side,
    units: payload.units,
    restingRows: restingOrders.rows,
    primaryUnits: canFillPrimary ? asset.available_units : 0,
    primaryPriceGbp: referencePriceGbp,
  });
  if (!fillEstimate) {
    reply.code(409);
    return { ok: false, code: 'MARKET_PRICE_UNAVAILABLE', error: 'The market price could not be verified. Try reviewing your order again.' };
  }
  const { filledUnits, remainingUnits, grossNotional, avgFillPrice, worstPrice, slippageBeyondDepth } = fillEstimate;

  const fee = roundTo(grossNotional * CO_OWN_TRADE_FEE_RATE, 4);
  const total =
    payload.side === 'buy'
      ? roundTo(grossNotional + fee, 4)
      : roundTo(Math.max(0, grossNotional - fee), 4);
  if (!Number.isFinite(fee) || !Number.isFinite(total)) {
    reply.code(409);
    return { ok: false, code: 'MARKET_PRICE_UNAVAILABLE', error: 'The order total could not be verified. Try reviewing your order again.' };
  }

  const eligibility = await evaluateMarketEligibility(db, {
    userId: payload.userId,
    market: 'co-own',
    orderNotionalGbp: grossNotional,
  });

  reply.code(200);
  return {
    ok: true,
    preview: {
      assetId,
      side: payload.side,
      units: payload.units,
      orderType: payload.orderType,
      limitPriceGbp: payload.limitPriceGbp ?? null,
      protectionPriceGbp: protectionCapGbp ?? null,
      protectionPriceGbpStr: protectionCapGbp != null ? formatGbp(protectionCapGbp) : null,
      referencePriceGbp,
      referencePriceGbpStr: formatGbp(referencePriceGbp),
      orderPriceGbp,
      orderPriceGbpStr: formatGbp(orderPriceGbp),
      estimatedFill: {
        filledUnits,
        remainingUnits: Math.max(0, remainingUnits),
        avgFillPrice,
        avgFillPriceStr: formatGbp(avgFillPrice),
        avgFillPriceGbpStr: formatGbp(avgFillPrice),
        worstPrice,
        worstPriceStr: formatGbp(worstPrice),
        worstPriceGbpStr: formatGbp(worstPrice),
        grossNotional,
        grossNotionalStr: formatGbp(grossNotional),
        grossNotionalGbpStr: formatGbp(grossNotional),
        slippageBeyondDepth,
      },
      fee,
      feeStr: formatGbp(fee),
      feeGbpStr: formatGbp(fee),
      total,
      totalStr: formatGbp(total),
      totalGbpStr: formatGbp(total),
      feeRate: CO_OWN_TRADE_FEE_RATE,
      availableUnits: asset.available_units,
      totalUnits: asset.total_units,
      eligibility: {
        allowed: eligibility.allowed,
        code: eligibility.code ?? null,
        message: eligibility.message,
      },
      binding: false,
      validUntil: new Date(Date.now() + 15_000).toISOString(),
    },
  };
});

// ── Order reservation ──

app.post('/co-own/assets/:assetId/orders/reserve', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const bodySchema = z.object({
    userId: z.string().min(2),
    side: z.enum(['buy', 'sell']),
    units: z.number().int().min(1).max(COOWN_POLICY.maxOrderUnits),
    orderType: z.enum(['limit', 'protected_market']).default('protected_market'),
    limitPriceGbp: z.number().positive().optional(),
    maxPriceGbp: z.number().positive().optional(),
    minPriceGbp: z.number().positive().optional(),
    idempotencyKey: z.string().min(8).max(140).optional(),
  }).superRefine((value, ctx) => {
    if (value.orderType === 'protected_market') {
      if (value.side === 'buy' && !value.maxPriceGbp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'maxPriceGbp is required for protected_market buy orders',
          path: ['maxPriceGbp'],
        });
      }
      if (value.side === 'sell' && !value.minPriceGbp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'minPriceGbp is required for protected_market sell orders',
          path: ['minPriceGbp'],
        });
      }
    }
  });

  const { assetId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body);
  const authenticatedUserId = request.authUser?.userId;
  if (!authenticatedUserId) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  if (payload.userId !== authenticatedUserId) {
    reply.code(403);
    return { ok: false, error: 'Only the authenticated user can reserve against their account' };
  }
  await ensureUserExists(authenticatedUserId);

  // B10: Apply the unified capability policy. The reserve endpoint must reject
  // with the same market-state check used by the preview and place endpoints.
  const {
    marketStatus: reserveMarketStatus,
    lockupEndsAt: reserveLockupEndsAt,
    availableUnits: reserveAvailableUnits,
  } = await resolveCoOwnMarketStatus(db, assetId);
  // FIN-07 / SEP21-FIN-E: a live lockup rejects with a named error, not a
  // generic capability denial — but the lockup binds SECONDARY resale only.
  // A sell reservation can only ever fund a resale, so it is always refused;
  // a buy is refused only when the primary pool is empty (a buy that cannot
  // draw available_units could execute solely as a secondary fill).
  const reserveLockupError = coOwnLockupCapabilityError(reserveLockupEndsAt);
  const reserveBuyDrawsPrimary = payload.side === 'buy' && reserveAvailableUnits > 0;
  if (reserveLockupError && !reserveBuyDrawsPrimary) {
    reply.code(423);
    return { ok: false, error: reserveLockupError.code, message: reserveLockupError.message };
  }
  const reserveCapabilityError = checkCoOwnCapability(reserveMarketStatus, payload.side);
  if (reserveCapabilityError) {
    reply.code(423);
    return { ok: false, error: reserveCapabilityError.code, message: reserveCapabilityError.message };
  }

  const reservationIdempotencyHash = payload.idempotencyKey
    ? hashCoOwnReservationPayload({
        side: payload.side,
        units: payload.units,
        orderType: payload.orderType,
        limitPriceGbp: payload.limitPriceGbp ?? null,
        maxPriceGbp: payload.maxPriceGbp ?? null,
        minPriceGbp: payload.minPriceGbp ?? null,
      })
    : null;

  if (payload.idempotencyKey && reservationIdempotencyHash) {
    const idempotentResponse = await getCoOwnReservationIdempotentResponse(db, {
      assetId,
      userId: payload.userId,
      idempotencyKey: payload.idempotencyKey,
      requestHash: reservationIdempotencyHash,
    });
    if (idempotentResponse) {
      reply.code(200);
      return idempotentResponse;
    }
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Claim the idempotency key INSIDE the transaction before any mutation.
    // The pre-transaction read above is only a fast path: two concurrent
    // same-key requests can both miss it, and the losing transaction's
    // expire UPDATE below would then retire the winner's fresh 'active'
    // reservation while the stored response still references it. A losing
    // claim replays the winner's stored response and returns BEFORE the
    // expire UPDATE runs, so the winner's reservation is never expired by
    // its own retry.
    let reservationIdempotencyClaimed = false;
    if (payload.idempotencyKey && reservationIdempotencyHash) {
      const claim = await claimCoOwnReservationIdempotencyKey(client, {
        assetId,
        userId: payload.userId,
        idempotencyKey: payload.idempotencyKey,
        requestHash: reservationIdempotencyHash,
      });

      if (claim.status === 'replay') {
        await client.query('COMMIT');
        reply.code(200);
        return claim.responseBody;
      }

      if (claim.status === 'in_progress') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'IDEMPOTENCY_IN_PROGRESS',
          message: 'A reservation with this idempotency key is still in progress. Retry to fetch the result.',
        };
      }

      reservationIdempotencyClaimed = true;
    }

    // Canonical lock order for the co-own money path — asset row, then the
    // wallet row, then this user's reservation rows (the same
    // wallet-then-reservations discipline computeSpendableOnezeUnits and
    // every spendable caller uses). The stale-reservation expire UPDATE
    // takes row locks on reservation rows, so it must run AFTER the asset
    // and wallet locks: previously it ran first (reservations → asset →
    // wallet), which deadlocks against both the placement route
    // (asset → reservation) and spendable callers (wallet → reservations).
    const assetResult = await client.query<{
      id: string;
      unit_price_gbp: number | string;
      available_units: number;
      is_open: boolean;
      listing_tier: string;
    }>(
      `SELECT id, unit_price_gbp, available_units, is_open, listing_tier FROM coOwn_assets WHERE id = $1 FOR UPDATE`,
      [assetId]
    );
    const asset = assetResult.rows[0];
    if (!asset) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Co-Own asset not found' };
    }
    if (!asset.is_open) {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Co-Own asset is closed for trading' };
    }
    if (asset.listing_tier !== 'listed' && asset.listing_tier !== 'badged') {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Co-Own asset is not live for trading yet', code: 'ASSET_NOT_LIVE' };
    }

    // Buy side locks the wallet BEFORE the reservation rows below. Sell
    // side has no wallet in play — its holding row is locked after the
    // expire UPDATE (reservations → holdings, canonical).
    let reservationWallet: { oneze_balance_units: string } | null = null;
    if (payload.side === 'buy') {
      const walletResult = await client.query<{ oneze_balance_units: string }>(
        `SELECT oneze_balance_units::text FROM wallets WHERE user_id = $1 FOR UPDATE`,
        [payload.userId]
      );
      reservationWallet = walletResult.rows[0] ?? null;
      if (!reservationWallet) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Wallet not found' };
      }
    }

    await client.query(
      `
        UPDATE coown_order_reservations
        SET status = 'expired', updated_at = NOW()
        WHERE user_id = $1 AND asset_id = $2 AND status = 'active'
      `,
      [payload.userId, assetId]
    );

    const referencePriceGbp = Number(asset.unit_price_gbp);
    const protectionCapGbp =
      payload.orderType === 'protected_market'
        ? payload.side === 'buy'
          ? (payload.maxPriceGbp ?? null)
          : (payload.minPriceGbp ?? null)
        : null;
    const orderPriceGbp =
      payload.orderType === 'limit'
        ? roundTo(payload.limitPriceGbp ?? referencePriceGbp, 4)
        : payload.orderType === 'protected_market' && protectionCapGbp
          ? roundTo(protectionCapGbp, 4)
          : referencePriceGbp;
    const grossNotional = roundTo(payload.units * orderPriceGbp, 4);
    const fee = roundTo(grossNotional * CO_OWN_TRADE_FEE_RATE, 4);
    const total = payload.side === 'buy' ? roundTo(grossNotional + fee, 4) : roundTo(Math.max(0, grossNotional - fee), 4);

    let reserved1zeUnits = 0;
    let reservedUnits = 0;

    if (payload.side === 'buy') {
      // FIN-02: the reservation holds 1ZE units priced by the same versioned
      // GBP→1ZE settlement quote the trade will settle with — the reserved
      // amount and the eventual debit can never disagree about the rate.
      const settlementRate = await resolveCoOwnSettlementRateContext(client);
      reserved1zeUnits = computeCoOwnSettlementUnits(settlementRate, {
        notionalGbp: grossNotional,
        feeGbp: fee,
      }).buyerDebitUnits;

      // The wallet row was locked FOR UPDATE above — before the reservation
      // expire/read — in the canonical wallet → reservations order.
      const wallet = reservationWallet!;

      const otherReservedResult = await client.query<{ total: string }>(
        `
          SELECT COALESCE(SUM(reserved_1ze_units), 0)::text AS total
          FROM coown_order_reservations
          WHERE user_id = $1 AND status IN ('active', 'placed')
            AND (expires_at IS NULL OR expires_at > NOW())
        `,
        [payload.userId]
      );
      const otherReservedUnits = Number(otherReservedResult.rows[0]?.total ?? 0);
      const availableUnits = Number(wallet.oneze_balance_units) - otherReservedUnits;

      if (availableUnits < reserved1zeUnits) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Insufficient 1ZE balance. Required: ${(reserved1zeUnits / 1000).toFixed(2)} 1ZE, available: ${(availableUnits / 1000).toFixed(2)} 1ZE`,
          code: 'INSUFFICIENT_1ZE',
        };
      }
    } else {
      reservedUnits = payload.units;
      const holdingResult = await client.query<{ units_owned: number }>(
        `SELECT units_owned FROM coOwn_holdings WHERE user_id = $1 AND asset_id = $2 FOR UPDATE`,
        [payload.userId, assetId]
      );
      const holding = holdingResult.rows[0];
      const unitsOwned = holding?.units_owned ?? 0;

      const otherReservedResult = await client.query<{ total: number }>(
        `
          SELECT COALESCE(SUM(reserved_units), 0) AS total
          FROM coown_order_reservations
          WHERE user_id = $1 AND asset_id = $2 AND status IN ('active', 'placed')
            AND (expires_at IS NULL OR expires_at > NOW())
        `,
        [payload.userId, assetId]
      );
      const otherReservedUnits = Number(otherReservedResult.rows[0]?.total ?? 0);
      const availableUnits = unitsOwned - otherReservedUnits;

      if (availableUnits < reservedUnits) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Insufficient units to sell. Required: ${reservedUnits}, available: ${availableUnits}`,
          code: 'INSUFFICIENT_UNITS',
        };
      }
    }

    const reservationId = `res_${crypto.randomUUID()}`;
    const expiresAt = new Date(Date.now() + CO_OWN_RESERVATION_TTL_MS);

    await client.query(
      `
        INSERT INTO coown_order_reservations (
          id, user_id, asset_id, side,
          reserved_1ze_units, reserved_units,
          reference_price_gbp, estimated_total_gbp, estimated_fee_gbp,
          expires_at, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active')
      `,
      [
        reservationId,
        payload.userId,
        assetId,
        payload.side,
        reserved1zeUnits,
        reservedUnits,
        referencePriceGbp,
        total,
        fee,
        expiresAt,
      ]
    );

    reply.code(201);
    const reservationResponseBody = {
      ok: true,
      reservation: {
        id: reservationId,
        assetId,
        userId: payload.userId,
        side: payload.side,
        reserved1zeUnits,
        reserved1zeUnitsStr: String(reserved1zeUnits),
        reservedUnits,
        referencePriceGbp,
        referencePriceGbpStr: formatGbp(referencePriceGbp),
        estimatedTotalGbp: total,
        estimatedTotalGbpStr: formatGbp(total),
        estimatedFeeGbp: fee,
        estimatedFeeGbpStr: formatGbp(fee),
        expiresAt: expiresAt.toISOString(),
        status: 'active',
      },
    };

    if (reservationIdempotencyClaimed && payload.idempotencyKey && reservationIdempotencyHash) {
      // Completes the claimed row in this same transaction — the stored
      // response commits atomically with the reservation INSERT above.
      await completeCoOwnReservationIdempotencyClaim(client, {
        assetId,
        userId: payload.userId,
        idempotencyKey: payload.idempotencyKey,
        requestHash: reservationIdempotencyHash,
        responseStatus: 201,
        responseBody: reservationResponseBody,
      });
    }

    await client.query('COMMIT');

    return reservationResponseBody;
  } catch (error) {
    await client.query('ROLLBACK');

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
    return {
      ok: false,
      error: `Unable to reserve order: ${(error as Error).message}`,
    };
  } finally {
    client.release();
  }
});

// Cancel a reservation (release the held funds/units)
app.delete('/co-own/assets/:assetId/orders/reserve/:reservationId', async (request, reply) => {
  const paramsSchema = z.object({
    assetId: z.string().min(2),
    reservationId: z.string().min(8),
  });
  const { assetId, reservationId } = paramsSchema.parse(request.params);

  const actorUserId = request.authUser?.userId;
  if (!actorUserId) {
    reply.code(401);
    return { ok: false, error: 'Authentication required to cancel a reservation' };
  }

  const result = await db.query(
    `
      UPDATE coown_order_reservations
      SET status = 'cancelled', updated_at = NOW()
      WHERE id = $1 AND asset_id = $2 AND user_id = $3 AND status = 'active'
      RETURNING id
    `,
    [reservationId, assetId, actorUserId]
  );

  if (result.rows.length === 0) {
    const existing = await db.query<{ user_id: string; status: string }>(
      `SELECT user_id, status FROM coown_order_reservations WHERE id = $1 AND asset_id = $2`,
      [reservationId, assetId]
    );
    if (existing.rows[0] && existing.rows[0].user_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Only the reservation owner can cancel it' };
    }
    reply.code(404);
    return { ok: false, error: 'Reservation not found or already released' };
  }

  reply.code(200);
  return { ok: true, reservationId };
});

app.post('/co-own/assets/:assetId/orders', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const bodySchema = z.object({
    userId: z.string().min(2),
    side: z.enum(['buy', 'sell']),
    units: z.number().int().min(1).max(COOWN_POLICY.maxOrderUnits),
    orderType: z.enum(['limit', 'protected_market']).default('protected_market'),
    limitPriceGbp: z.number().positive().optional(),
    maxPriceGbp: z.number().positive().optional(),
    minPriceGbp: z.number().positive().optional(),
    reservationId: z.string().min(8).max(160),
    idempotencyKey: z.string().min(8).max(140).optional(),
    timeInForce: z.enum(['GFD', 'GTC90']).optional().default('GFD'),
  }).superRefine((value, ctx) => {
    if (value.orderType === 'limit' && !value.limitPriceGbp) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'limitPriceGbp is required for limit orders',
        path: ['limitPriceGbp'],
      });
    }

    if (value.orderType === 'protected_market') {
      if (value.limitPriceGbp !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'protected_market orders use maxPriceGbp/minPriceGbp, not limitPriceGbp',
          path: ['limitPriceGbp'],
        });
      }
      if (value.side === 'buy' && !value.maxPriceGbp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'maxPriceGbp is required for protected_market buy orders',
          path: ['maxPriceGbp'],
        });
      }
      if (value.side === 'sell' && !value.minPriceGbp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'minPriceGbp is required for protected_market sell orders',
          path: ['minPriceGbp'],
        });
      }
    }
  });

  const { assetId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body);
  const authenticatedUserId = request.authUser?.userId;
  if (!authenticatedUserId) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  if (payload.userId !== authenticatedUserId) {
    reply.code(403);
    return { ok: false, error: 'Only the authenticated user can place orders against their account' };
  }
  await ensureUserExists(authenticatedUserId);

  const idempotencyRequestHash = payload.idempotencyKey
    ? hashCoOwnOrderPayload({
        side: payload.side,
        units: payload.units,
        orderType: payload.orderType,
        limitPriceGbp: payload.limitPriceGbp ?? null,
        maxPriceGbp: payload.maxPriceGbp ?? null,
        minPriceGbp: payload.minPriceGbp ?? null,
        reservationId: payload.reservationId,
        timeInForce: payload.timeInForce ?? null,
      })
    : null;

  if (payload.idempotencyKey && idempotencyRequestHash) {
    const idempotentResponse = await getCoOwnOrderIdempotentResponse(db, {
      assetId,
      userId: payload.userId,
      idempotencyKey: payload.idempotencyKey,
      requestHash: idempotencyRequestHash,
    });
    if (idempotentResponse) {
      reply.code(200);
      return idempotentResponse;
    }
  }
  const tradingHaltState = await getOnezeMintBurnHaltState();
  if (tradingHaltState.halted) {
    reply.code(423);
    return {
      ok: false,
      error: 'Co-Own trading is paused while 1ZE reconciliation is in progress',
      code: 'CO_OWN_RECONCILIATION_HALT',
    };
  }

  const client = await db.connect();
  let amlAlert: { alertId: string; status: string } | null = null;
  try {
    await client.query('BEGIN');

    if (payload.idempotencyKey && idempotencyRequestHash) {
      const commandInsert = await client.query<{ id: string; status: string }>(
        `
          INSERT INTO coown_order_commands (asset_id, actor_id, idempotency_key, request_hash, status)
          VALUES ($1, $2, $3, $4, 'pending')
          ON CONFLICT (asset_id, actor_id, idempotency_key) DO NOTHING
          RETURNING id, status
        `,
        [assetId, payload.userId, payload.idempotencyKey, idempotencyRequestHash]
      );

      if (commandInsert.rows.length === 0) {
        const existingCommand = await client.query<{
          request_hash: string;
          status: string;
          order_id: string | null;
          response_status: number | null;
          response_body: Record<string, unknown> | null;
        }>(
          `
            SELECT request_hash, status, order_id, response_status, response_body
            FROM coown_order_commands
            WHERE asset_id = $1 AND actor_id = $2 AND idempotency_key = $3
            LIMIT 1
            FOR UPDATE
          `,
          [assetId, payload.userId, payload.idempotencyKey]
        );

        const existing = existingCommand.rows[0];
        if (existing && existing.request_hash !== idempotencyRequestHash) {
          throw createApiError(
            'IDEMPOTENCY_KEY_REUSED',
            'Idempotency key was already used with a different order payload'
          );
        }
        if (existing && (existing.status === 'acknowledged' || existing.status === 'completed')) {
          await client.query('ROLLBACK');
          reply.code(existing.response_status ?? 200);
          return {
            ok: true,
            status: 'acknowledged',
            ...(existing.response_body as Record<string, unknown> ?? {}),
          };
        }

        if (existing && existing.status === 'pending') {
          await client.query('ROLLBACK');
          reply.code(202);
          return { ok: true, status: 'processing' };
        }
      }
    }

    const assetResult = await client.query<{
      id: string;
      issuer_id: string;
      total_units: number;
      available_units: number;
      unit_price_gbp: number | string;
      unit_price_stable: number | string;
      holders: number;
      volume_24h_gbp: number | string;
      is_open: boolean;
      listing_tier: string;
    }>(
      `
        SELECT
          id,
          issuer_id,
          total_units,
          available_units,
          unit_price_gbp,
          unit_price_stable,
          holders,
          volume_24h_gbp,
          is_open,
          listing_tier
        FROM coOwn_assets
        WHERE id = $1
        FOR UPDATE
      `,
      [assetId]
    );

    const asset = assetResult.rows[0];
    if (!asset) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Co-Own asset not found' };
    }

    if (!asset.is_open) {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Co-Own asset is closed for trading' };
    }
    if (asset.listing_tier !== 'listed' && asset.listing_tier !== 'badged') {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Co-Own asset is not live for trading yet', code: 'ASSET_NOT_LIVE' };
    }

    // B10: Apply the unified capability policy. The place endpoint uses the
    // same market-status check as the preview endpoint.
    const {
      marketStatus: placeMarketStatus,
      lockupEndsAt: placeLockupEndsAt,
      lockupActive: placeLockupActive,
    } = await resolveCoOwnMarketStatus(client, assetId);
    // FIN-07 / SEP21-FIN-E: the contractual lockup binds SECONDARY resale
    // only (migration 279: "date after which secondary-market resale is
    // permitted"). A sell order is always a resale → refused. A buy is
    // refused only when the primary pool is empty — while available_units
    // remain, the buy executes exclusively as a primary issuance purchase
    // (secondary matching is suppressed below), exactly like a DRIP
    // reinvestment buy drawing the same pool.
    const placeLockupError = coOwnLockupCapabilityError(placeLockupEndsAt);
    const placeBuyDrawsPrimary = payload.side === 'buy' && asset.available_units > 0;
    if (placeLockupError && !placeBuyDrawsPrimary) {
      await client.query('ROLLBACK');
      reply.code(423);
      return { ok: false, error: placeLockupError.code, message: placeLockupError.message };
    }
    const placeCapabilityError = checkCoOwnCapability(placeMarketStatus, payload.side);
    if (placeCapabilityError) {
      await client.query('ROLLBACK');
      reply.code(423);
      return { ok: false, error: placeCapabilityError.code, message: placeCapabilityError.message };
    }

    // SEP21-FIN-E: secondary (holder→holder) matching only runs while the
    // secondary market is actually open — 'trading' with no lockup in force.
    // During the offering phase or a lockup, an incoming buy fills solely
    // from the primary available_units pool; a resting-order match there
    // would be a secondary resale the contract does not yet permit.
    const secondaryMatchingOpen = placeMarketStatus === 'trading' && !placeLockupActive;

    // FIN-02: resolve the versioned GBP→1ZE settlement rate once for this
    // execution — the reservation check, every fill leg, and the resting
    // reservation top-ups all price at this rate.
    const settlementRate = await resolveCoOwnSettlementRateContext(client);

    const referencePriceGbp = Number(asset.unit_price_gbp);
    const protectionCapGbp =
      payload.orderType === 'protected_market'
        ? payload.side === 'buy'
          ? (payload.maxPriceGbp ?? null)
          : (payload.minPriceGbp ?? null)
        : null;
    const proposedUnitPrice =
      payload.orderType === 'limit'
        ? roundTo(payload.limitPriceGbp ?? referencePriceGbp, 4)
        : payload.orderType === 'protected_market' && protectionCapGbp
          ? roundTo(protectionCapGbp, 4)
          : referencePriceGbp;
    const proposedNotionalGbp = roundTo(Math.max(0, payload.units) * proposedUnitPrice, 4);
    const proposedFeeGbp = roundTo(proposedNotionalGbp * CO_OWN_TRADE_FEE_RATE, 4);
    const requiredBuyReservationUnits = payload.side === 'buy'
      ? computeCoOwnSettlementUnits(settlementRate, {
          notionalGbp: proposedNotionalGbp,
          feeGbp: proposedFeeGbp,
        }).buyerDebitUnits
      : 0;

    // SEP21-FIN-D: canonical transaction-wide wallet order —
    // asset (held above) → ALL participating wallets in one wallet-id-ordered
    // scan → reservations → holdings. Counterparty wallets are discovered
    // from the resting book BEFORE any wallet lock is taken: an actor-only
    // wallet lock acquired up front could not be "re-sorted" by
    // applyCoOwnTransfer, and two opposite-direction placements on different
    // assets deadlocked (40P01) exactly there. The discovery read is
    // deliberately UNLOCKED — the asset row lock serializes book inserts,
    // and cancel/expiry only shrink the matchable set, so the locked wallet
    // set is always a superset of whatever the FOR UPDATE scan below can
    // touch. The issuer wallet is included for buys because a primary-pool
    // fill credits it.
    const participantUserIds = new Set<string>([payload.userId]);
    if (payload.side === 'buy') {
      participantUserIds.add(asset.issuer_id);
    }
    if (secondaryMatchingOpen) {
      const counterpartyResult = await client.query<{ user_id: string }>(
        `
          SELECT user_id
          FROM coOwn_orders
          WHERE asset_id = $1
            AND side = $2
            AND status IN ('open', 'partially_filled')
            AND (expires_at IS NULL OR expires_at > NOW())
            AND user_id <> $5
            AND (
              $3::numeric IS NULL
              OR (
                $4 = 'buy' AND unit_price_gbp <= $3
              )
              OR (
                $4 = 'sell' AND unit_price_gbp >= $3
              )
            )
        `,
        [
          assetId,
          payload.side === 'buy' ? 'sell' : 'buy',
          payload.orderType === 'limit'
            ? (payload.limitPriceGbp ?? null)
            : payload.orderType === 'protected_market'
              ? (protectionCapGbp ?? null)
              : null,
          payload.side,
          payload.userId,
        ]
      );
      for (const row of counterpartyResult.rows) {
        participantUserIds.add(row.user_id);
      }
    }
    // Single canonical wallet acquisition — every settlement party in
    // wallets.id order, before any reservation row is locked. A missing
    // actor wallet is tolerated here: buy fills surface WALLET_NOT_FOUND at
    // settlement, same as before.
    await lockCoOwnWalletsForUsers(client, [...participantUserIds]);

    const reservationResult = await client.query<{
      id: string;
      user_id: string;
      asset_id: string;
      side: 'buy' | 'sell';
      reserved_1ze_units: string;
      reserved_units: number;
      expires_at: string;
      status: string;
    }>(
      `
        SELECT
          id,
          user_id,
          asset_id,
          side,
          reserved_1ze_units::text,
          reserved_units,
          expires_at::text,
          status
        FROM coown_order_reservations
        WHERE id = $1
        FOR UPDATE
      `,
      [payload.reservationId]
    );
    const reservation = reservationResult.rows[0];
    const reservationMismatch = !reservation
      || reservation.user_id !== payload.userId
      || reservation.asset_id !== assetId
      || reservation.side !== payload.side
      || reservation.status !== 'active'
      || Date.parse(reservation.expires_at) <= Date.now();
    if (reservationMismatch) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'Order reservation is missing, expired, or does not match this order',
        code: 'CO_OWN_RESERVATION_INVALID',
      };
    }

    const reservationIsInsufficient = payload.side === 'buy'
      ? Number(reservation.reserved_1ze_units) < requiredBuyReservationUnits
      : Number(reservation.reserved_units) < payload.units;
    if (reservationIsInsufficient) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'Reserved funds or units do not cover this order obligation',
        code: 'CO_OWN_RESERVATION_INSUFFICIENT',
      };
    }

    // SEP21-FIN-F: the shared pre-settlement trading policy — the same
    // reconciliation-halt / active-exit / market-eligibility / wallet
    // settlement-capability gates the DRIP worker applies — revalidated
    // inside this transaction before any wallet effect. Halt and exit are
    // re-checked here because they can flip mid-transaction (the halt flag
    // lives in Redis; the earlier lifecycle gate already covered the common
    // case).
    const tradingPolicyDenial = await evaluateCoOwnTradingPolicy(client, {
      assetId,
      buyerUserId: payload.userId,
      orderNotionalGbp: proposedNotionalGbp,
      deps: { getHaltState: getOnezeMintBurnHaltState },
    });
    if (tradingPolicyDenial) {
      await client.query('ROLLBACK');

      if (tradingPolicyDenial.reason === 'market_ineligible') {
        await appendComplianceAuditSafe(request, {
          eventType: 'co-own.order.blocked.eligibility',
          subjectUserId: payload.userId,
          payload: {
            assetId,
            side: payload.side,
            units: payload.units,
            orderType: payload.orderType,
            orderNotionalGbp: proposedNotionalGbp,
            code: tradingPolicyDenial.code,
            message: tradingPolicyDenial.message,
          },
        });
      } else if (tradingPolicyDenial.reason === 'wallet_capability') {
        await appendComplianceAuditSafe(request, {
          eventType: 'co-own.order.blocked.wallet_capability',
          subjectUserId: payload.userId,
          payload: {
            assetId,
            side: payload.side,
            units: payload.units,
            orderType: payload.orderType,
            orderNotionalGbp: proposedNotionalGbp,
            capability: 'settlement',
            code: tradingPolicyDenial.code,
            reason: tradingPolicyDenial.message,
          },
        });
      }

      reply.code(tradingPolicyDenial.statusCode);
      return {
        ok: false,
        error: tradingPolicyDenial.message,
        code: tradingPolicyDenial.code,
      };
    }

    const preTradeAml = await evaluateAmlRisk(client, {
      userId: payload.userId,
      market: 'co-own',
      amountGbp: proposedNotionalGbp,
      counterpartyUserId: asset.issuer_id,
    });

    if (preTradeAml.shouldBlock) {
      await client.query('ROLLBACK');

      if (preTradeAml.shouldCreateAlert) {
        amlAlert = await createAmlAlert(db, {
          userId: payload.userId,
          relatedUserId: asset.issuer_id,
          market: 'co-own',
          eventType: 'trade',
          amountGbp: proposedNotionalGbp,
          referenceId: `${assetId}:pretrade`,
          ruleCode: 'AML_PRE_TRADE_BLOCK',
          notes: 'Co-Own order blocked by AML pre-trade evaluation',
          context: {
            assetId,
            side: payload.side,
            units: payload.units,
            orderType: payload.orderType,
          },
          assessment: preTradeAml,
        });
      }

      await appendComplianceAuditSafe(request, {
        eventType: 'co-own.order.blocked.aml',
        subjectUserId: payload.userId,
        payload: {
          assetId,
          side: payload.side,
          units: payload.units,
          orderType: payload.orderType,
          orderNotionalGbp: proposedNotionalGbp,
          riskScore: preTradeAml.riskScore,
          riskLevel: preTradeAml.riskLevel,
          alertId: amlAlert?.alertId ?? null,
        },
      });

      reply.code(403);
      return {
        ok: false,
        error: 'Order blocked by AML controls. Please contact support for review.',
        code: 'AML_BLOCKED',
        riskLevel: preTradeAml.riskLevel,
        alertId: amlAlert?.alertId ?? null,
      };
    }

    if (payload.side === 'sell') {
      const sellerHolding = await getCoOwnHoldingForUpdate(client, payload.userId, assetId);
      const sellerUnits = sellerHolding?.units_owned ?? 0;
      if (sellerUnits < payload.units) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Insufficient units to sell. Available: ${sellerUnits}`,
        };
      }
    }

    const orderPriceGbp =
      payload.orderType === 'limit'
        ? roundTo(payload.limitPriceGbp ?? referencePriceGbp, 4)
        : payload.orderType === 'protected_market' && protectionCapGbp
          ? roundTo(protectionCapGbp, 4)
          : referencePriceGbp;

    const orderExpiryDate = payload.timeInForce === 'GTC90'
      ? new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
      : (() => {
          // GFD: end of the current trading day (UTC midnight of the next day).
          const endOfDay = new Date();
          endOfDay.setUTCHours(24, 0, 0, 0);
          return endOfDay;
        })();
    const orderExpiresAt = orderExpiryDate.toISOString();

    const orderMarketSeq = await allocateMarketSequence(client, assetId);

    const touchedOpposingLevels = new Map<string, { side: 'buy' | 'sell'; price: number }>();
    let lastMarketSeq = orderMarketSeq;

    const orderResult = await client.query<{
      id: number;
      side: 'buy' | 'sell';
      units: number;
      remaining_units: number;
      filled_units: number;
      unit_price_gbp: string;
      fee_gbp: string;
      total_gbp: string;
      created_at: string;
    }>(
      `
        INSERT INTO coOwn_orders (
          asset_id,
          user_id,
          side,
          order_type,
          limit_price_gbp,
          protection_price_gbp,
          units,
          remaining_units,
          filled_units,
          unit_price_gbp,
          fee_gbp,
          total_gbp,
          expires_at,
          updated_at,
          status,
          market_sequence,
          time_in_force
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 0, $8, 0, 0, $9, NOW(), 'open', $10, $11)
        RETURNING id, side, units, remaining_units, filled_units, unit_price_gbp::text, fee_gbp::text, total_gbp::text, created_at
      `,
      [
        assetId,
        payload.userId,
        payload.side,
        payload.orderType,
        payload.orderType === 'limit' ? payload.limitPriceGbp : null,
        payload.orderType === 'protected_market' ? (protectionCapGbp ?? null) : null,
        payload.units,
        orderPriceGbp,
        orderExpiresAt,
        orderMarketSeq,
        payload.timeInForce,
      ]
    );

    const incomingOrderId = orderResult.rows[0].id;

    await client.query(
      `
        UPDATE coown_order_reservations
        SET status = 'placed', placed_order_id = $2, expires_at = $3, updated_at = NOW()
        WHERE id = $1 AND status = 'active'
      `,
      [payload.reservationId, incomingOrderId, orderExpiresAt]
    );
    let remainingUnits = payload.units;
    let filledUnits = 0;
    let tradedNotionalGbp = 0;
    let tradedFeeGbp = 0;
    let lastExecutionPriceGbp: number | null = null;
    let nextAvailableUnits = asset.available_units;

    // Expire old resting orders inside the same transaction that reads the
    // book. This prevents a GFD/GTC90 order from matching after its deadline
    // and releases the exact reservation once, before liquidity is selected.
    // C2: each expiry also appends a durable domain-outbox event (same shape
    // the 30s sweep emits) so the drain pipeline can notify the order owner —
    // before this, inline expiries were silent while sweep expiries dead-
    // lettered.
    const expiredOrderRows = await client.query<{
      id: number;
      user_id: string;
      side: 'buy' | 'sell';
      remaining_units: number;
      unit_price_gbp: string;
    }>(
      `
        SELECT id, user_id, side, remaining_units, unit_price_gbp::text
        FROM coOwn_orders
        WHERE asset_id = $1
          AND status IN ('open', 'partially_filled')
          AND expires_at IS NOT NULL
          AND expires_at <= NOW()
        ORDER BY id ASC
        FOR UPDATE
      `,
      [assetId],
    );
    if (expiredOrderRows.rows.length > 0) {
      const expiredIds = expiredOrderRows.rows.map((row) => row.id);
      await client.query(
        `
          UPDATE coOwn_orders
          SET remaining_units = 0, status = 'cancelled', cancel_reason = 'expired', updated_at = NOW()
          WHERE id = ANY($1::bigint[])
            AND status IN ('open', 'partially_filled')
        `,
        [expiredIds],
      );
      await client.query(
        `
          UPDATE coown_order_reservations
          SET status = 'expired', reserved_1ze_units = 0, reserved_units = 0, updated_at = NOW()
          WHERE placed_order_id = ANY($1::bigint[])
            AND status = 'placed'
        `,
        [expiredIds],
      );

      const expiredAtIso = new Date().toISOString();
      for (const expiredOrder of expiredOrderRows.rows) {
        await appendDomainEvent(client, {
          aggregateType: 'coown_order',
          aggregateId: `coown_order:${assetId}:${expiredOrder.id}`,
          eventType: 'coown.order.expired',
          payload: {
            assetId,
            orderId: expiredOrder.id,
            userId: expiredOrder.user_id,
            side: expiredOrder.side,
            expiredQuantity: expiredOrder.remaining_units,
            unitPriceGbp: Number(expiredOrder.unit_price_gbp),
            reason: 'expired',
            timestamp: expiredAtIso,
          },
          actorId: expiredOrder.user_id,
          idempotencyKey: `coown_order_expired_${expiredOrder.id}`,
          deduplicationKey: `coown_order_expired_${expiredOrder.id}`,
        });
      }
    }

    // SEP21-FIN-E: when the secondary market is not open (offering phase or
    // an active lockup), the resting book is not scanned and no secondary
    // fill can settle — the incoming order can only draw the primary pool
    // below. applyCoOwnTransfer's kind-aware lockup backstop is the second
    // line of defense for anything that still slips through.
    const restingOrders = secondaryMatchingOpen
      ? await client.query<{
      id: number;
      user_id: string;
      side: 'buy' | 'sell';
      status: CoOwnOrderStatus;
      units: number;
      remaining_units: number;
      filled_units: number;
      unit_price_gbp: string;
      fee_gbp: string;
          total_gbp: string;
      expires_at: string | null;
    }>(
      `
        SELECT
          id,
          user_id,
          side,
          status,
          units,
          remaining_units,
          filled_units,
          unit_price_gbp::text,
          fee_gbp::text,
          total_gbp::text,
          expires_at::text
        FROM coOwn_orders
        WHERE asset_id = $1
          AND side = $2
          AND status IN ('open', 'partially_filled')
          AND (expires_at IS NULL OR expires_at > NOW())
          AND id <> $3
          AND user_id <> $6
          AND (
            $4::numeric IS NULL
            OR (
              $5 = 'buy' AND unit_price_gbp <= $4
            )
            OR (
              $5 = 'sell' AND unit_price_gbp >= $4
            )
          )
        ORDER BY
          CASE WHEN $5 = 'buy' THEN unit_price_gbp END ASC,
          CASE WHEN $5 = 'sell' THEN unit_price_gbp END DESC,
          id ASC
        FOR UPDATE
      `,
      [
        assetId,
        payload.side === 'buy' ? 'sell' : 'buy',
        incomingOrderId,
        payload.orderType === 'limit'
          ? (payload.limitPriceGbp ?? null)
          : payload.orderType === 'protected_market'
            ? (protectionCapGbp ?? null)
            : null,
        payload.side,
        payload.userId,
      ]
    )
    : { rows: [] as never[], rowCount: 0 };

    // C2: resting-order fill outcomes collected inside the match loop and
    // flushed to the domain outbox after it — one event per resting order
    // per incoming order, never one per sub-fill.
    const restingOrderEvents: Array<{
      orderId: number;
      userId: string;
      side: 'buy' | 'sell';
      eventType: 'coown.order.filled' | 'coown.order.partially_filled';
      filledUnits: number;
      totalFilledUnits: number;
      remainingUnits: number;
      unitPriceGbp: number;
    }> = [];

    for (const resting of restingOrders.rows) {
      if (remainingUnits <= 0) {
        break;
      }

      const restingRemaining = resting.remaining_units;
      if (restingRemaining <= 0) {
        continue;
      }

      const fillUnits = Math.min(remainingUnits, restingRemaining);
      const tradePrice = Number(resting.unit_price_gbp);
      const tradeNotional = roundTo(fillUnits * tradePrice, 4);
      const tradeFee = roundTo(tradeNotional * CO_OWN_TRADE_FEE_RATE, 4);
      lastExecutionPriceGbp = tradePrice;

      if (payload.side === 'buy') {
        await applyCoOwnTransfer(client, coOwnTransferLedgerDeps, {
          assetId,
          buyerId: payload.userId,
          sellerId: resting.user_id,
          units: fillUnits,
          unitPriceGbp: tradePrice,
          feeGbp: tradeFee,
          sourceType: 'coOwn_trade',
          buyOrderId: incomingOrderId,
          sellOrderId: resting.id,
          enforceSellerHolding: true,
          settlement: settlementRate,
        });
      } else {
        await applyCoOwnTransfer(client, coOwnTransferLedgerDeps, {
          assetId,
          buyerId: resting.user_id,
          sellerId: payload.userId,
          units: fillUnits,
          unitPriceGbp: tradePrice,
          feeGbp: tradeFee,
          sourceType: 'coOwn_trade',
          buyOrderId: resting.id,
          sellOrderId: incomingOrderId,
          enforceSellerHolding: true,
          settlement: settlementRate,
        });
      }

      tradedNotionalGbp = roundTo(tradedNotionalGbp + tradeNotional, 4);
      tradedFeeGbp = roundTo(tradedFeeGbp + tradeFee, 4);
      remainingUnits -= fillUnits;
      filledUnits += fillUnits;

      const restingRemainingAfter = restingRemaining - fillUnits;
      const restingFilledAfter = resting.filled_units + fillUnits;
      const restingStatus: CoOwnOrderStatus =
        restingRemainingAfter <= 0 ? 'filled' : 'partially_filled';
      const restingTradeNet =
        resting.side === 'buy'
          ? roundTo(tradeNotional + tradeFee, 4)
          : roundTo(Math.max(0, tradeNotional - tradeFee), 4);
      const restingTotalAfter = roundTo(Number(resting.total_gbp) + restingTradeNet, 4);
      const restingFeeAfter = roundTo(Number(resting.fee_gbp) + tradeFee, 4);

      const fillMarketSeq = await allocateMarketSequence(client, assetId);
      const restingPrice = Number(resting.unit_price_gbp);
      touchedOpposingLevels.set(`${resting.side}:${restingPrice}`, { side: resting.side, price: restingPrice });
      lastMarketSeq = fillMarketSeq;

      await client.query(
        `
          UPDATE coOwn_orders
          SET
            remaining_units = $2,
            filled_units = $3,
            fee_gbp = $4,
            total_gbp = $5,
            status = $6,
            updated_at = NOW(),
            market_sequence = $7
          WHERE id = $1
        `,
        [
          resting.id,
          Math.max(0, restingRemainingAfter),
          restingFilledAfter,
          restingFeeAfter,
          restingTotalAfter,
          restingStatus,
          fillMarketSeq,
        ]
      );

      // Reserve top-ups use the same versioned GBP→1ZE quote as settlement —
      // a flat GBP×1000 assumes £1=1ZE and under-reserves whenever GBP≠USD.
      const restingReserve1zeUnits = resting.side === 'buy'
        ? computeCoOwnSettlementUnits(settlementRate, {
            notionalGbp: roundTo(restingRemainingAfter * Number(resting.unit_price_gbp), 4),
            feeGbp: roundTo(
              restingRemainingAfter * Number(resting.unit_price_gbp) * CO_OWN_TRADE_FEE_RATE,
              4,
            ),
          }).buyerDebitUnits
        : 0;
      const restingReserveUnits = resting.side === 'sell' ? Math.max(0, restingRemainingAfter) : 0;
      await client.query(
        `
          UPDATE coown_order_reservations
          SET reserved_1ze_units = $2, reserved_units = $3, updated_at = NOW()
          WHERE placed_order_id = $1 AND status = 'placed'
        `,
        [resting.id, restingReserve1zeUnits, restingReserveUnits]
      );

      // C2: 'filled' always notifies the resting owner; 'partially_filled'
      // notifies only on the first partial (open → partially_filled) so a
      // working order doesn't emit one notification per incremental fill.
      if (
        restingStatus === 'filled' ||
        (restingStatus === 'partially_filled' && resting.status === 'open')
      ) {
        restingOrderEvents.push({
          orderId: resting.id,
          userId: resting.user_id,
          side: resting.side,
          eventType: restingStatus === 'filled' ? 'coown.order.filled' : 'coown.order.partially_filled',
          filledUnits: fillUnits,
          totalFilledUnits: restingFilledAfter,
          remainingUnits: Math.max(0, restingRemainingAfter),
          unitPriceGbp: tradePrice,
        });
      }
    }

    // Flush resting-order fill events to the durable outbox (same
    // transaction — they commit or roll back with the fills themselves).
    const restingEventAtIso = new Date().toISOString();
    for (const evt of restingOrderEvents) {
      await appendDomainEvent(client, {
        aggregateType: 'coown_order',
        aggregateId: `coown_order:${assetId}:${evt.orderId}`,
        eventType: evt.eventType,
        payload: {
          assetId,
          orderId: evt.orderId,
          userId: evt.userId,
          side: evt.side,
          filledUnits: evt.filledUnits,
          totalFilledUnits: evt.totalFilledUnits,
          remainingUnits: evt.remainingUnits,
          unitPriceGbp: evt.unitPriceGbp,
          counterpartyUserId: payload.userId,
          timestamp: restingEventAtIso,
        },
        actorId: payload.userId,
        idempotencyKey:
          evt.eventType === 'coown.order.filled'
            ? `coown_order_filled_${evt.orderId}`
            : `coown_order_partial_${evt.orderId}`,
        deduplicationKey:
          evt.eventType === 'coown.order.filled'
            ? `coown_order_filled_${evt.orderId}`
            : `coown_order_partial_${evt.orderId}`,
      });
    }

    if (
      payload.side === 'buy'
      && remainingUnits > 0
      && ((payload.orderType === 'protected_market' && (protectionCapGbp ?? 0) >= referencePriceGbp)
        || (payload.orderType === 'limit' && (payload.limitPriceGbp ?? 0) >= referencePriceGbp))
      && nextAvailableUnits > 0
    ) {
      const primaryFillUnits = Math.min(remainingUnits, nextAvailableUnits);
      if (primaryFillUnits > 0) {
        const tradePrice = referencePriceGbp;
        const tradeNotional = roundTo(primaryFillUnits * tradePrice, 4);
        const tradeFee = roundTo(tradeNotional * CO_OWN_TRADE_FEE_RATE, 4);
        lastExecutionPriceGbp = tradePrice;

        await applyCoOwnTransfer(client, coOwnTransferLedgerDeps, {
          assetId,
          buyerId: payload.userId,
          sellerId: asset.issuer_id,
          units: primaryFillUnits,
          unitPriceGbp: tradePrice,
          feeGbp: tradeFee,
          sourceType: 'coOwn_trade',
          buyOrderId: incomingOrderId,
          sellOrderId: null,
          enforceSellerHolding: false,
          settlement: settlementRate,
        });

        tradedNotionalGbp = roundTo(tradedNotionalGbp + tradeNotional, 4);
        tradedFeeGbp = roundTo(tradedFeeGbp + tradeFee, 4);
        remainingUnits -= primaryFillUnits;
        filledUnits += primaryFillUnits;
        nextAvailableUnits -= primaryFillUnits;
      }
    }

    let orderStatus: CoOwnOrderStatus;
    let persistedRemainingUnits = Math.max(0, remainingUnits);

    if (payload.orderType === 'protected_market') {
      if (filledUnits > 0 && remainingUnits > 0) {
        orderStatus = 'partially_filled';
        persistedRemainingUnits = 0;
      } else if (filledUnits > 0) {
        orderStatus = 'filled';
        persistedRemainingUnits = 0;
      } else {
        orderStatus = 'rejected';
        persistedRemainingUnits = 0;
      }
    } else if (filledUnits === 0) {
      orderStatus = 'open';
    } else if (remainingUnits > 0) {
      orderStatus = 'partially_filled';
    } else {
      orderStatus = 'filled';
    }

    const orderTotalGbp =
      payload.side === 'buy'
        ? roundTo(tradedNotionalGbp + tradedFeeGbp, 4)
        : roundTo(Math.max(0, tradedNotionalGbp - tradedFeeGbp), 4);

    const incomingOrder = await client.query<{
      id: number;
      created_at: string;
      updated_at: string;
      status: CoOwnOrderStatus;
      remaining_units: number;
      filled_units: number;
    }>(
      `
        UPDATE coOwn_orders
        SET
          remaining_units = $2,
          filled_units = $3,
          fee_gbp = $4,
          total_gbp = $5,
          status = $6,
          updated_at = NOW()
        WHERE id = $1
        RETURNING id, created_at, updated_at, status, remaining_units, filled_units
      `,
      [incomingOrderId, persistedRemainingUnits, filledUnits, tradedFeeGbp, orderTotalGbp, orderStatus]
    );

    // C2: the incoming order's own outcome — filled / partially_filled /
    // rejected notify the placer through the outbox drain. A resting
    // 'open' order stays silent: the 201 response already confirms it.
    const incomingFinalStatus = incomingOrder.rows[0].status;
    if (
      incomingFinalStatus === 'filled' ||
      incomingFinalStatus === 'partially_filled' ||
      incomingFinalStatus === 'rejected'
    ) {
      await appendDomainEvent(client, {
        aggregateType: 'coown_order',
        aggregateId: `coown_order:${assetId}:${incomingOrder.rows[0].id}`,
        eventType:
          incomingFinalStatus === 'filled'
            ? 'coown.order.filled'
            : incomingFinalStatus === 'partially_filled'
              ? 'coown.order.partially_filled'
              : 'coown.order.rejected',
        payload: {
          assetId,
          orderId: incomingOrder.rows[0].id,
          userId: payload.userId,
          side: payload.side,
          orderType: payload.orderType,
          filledUnits: incomingOrder.rows[0].filled_units,
          remainingUnits: incomingOrder.rows[0].remaining_units,
          unitPriceGbp: orderPriceGbp,
          lastFillPriceGbp: lastExecutionPriceGbp,
          notionalGbp: tradedNotionalGbp,
          reason: incomingFinalStatus === 'rejected' ? 'protection_not_met' : null,
          timestamp: new Date().toISOString(),
        },
        actorId: payload.userId,
        idempotencyKey: `coown_order_${incomingFinalStatus}_${incomingOrder.rows[0].id}`,
        deduplicationKey: `coown_order_${incomingFinalStatus}_${incomingOrder.rows[0].id}`,
      });
    }

    // Same versioned quote as above — never GBP×1000.
    const incomingReserve1zeUnits = payload.side === 'buy'
      ? computeCoOwnSettlementUnits(settlementRate, {
          notionalGbp: roundTo(persistedRemainingUnits * orderPriceGbp, 4),
          feeGbp: roundTo(
            persistedRemainingUnits * orderPriceGbp * CO_OWN_TRADE_FEE_RATE,
            4,
          ),
        }).buyerDebitUnits
      : 0;
    const incomingReserveUnits = payload.side === 'sell' ? persistedRemainingUnits : 0;
    await client.query(
      `
        UPDATE coown_order_reservations
        SET reserved_1ze_units = $2, reserved_units = $3, updated_at = NOW()
        WHERE id = $1 AND placed_order_id = $4 AND status = 'placed'
      `,
      [payload.reservationId, incomingReserve1zeUnits, incomingReserveUnits, incomingOrderId]
    );

    const bookDeltaChanges: Array<{
      side: 'buy' | 'sell';
      priceGbp: number;
      priceGbpStr: string;
      units: number;
      orderCount: number;
    }> = [];

    if (persistedRemainingUnits > 0 && (orderStatus === 'open' || orderStatus === 'partially_filled')) {
      bookDeltaChanges.push({
        side: payload.side,
        priceGbp: orderPriceGbp,
        priceGbpStr: formatGbp(orderPriceGbp),
        units: persistedRemainingUnits,
        orderCount: 1,
      });
    }

    if (touchedOpposingLevels.size > 0) {
      const opposingSide = payload.side === 'buy' ? 'sell' : 'buy';
      const touchedPrices = Array.from(touchedOpposingLevels.values()).map((l) => l.price);
      const levelResult = await client.query<{
        side: 'buy' | 'sell';
        unit_price_gbp: string;
        units: string;
        order_count: string;
      }>(
        `
          SELECT side, unit_price_gbp::text, SUM(remaining_units)::text AS units, COUNT(*)::text AS order_count
          FROM coOwn_orders
          WHERE asset_id = $1 AND side = $2 AND status IN ('open', 'partially_filled') AND remaining_units > 0
            AND (expires_at IS NULL OR expires_at > NOW())
            AND unit_price_gbp = ANY($3::numeric[])
          GROUP BY side, unit_price_gbp
        `,
        [assetId, opposingSide, touchedPrices]
      );
      for (const row of levelResult.rows) {
        bookDeltaChanges.push({
          side: row.side,
          priceGbp: Number(row.unit_price_gbp),
          priceGbpStr: row.unit_price_gbp,
          units: Number(row.units),
          orderCount: Number(row.order_count),
        });
      }
      for (const level of touchedOpposingLevels.values()) {
        if (!levelResult.rows.some((r) => Number(r.unit_price_gbp) === level.price)) {
          bookDeltaChanges.push({
            side: level.side,
            priceGbp: level.price,
            priceGbpStr: formatGbp(level.price),
            units: 0,
            orderCount: 0,
          });
        }
      }
    }

    const marketStatsResult = await client.query<{
      volume_24h_gbp: string;
      opening_price_gbp: string | null;
    }>(
      `
        SELECT
          COALESCE(SUM(notional_gbp), 0)::text AS volume_24h_gbp,
          (ARRAY_AGG(unit_price_gbp ORDER BY created_at ASC, id ASC))[1]::text AS opening_price_gbp
        FROM coOwn_trades
        WHERE asset_id = $1
          AND created_at >= NOW() - INTERVAL '24 hours'
      `,
      [assetId]
    );
    const marketStats = marketStatsResult.rows[0];
    const nextUnitPriceGbp = lastExecutionPriceGbp ?? referencePriceGbp;
    const stableRatio = Number(asset.unit_price_stable) / Math.max(referencePriceGbp, 0.0001);
    const nextUnitPriceStable = roundTo(nextUnitPriceGbp * stableRatio, 4);
    const openingPriceGbp = Number(marketStats?.opening_price_gbp ?? nextUnitPriceGbp);
    const nextMarketMovePct24h = openingPriceGbp > 0
      ? roundTo(((nextUnitPriceGbp - openingPriceGbp) / openingPriceGbp) * 100, 3)
      : 0;
    const nextVolume24hGbp = roundTo(Number(marketStats?.volume_24h_gbp ?? 0), 2);
    const nextHolders = await recalcCoOwnHolders(client, assetId);

    const updatedAssetResult = await client.query<{
      id: string;
      available_units: number;
      holders: number;
      volume_24h_gbp: string;
      unit_price_gbp: string;
      unit_price_stable: string;
      market_move_pct_24h: string;
      updated_at: string;
    }>(
      `
        UPDATE coOwn_assets
        SET
          available_units = $2,
          holders = $3,
          volume_24h_gbp = $4,
          unit_price_gbp = $5,
          unit_price_stable = $6,
          market_move_pct_24h = $7,
          -- Selling out the primary allocation must not close the secondary
          -- market. is_open is the explicit lifecycle switch; allocation
          -- availability is projected separately as offeringStatus.
          updated_at = NOW()
        WHERE id = $1
        RETURNING
          id,
          available_units,
          holders,
          volume_24h_gbp::text,
          unit_price_gbp::text,
          unit_price_stable::text,
          market_move_pct_24h::text,
          updated_at
      `,
      [
        assetId,
        nextAvailableUnits,
        nextHolders,
        nextVolume24hGbp,
        nextUnitPriceGbp,
        nextUnitPriceStable,
        nextMarketMovePct24h,
      ]
    );

    if (preTradeAml.shouldCreateAlert) {
      const monitoredAmount = tradedNotionalGbp > 0 ? tradedNotionalGbp : proposedNotionalGbp;
      amlAlert = await createAmlAlert(client, {
        userId: payload.userId,
        relatedUserId: asset.issuer_id,
        market: 'co-own',
        eventType: 'trade',
        amountGbp: monitoredAmount,
        referenceId: String(incomingOrder.rows[0].id),
        ruleCode: 'AML_POST_TRADE_MONITOR',
        notes: 'Co-Own order generated elevated AML risk score',
        context: {
          assetId,
          side: payload.side,
          orderType: payload.orderType,
          units: payload.units,
          filledUnits: incomingOrder.rows[0].filled_units,
        },
        assessment: preTradeAml,
      });
    }

    reply.code(201);
    const responseBody = {
      ok: true,
      order: {
        id: incomingOrder.rows[0].id,
        assetId,
        userId: payload.userId,
        side: payload.side,
        orderType: payload.orderType,
        limitPriceGbp: payload.limitPriceGbp ?? null,
        protectionPriceGbp: payload.orderType === 'protected_market' ? (protectionCapGbp ?? null) : null,
        units: payload.units,
        filledUnits: incomingOrder.rows[0].filled_units,
        remainingUnits: incomingOrder.rows[0].remaining_units,
        unitPriceGbp: orderPriceGbp,
        unitPriceGbpStr: formatGbp(orderPriceGbp),
        feeGbp: tradedFeeGbp,
        feeGbpStr: formatGbp(tradedFeeGbp),
        totalGbp: orderTotalGbp,
        totalGbpStr: formatGbp(orderTotalGbp),
        status: incomingOrder.rows[0].status,
        timeInForce: payload.timeInForce,
        expiresAt: orderExpiresAt,
        createdAt: incomingOrder.rows[0].created_at,
        updatedAt: incomingOrder.rows[0].updated_at,
      },
      asset: {
        id: updatedAssetResult.rows[0].id,
        availableUnits: updatedAssetResult.rows[0].available_units,
        holders: updatedAssetResult.rows[0].holders,
        volume24hGbp: updatedAssetResult.rows[0].volume_24h_gbp == null ? null : Number(updatedAssetResult.rows[0].volume_24h_gbp),
        unitPriceGbp: Number(updatedAssetResult.rows[0].unit_price_gbp),
        unitPriceStable: Number(updatedAssetResult.rows[0].unit_price_stable),
        marketMovePct24h: updatedAssetResult.rows[0].market_move_pct_24h == null ? null : Number(updatedAssetResult.rows[0].market_move_pct_24h),
        updatedAt: updatedAssetResult.rows[0].updated_at,
      },
      aml: amlAlert
        ? {
          alertId: amlAlert.alertId,
          status: amlAlert.status,
        }
        : null,
    };

    if (payload.idempotencyKey && idempotencyRequestHash) {
      await saveCoOwnOrderIdempotentResponse(client, {
        assetId,
        userId: payload.userId,
        idempotencyKey: payload.idempotencyKey,
        requestHash: idempotencyRequestHash,
        responseStatus: 201,
        responseBody,
      });
    }

    if (payload.idempotencyKey && idempotencyRequestHash) {
      await client.query(
        `
          UPDATE coown_order_commands
          SET status = 'acknowledged', order_id = $2, response_status = 200, response_body = $3, completed_at = NOW()
          WHERE asset_id = $1 AND actor_id = $4 AND idempotency_key = $5
        `,
        [assetId, String(incomingOrder.rows[0].id), JSON.stringify(responseBody), payload.userId, payload.idempotencyKey]
      );
    }

    await client.query('COMMIT');

    try {
      await db.query(
        `INSERT INTO coown_market_audit_events (asset_id, event_type, event_payload, visibility, changed_by)
         VALUES ($1, $2, $3::jsonb, 'public', $4)`,
        [
          assetId,
          `order.${incomingOrder.rows[0].status}`,
          JSON.stringify({
            orderId: incomingOrder.rows[0].id,
            side: payload.side,
            orderType: payload.orderType,
            units: payload.units,
            filledUnits: incomingOrder.rows[0].filled_units,
            remainingUnits: incomingOrder.rows[0].remaining_units,
            unitPriceGbp: orderPriceGbp,
            status: incomingOrder.rows[0].status,
          }),
          payload.userId,
        ]
      );
    } catch (auditError) {
      app.log.error({ err: auditError, assetId }, 'Failed to write market audit event');
    }

    publishRealtimeEvent({
      topic: `co-own.asset:${assetId}`,
      type: `order.${incomingOrder.rows[0].status}`,
      payload: {
        assetId,
        orderId: incomingOrder.rows[0].id,
        side: payload.side,
        orderType: payload.orderType,
        units: payload.units,
        filledUnits: incomingOrder.rows[0].filled_units,
        remainingUnits: incomingOrder.rows[0].remaining_units,
        unitPriceGbp: orderPriceGbp,
        status: incomingOrder.rows[0].status,
      },
      seq: true,
      version: 1,
    });

    if (filledUnits > 0 && lastExecutionPriceGbp != null) {
      publishRealtimeEvent({
        topic: `co-own.asset:${assetId}`,
        type: 'trade.executed',
        payload: {
          assetId,
          side: payload.side,
          units: filledUnits,
          unitPriceGbp: lastExecutionPriceGbp,
          notionalGbp: tradedNotionalGbp,
        },
        seq: true,
        version: 1,
      });
    }

    if (bookDeltaChanges.length > 0) {
      try {
        await publishRealtimeEvent({
          topic: `co-own.asset:${assetId}`,
          type: 'co-own.book-delta',
          payload: {
            type: 'co-own.book-delta',
            assetId,
            sequence: lastMarketSeq,
            changes: bookDeltaChanges,
            serverTimestamp: new Date().toISOString(),
          },
          seq: true,
          version: 1,
        });
      } catch {
        // Delta emission is best-effort.
      }
    }

    await appendComplianceAuditSafe(request, {
      eventType: 'co-own.order.created',
      subjectUserId: payload.userId,
      payload: {
        assetId,
        orderId: incomingOrder.rows[0].id,
        side: payload.side,
        orderType: payload.orderType,
        units: payload.units,
        filledUnits: incomingOrder.rows[0].filled_units,
        remainingUnits: incomingOrder.rows[0].remaining_units,
        status: incomingOrder.rows[0].status,
        timeInForce: payload.timeInForce,
        expiresAt: orderExpiresAt,
        amlAlertId: amlAlert?.alertId ?? null,
      },
    });

    // R52 market-surveillance baseline: record a `coown.order` risk event so
    // every placement feeds the immutable risk ledger and the advisory rule
    // engine (velocity, IP reputation, place/cancel patterns). Strictly
    // advisory — the order is already committed; failures fail open. Skipped
    // entirely when the route was registered without Redis (test harnesses).
    if (redis) {
      try {
        const notionalGbp = tradedNotionalGbp > 0 ? tradedNotionalGbp : proposedNotionalGbp;
        await evaluateRisk(
          { db, redis, logger: request.log, shadowService: fraudShadowService ?? null, ipReputationProvider },
        {
          eventType: 'coown.order',
          subjectRef: assetId,
          actionRef: String(incomingOrder.rows[0].id),
          amountMinor: Math.round(notionalGbp * 100),
          currency: 'GBP',
          userId: payload.userId,
          headers: request.headers as Record<string, string | string[] | undefined>,
          ip: request.ip,
          dedupeKey: `coown-order-${incomingOrder.rows[0].id}`,
          context: {
            assetId,
            orderId: incomingOrder.rows[0].id,
            action: 'place',
            side: payload.side,
            orderType: payload.orderType,
            units: payload.units,
            filledUnits: incomingOrder.rows[0].filled_units,
            status: incomingOrder.rows[0].status,
          },
        },
        );
      } catch (riskError) {
        request.log.error(
          { err: riskError, assetId, orderId: incomingOrder.rows[0].id },
          'evaluateRisk failed for co-own order — failing open to allow',
        );
      }
    }

    return responseBody;
  } catch (error) {
    await client.query('ROLLBACK');

    const apiError = getApiError(error);
    if (apiError?.code === 'CO_OWN_SELLER_UNITS_INSUFFICIENT') {
      reply.code(409);
      return {
        ok: false,
        error: apiError.message,
        details: apiError.details,
      };
    }
    if (apiError?.code === 'IDEMPOTENCY_KEY_REUSED') {
      reply.code(409);
      return { ok: false, error: apiError.message, code: apiError.code };
    }

    reply.code(500);
    return {
      ok: false,
      error: `Unable to place co-own order: ${(error as Error).message}`,
    };
  } finally {
    client.release();
  }
});

app.get('/co-own/assets/:assetId/orders/lookup-by-key/:idempotencyKey', async (request, reply) => {
  const paramsSchema = z.object({
    assetId: z.string().min(2),
    idempotencyKey: z.string().min(8).max(140),
  });
  const { assetId, idempotencyKey } = paramsSchema.parse(request.params);

  const actorUserId = request.authUser?.userId;
  if (!actorUserId) {
    reply.code(401);
    return { ok: false, error: 'Authentication required to look up an order' };
  }

  const idempotentResult = await db.query<{
    response_status: number;
    response_body: Record<string, unknown>;
  }>(
    `
      SELECT response_status, response_body
      FROM coown_order_idempotency
      WHERE asset_id = $1
        AND user_id = $2
        AND idempotency_key = $3
      LIMIT 1
    `,
    [assetId, actorUserId, idempotencyKey]
  );

  if (idempotentResult.rows[0]) {
    reply.code(200);
    return {
      ok: true,
      status: 'acknowledged',
      ...idempotentResult.rows[0].response_body as Record<string, unknown>,
    };
  }

  const commandResult = await db.query<{ status: string }>(
    `
      SELECT status
      FROM coown_order_commands
      WHERE asset_id = $1
        AND actor_id = $2
        AND idempotency_key = $3
      LIMIT 1
    `,
    [assetId, actorUserId, idempotencyKey]
  );

  if (commandResult.rows[0] && commandResult.rows[0].status === 'pending') {
    reply.code(202);
    return { ok: true, status: 'processing' };
  }

  // Absence is never proof (the payout lookup's repaired grammar,
  // GET /users/:userId/payout-requests/lookup-by-key/:idempotencyKey):
  // the order POST inserts its pending command row and its order inside
  // ONE transaction — the command INSERT happens before the asset FOR
  // UPDATE lock, which a concurrent placement can hold past the client's
  // request timeout, so a still-committing order is invisible here AND
  // can still land. Answering 404 safe_to_retry mid-stall told the
  // client nothing was placed; a fresh-key retry could commit a second
  // order beside the first — the (asset, actor, key) unique index cannot
  // dedupe a different key. The caller keeps its key and keeps polling.
  reply.code(200);
  return { ok: true, status: 'processing' };
});

app.post('/co-own/assets/:assetId/orders/:orderId/cancel', async (request, reply) => {
  const paramsSchema = z.object({
    assetId: z.string().min(2),
    orderId: z.coerce.number().int().positive(),
  });
  const bodySchema = z.object({ userId: z.string().min(2) });
  const { assetId, orderId } = paramsSchema.parse(request.params);
  const bodyUserId = bodySchema.parse(request.body).userId;
  // Use the authenticated user's ID as the source of truth for ownership.
  // The body userId is only used to validate the request matches the
  // authenticated identity (resolveAuthenticatedUserId throws on mismatch).
  resolveAuthenticatedUserId(request, bodyUserId);
  const userId = request.authUser?.userId ?? bodyUserId;

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Lock-order discipline (FIN-D): order placement takes asset → market
    // sequence → order rows. The cancel path must not take the order lock
    // before the sequence — holding order while waiting on the sequence
    // (which a matching placement holds) is an ABBA deadlock (40P01).
    // Allocating first burns a sequence number on the early exits below;
    // market sequences tolerate gaps.
    const cancelMarketSeq = await allocateMarketSequence(client, assetId);

    const orderResult = await client.query<{
      id: number;
      user_id: string;
      side: 'buy' | 'sell';
      status: CoOwnOrderStatus;
      filled_units: number;
      remaining_units: number;
      unit_price_gbp: string;
      cancel_reason: string | null;
    }>(
      `
        SELECT id, user_id, side, status, filled_units, remaining_units, unit_price_gbp::text, cancel_reason
        FROM coOwn_orders
        WHERE id = $1 AND asset_id = $2
        FOR UPDATE
      `,
      [orderId, assetId]
    );
    const order = orderResult.rows[0];
    if (!order) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Co-Own order not found' };
    }
    if (order.user_id !== userId) {
      await client.query('ROLLBACK');
      reply.code(403);
      return { ok: false, error: 'Only the order owner can cancel this order' };
    }
    // Migration 277 backfilled "user" on legacy terminal rows. Only the
    // owner-scoped event written with the actual cancel proves a replay.
    if (order.status === 'cancelled' && order.cancel_reason === 'user' && order.remaining_units === 0) {
      const receipt = await client.query(
        `SELECT 1 FROM domain_outbox
         WHERE deduplication_key = $1 AND aggregate_id = $2
           AND event_type = 'coown.order.cancelled' AND actor_id = $3`,
        [`coown_order_cancelled_${orderId}`, `coown_order:${assetId}:${orderId}`, userId],
      );
      if (receipt.rowCount) {
        await client.query('ROLLBACK');
        return {
          ok: true,
          order: { id: orderId, status: 'cancelled', filledUnits: order.filled_units, remainingUnits: 0 },
        };
      }
    }
    if (order.status !== 'open' && order.status !== 'partially_filled') {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: `A ${order.status} order cannot be cancelled` };
    }

    // B10: Apply the unified capability policy for cancel.
    const { marketStatus: cancelMarketStatus } = await resolveCoOwnMarketStatus(client, assetId);
    const cancelCapabilityError = checkCoOwnCapability(cancelMarketStatus, 'cancel');
    if (cancelCapabilityError) {
      await client.query('ROLLBACK');
      reply.code(423);
      return { ok: false, error: cancelCapabilityError.code, message: cancelCapabilityError.message };
    }

    await client.query(
      `
        UPDATE coOwn_orders
        SET remaining_units = 0, status = 'cancelled', cancel_reason = 'user', updated_at = NOW(), market_sequence = $2
        WHERE id = $1
      `,
      [orderId, cancelMarketSeq]
    );
    await client.query(
      `
        UPDATE coown_order_reservations
        SET reserved_1ze_units = 0, reserved_units = 0, status = 'cancelled', updated_at = NOW()
        WHERE placed_order_id = $1 AND status = 'placed'
      `,
      [orderId]
    );

    // C2: durable cancel event → the outbox drain notifies the owner that
    // the remaining units were released (same tx as the cancel itself).
    await appendDomainEvent(client, {
      aggregateType: 'coown_order',
      aggregateId: `coown_order:${assetId}:${orderId}`,
      eventType: 'coown.order.cancelled',
      payload: {
        assetId,
        orderId,
        userId,
        side: order.side,
        cancelledUnits: order.remaining_units,
        filledUnits: order.filled_units,
        unitPriceGbp: Number(order.unit_price_gbp),
        reason: 'user',
        timestamp: new Date().toISOString(),
      },
      actorId: userId,
      idempotencyKey: `coown_order_cancelled_${orderId}`,
      deduplicationKey: `coown_order_cancelled_${orderId}`,
    });

    await client.query('COMMIT');

    // Publish a book-updated event so realtime subscribers refetch the
    // order book snapshot. Without this, the ladder stays stale after a
    // cancel until the next snapshot poll or reconnect.
    publishRealtimeEvent({
      topic: `co-own.asset:${assetId}`,
      type: 'co-own.book-updated',
      payload: {
        assetId,
        orderId,
        reason: 'cancelled',
      },
      seq: true,
      version: 1,
    });

    // R52: cancels feed the same `coown.order` risk stream as placements so
    // velocity rules can catch place/cancel (spoofing-like) bursts.
    if (redis) {
      try {
        await evaluateRisk(
          { db, redis, logger: request.log, shadowService: fraudShadowService ?? null, ipReputationProvider },
          {
            eventType: 'coown.order',
            subjectRef: assetId,
            actionRef: String(orderId),
            currency: 'GBP',
            userId,
            headers: request.headers as Record<string, string | string[] | undefined>,
            ip: request.ip,
            dedupeKey: `coown-cancel-${orderId}`,
            context: {
              assetId,
              orderId,
              action: 'cancel',
              filledUnits: order.filled_units,
            },
          },
        );
      } catch (riskError) {
        request.log.error(
          { err: riskError, assetId, orderId },
          'evaluateRisk failed for co-own order cancel — failing open to allow',
        );
      }
    }

    return {
      ok: true,
      order: { id: orderId, status: 'cancelled', filledUnits: order.filled_units, remainingUnits: 0 },
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

app.get('/co-own/assets/:assetId/buyout-offers', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const querySchema = z.object({
    status: z.enum(['open', 'accepted', 'expired', 'cancelled', 'rejected', 'settled']).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(60),
  });

  const { assetId } = paramsSchema.parse(request.params);
  const { status, limit } = querySchema.parse(request.query);

  const result = await db.query<{
    id: string;
    asset_id: string;
    bidder_user_id: string;
    offer_price_gbp: string;
    target_units: number;
    accepted_units: number;
    status: string;
    expires_at: string;
    metadata: Record<string, unknown>;
    created_at: string;
    updated_at: string;
  }>(
    `
      SELECT
        id,
        asset_id,
        bidder_user_id,
        offer_price_gbp::text,
        target_units,
        accepted_units,
        status,
        expires_at::text,
        metadata,
        created_at::text,
        updated_at::text
      FROM coOwn_buyout_offers
      WHERE asset_id = $1
        AND ($2::text IS NULL OR status = $2)
      ORDER BY created_at DESC
      LIMIT $3
    `,
    [assetId, status ?? null, limit]
  );

  return {
    ok: true,
    items: result.rows.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      bidderUserId: row.bidder_user_id,
      offerPriceGbp: Number(row.offer_price_gbp),
      targetUnits: row.target_units,
      acceptedUnits: row.accepted_units,
      status: row.status,
      expiresAt: row.expires_at,
      metadata: row.metadata,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  };
});

// Reconcile an unknown create outcome without exposing another bidder's
// activity. This receipt is keyed by the authenticated bidder, asset, and
// client command key rather than by client-supplied identity.
app.get('/co-own/assets/:assetId/buyout-offers/lookup-by-key/:idempotencyKey', async (request, reply) => {
  const paramsSchema = z.object({
    assetId: z.string().min(2),
    idempotencyKey: z.string().min(8).max(140),
  });
  if (!request.authUser?.userId) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const { assetId, idempotencyKey } = paramsSchema.parse(request.params);
  const result = await db.query<{ response_body: Record<string, unknown> }>(
    `SELECT response_body
       FROM coown_buyout_offer_idempotency
      WHERE asset_id = $1 AND bidder_user_id = $2 AND idempotency_key = $3
      LIMIT 1`,
    [assetId, request.authUser.userId, idempotencyKey]
  );
  const body = result.rows[0]?.response_body;
  const offer = body && typeof body.offer === 'object' && body.offer !== null
    ? body.offer
    : null;
  return { ok: true, offer };
});

app.post('/co-own/assets/:assetId/buyout-offers', {
  config: {
    rateLimit: {
      max: 20,
      timeWindow: '1 minute',
    },
  },
}, async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const bodySchema = z.object({
    bidderUserId: z.string().min(2),
    offerPriceGbp: z.number().positive(),
    targetUnits: z.number().int().min(1).max(COOWN_POLICY.maxBuyoutUnits).optional(),
    expiresInHours: z.number().int().min(1).max(168).default(24),
    metadata: z.record(z.unknown()).optional(),
    idempotencyKey: z.string().min(8).max(140).optional(),
  }).strict();

  const { assetId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body ?? {});

  // P0: Verify the bidder in the body matches the authenticated user to
  // prevent user-impersonation via raw-body userId injection.
  if (!request.authUser || request.authUser.userId !== payload.bidderUserId) {
    reply.code(403);
    return { ok: false, error: 'Authenticated user does not match bidder' };
  }

  await ensureUserExists(payload.bidderUserId);

  const client = await db.connect();
  let amlAlert: { alertId: string; status: string } | null = null;
  try {
    await client.query('BEGIN');

    const requestHash = crypto.createHash('sha256').update(JSON.stringify({
      offerPriceGbp: roundTo(payload.offerPriceGbp, 4),
      targetUnits: payload.targetUnits ?? null,
      expiresInHours: payload.expiresInHours,
      metadata: stableJsonValue(payload.metadata ?? {}),
    })).digest('hex');

    // Serialize same-key requests before checking the receipt. The lock and
    // receipt insert share the offer transaction, so a retry can only observe
    // either the committed original result or no command at all.
    if (payload.idempotencyKey) {
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
        [JSON.stringify(['coown-buyout', assetId, payload.bidderUserId, payload.idempotencyKey])]
      );
      const replay = await client.query<{
        request_hash: string;
        response_status: number;
        response_body: Record<string, unknown>;
      }>(
        `SELECT request_hash, response_status, response_body
           FROM coown_buyout_offer_idempotency
          WHERE asset_id = $1 AND bidder_user_id = $2 AND idempotency_key = $3
          LIMIT 1`,
        [assetId, payload.bidderUserId, payload.idempotencyKey]
      );
      const existing = replay.rows[0];
      if (existing) {
        await client.query('COMMIT');
        if (existing.request_hash !== requestHash) {
          reply.code(409);
          return {
            ok: false,
            code: 'IDEMPOTENCY_KEY_REUSED',
            error: 'Idempotency key was already used with different buyout terms',
          };
        }
        reply.code(existing.response_status);
        return existing.response_body;
      }
    }

    const assetResult = await client.query<{
      id: string;
      total_units: number;
      is_open: boolean;
      listing_tier: string;
    }>(
      `
        SELECT id, total_units, is_open, listing_tier
        FROM coOwn_assets
        WHERE id = $1
        FOR UPDATE
      `,
      [assetId]
    );

    const asset = assetResult.rows[0];
    if (!asset) {
      await client.query('ROLLBACK');
      reply.code(404);
      return { ok: false, error: 'Co-Own asset not found' };
    }

    if (!asset.is_open) {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Co-Own asset is closed for buyout offers' };
    }
    if (asset.listing_tier !== 'listed' && asset.listing_tier !== 'badged') {
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Co-Own asset is not live for trading yet', code: 'ASSET_NOT_LIVE' };
    }

    if (await hasActiveExitAction(assetId)) {
      await client.query('ROLLBACK');
      reply.code(423);
      return { ok: false, error: 'CO_OWN_MARKET_CLOSED', message: 'This asset is in exit proceedings. Trading is closed.' };
    }

    const bidderHolding = await getCoOwnHoldingForUpdate(client, payload.bidderUserId, assetId);
    const bidderUnits = bidderHolding?.units_owned ?? 0;
    const inferredTarget = Math.max(0, asset.total_units - bidderUnits);
    const targetUnits = payload.targetUnits ?? inferredTarget;

    if (targetUnits <= 0) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'Bidder already controls all units for this asset',
      };
    }

    const offerNotionalGbp = roundTo(targetUnits * payload.offerPriceGbp, 2);

    const eligibility = await evaluateMarketEligibility(client, {
      userId: payload.bidderUserId,
      market: 'co-own',
      orderNotionalGbp: offerNotionalGbp,
    });

    if (!eligibility.allowed) {
      await client.query('ROLLBACK');

      await appendComplianceAuditSafe(request, {
        eventType: 'buyout.offer.blocked.eligibility',
        subjectUserId: payload.bidderUserId,
        payload: {
          assetId,
          targetUnits,
          offerPriceGbp: payload.offerPriceGbp,
          offerNotionalGbp,
          code: eligibility.code,
          message: eligibility.message,
        },
      });

      reply.code(403);
      return {
        ok: false,
        error: eligibility.message,
        code: eligibility.code,
      };
    }

    const amlAssessment = await evaluateAmlRisk(client, {
      userId: payload.bidderUserId,
      market: 'co-own',
      amountGbp: offerNotionalGbp,
    });

    if (amlAssessment.shouldBlock) {
      await client.query('ROLLBACK');

      if (amlAssessment.shouldCreateAlert) {
        amlAlert = await createAmlAlert(db, {
          userId: payload.bidderUserId,
          market: 'co-own',
          eventType: 'trade',
          amountGbp: offerNotionalGbp,
          referenceId: `${assetId}:buyout-offer`,
          ruleCode: 'AML_BUYOUT_OFFER_BLOCK',
          notes: 'Buyout offer blocked by AML controls',
          context: {
            assetId,
            bidderUserId: payload.bidderUserId,
            targetUnits,
            offerPriceGbp: payload.offerPriceGbp,
          },
          assessment: amlAssessment,
        });
      }

      await appendComplianceAuditSafe(request, {
        eventType: 'buyout.offer.blocked.aml',
        subjectUserId: payload.bidderUserId,
        payload: {
          assetId,
          targetUnits,
          offerPriceGbp: payload.offerPriceGbp,
          offerNotionalGbp,
          riskScore: amlAssessment.riskScore,
          riskLevel: amlAssessment.riskLevel,
          alertId: amlAlert?.alertId ?? null,
        },
      });

      reply.code(403);
      return {
        ok: false,
        error: 'Buyout offer blocked by AML controls. Please contact support.',
        code: 'AML_BLOCKED',
        riskLevel: amlAssessment.riskLevel,
        alertId: amlAlert?.alertId ?? null,
      };
    }

    const offerId = createRuntimeId('buyout');
    const expiresAt = new Date(Date.now() + payload.expiresInHours * 60 * 60 * 1000).toISOString();

    const inserted = await client.query<{
      id: string;
      created_at: string;
      updated_at: string;
    }>(
      `
        INSERT INTO coOwn_buyout_offers (
          id,
          asset_id,
          bidder_user_id,
          offer_price_gbp,
          target_units,
          accepted_units,
          status,
          expires_at,
          metadata
        )
        VALUES ($1, $2, $3, $4, $5, 0, 'open', $6, $7::jsonb)
        RETURNING id, created_at::text, updated_at::text
      `,
      [
        offerId,
        assetId,
        payload.bidderUserId,
        roundTo(payload.offerPriceGbp, 4),
        targetUnits,
        expiresAt,
        toJsonString(payload.metadata ?? {}),
      ]
    );

    if (amlAssessment.shouldCreateAlert) {
      amlAlert = await createAmlAlert(client, {
        userId: payload.bidderUserId,
        market: 'co-own',
        eventType: 'trade',
        amountGbp: offerNotionalGbp,
        referenceId: offerId,
        ruleCode: 'AML_BUYOUT_OFFER_MONITOR',
        notes: 'Buyout offer generated elevated AML risk score',
        context: {
          assetId,
          bidderUserId: payload.bidderUserId,
          targetUnits,
          offerPriceGbp: payload.offerPriceGbp,
        },
        assessment: amlAssessment,
      });
    }

    // C6: durable offer-opened event — the outbox drain fans out to every
    // current holder (excluding the bidder) so they learn a buyout exists
    // without polling the asset page.
    await appendDomainEvent(client, {
      aggregateType: 'coown_buyout_offer',
      aggregateId: `coown_buyout_offer:${offerId}`,
      eventType: 'coown.buyout.opened',
      payload: {
        offerId,
        assetId,
        bidderUserId: payload.bidderUserId,
        offerPriceGbp: roundTo(payload.offerPriceGbp, 4),
        targetUnits,
        expiresAt,
      },
      actorId: payload.bidderUserId,
      idempotencyKey: `coown_buyout_opened_${offerId}`,
      deduplicationKey: `coown_buyout_opened_${offerId}`,
    });

    const responseBody = {
      ok: true,
      offer: {
        id: inserted.rows[0].id,
        assetId,
        bidderUserId: payload.bidderUserId,
        offerPriceGbp: roundTo(payload.offerPriceGbp, 4),
        targetUnits,
        acceptedUnits: 0,
        status: 'open',
        expiresAt,
        createdAt: inserted.rows[0].created_at,
        updatedAt: inserted.rows[0].updated_at,
      },
      aml: amlAlert
        ? { alertId: amlAlert.alertId, status: amlAlert.status }
        : null,
    };

    if (payload.idempotencyKey) {
      await client.query(
        `INSERT INTO coown_buyout_offer_idempotency (
           asset_id, bidder_user_id, idempotency_key, request_hash,
           offer_id, response_status, response_body
         ) VALUES ($1, $2, $3, $4, $5, 201, $6::jsonb)`,
        [
          assetId,
          payload.bidderUserId,
          payload.idempotencyKey,
          requestHash,
          inserted.rows[0].id,
          toJsonString(responseBody),
        ]
      );
    }

    await client.query('COMMIT');

    publishRealtimeEvent({
      topic: `co-own.asset:${assetId}`,
      type: 'buyout.offer.opened',
      payload: {
        offerId,
        assetId,
        bidderUserId: payload.bidderUserId,
        offerPriceGbp: roundTo(payload.offerPriceGbp, 4),
        targetUnits,
        expiresAt,
      },
    });

    await appendComplianceAuditSafe(request, {
      eventType: 'buyout.offer.opened',
      subjectUserId: payload.bidderUserId,
      payload: {
        offerId,
        assetId,
        targetUnits,
        offerPriceGbp: roundTo(payload.offerPriceGbp, 4),
        amlAlertId: amlAlert?.alertId ?? null,
      },
    });

    reply.code(201);
    return responseBody;
  } catch (error) {
    await client.query('ROLLBACK');
    reply.code(500);
    return {
      ok: false,
      error: `Unable to create buyout offer: ${(error as Error).message}`,
    };
  } finally {
    client.release();
  }
});

app.post('/co-own/buyout-offers/:offerId/accept', async (request, reply) => {
  const paramsSchema = z.object({ offerId: z.string().min(4) });
  const bodySchema = z.object({
    holderUserId: z.string().min(2),
    units: z.number().int().min(1).max(COOWN_POLICY.maxBuyoutUnits),
    metadata: z.record(z.unknown()).optional(),
  }).strict();

  const { offerId } = paramsSchema.parse(request.params);
  const payload = bodySchema.parse(request.body ?? {});

  // P0: Verify the holder in the body matches the authenticated user to
  // prevent user-impersonation via raw-body userId injection.
  if (!request.authUser || request.authUser.userId !== payload.holderUserId) {
    reply.code(403);
    return { ok: false, error: 'Authenticated user does not match holder' };
  }

  await ensureUserExists(payload.holderUserId);

  const client = await db.connect();
  let amlAlert: { alertId: string; status: string } | null = null;
  try {
    await client.query('BEGIN');

    const offerResult = await client.query<{
      id: string;
      asset_id: string;
      bidder_user_id: string;
      offer_price_gbp: string;
      target_units: number;
      accepted_units: number;
      status: string;
      expires_at: string;
      total_units: number;
    }>(
      `
        SELECT
          bo.id,
          bo.asset_id,
          bo.bidder_user_id,
          bo.offer_price_gbp::text,
          bo.target_units,
          bo.accepted_units,
          bo.status,
          bo.expires_at::text,
          sa.total_units
        FROM coOwn_buyout_offers bo
        INNER JOIN coOwn_assets sa ON sa.id = bo.asset_id
        WHERE bo.id = $1
        LIMIT 1
        FOR UPDATE
      `,
      [offerId]
    );

    const offer = offerResult.rows[0];
    if (!offer) {
      await client.query('ROLLBACK');
      reply.code(404);
      return {
        ok: false,
        error: 'Buyout offer not found',
      };
    }

    if (offer.bidder_user_id === payload.holderUserId) {
      await client.query('ROLLBACK');
      reply.code(400);
      return {
        ok: false,
        error: 'Bidder cannot accept their own buyout offer',
      };
    }

    const offerExpired = new Date(offer.expires_at).getTime() <= Date.now();
    if (offer.status !== 'open' || offerExpired) {
      if (offerExpired && offer.status === 'open') {
        // C6: the expiry transition must COMMIT — previously this UPDATE
        // ran and was then rolled back, so an expired offer stayed 'open'
        // forever and every later accept hit the same dead end. The
        // durable event lets the outbox drain notify the bidder.
        await client.query(
          `
            UPDATE coOwn_buyout_offers
            SET status = 'expired', updated_at = NOW()
            WHERE id = $1 AND status = 'open'
          `,
          [offerId]
        );
        await appendDomainEvent(client, {
          aggregateType: 'coown_buyout_offer',
          aggregateId: `coown_buyout_offer:${offerId}`,
          eventType: 'coown.buyout.expired',
          payload: {
            offerId,
            assetId: offer.asset_id,
            bidderUserId: offer.bidder_user_id,
            acceptedUnits: offer.accepted_units,
            targetUnits: offer.target_units,
            offerPriceGbp: Number(offer.offer_price_gbp),
          },
          actorId: offer.bidder_user_id,
          idempotencyKey: `coown_buyout_expired_${offerId}`,
          deduplicationKey: `coown_buyout_expired_${offerId}`,
        });
        await client.query('COMMIT');
        reply.code(409);
        return { ok: false, error: 'Buyout offer has expired' };
      }
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'Buyout offer is no longer open',
      };
    }

    // B10: Apply the unified capability policy for buyout_accept. This is
    // intentionally allowed in the 'closed' (exit) state so holders can
    // accept buyout offers during exit proceedings.
    const { marketStatus: buyoutMarketStatus } = await resolveCoOwnMarketStatus(client, offer.asset_id);
    const buyoutCapabilityError = checkCoOwnCapability(buyoutMarketStatus, 'buyoutAccept');
    if (buyoutCapabilityError) {
      await client.query('ROLLBACK');
      reply.code(423);
      return { ok: false, error: buyoutCapabilityError.code, message: buyoutCapabilityError.message };
    }

    const remainingTarget = Math.max(0, offer.target_units - offer.accepted_units);
    const acceptedUnits = Math.min(payload.units, remainingTarget);
    if (acceptedUnits <= 0) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'Buyout offer target already fulfilled',
      };
    }

    const acceptanceNotionalGbp = roundTo(acceptedUnits * Number(offer.offer_price_gbp), 2);

    const holderEligibility = await evaluateMarketEligibility(client, {
      userId: payload.holderUserId,
      market: 'co-own',
      orderNotionalGbp: acceptanceNotionalGbp,
    });

    if (!holderEligibility.allowed) {
      await client.query('ROLLBACK');

      await appendComplianceAuditSafe(request, {
        eventType: 'buyout.accept.blocked.holder_eligibility',
        subjectUserId: payload.holderUserId,
        payload: {
          offerId,
          assetId: offer.asset_id,
          acceptedUnits,
          acceptanceNotionalGbp,
          code: holderEligibility.code,
          message: holderEligibility.message,
        },
      });

      reply.code(403);
      return {
        ok: false,
        error: holderEligibility.message,
        code: holderEligibility.code,
      };
    }

    const bidderEligibility = await evaluateMarketEligibility(client, {
      userId: offer.bidder_user_id,
      market: 'co-own',
      orderNotionalGbp: acceptanceNotionalGbp,
    });

    if (!bidderEligibility.allowed) {
      await client.query('ROLLBACK');

      await appendComplianceAuditSafe(request, {
        eventType: 'buyout.accept.blocked.bidder_eligibility',
        subjectUserId: offer.bidder_user_id,
        payload: {
          offerId,
          assetId: offer.asset_id,
          acceptedUnits,
          acceptanceNotionalGbp,
          code: bidderEligibility.code,
          message: bidderEligibility.message,
        },
      });

      reply.code(403);
      return {
        ok: false,
        error: 'Buyout bidder no longer eligible for this jurisdiction.',
        code: bidderEligibility.code,
      };
    }

    const amlAssessment = await evaluateAmlRisk(client, {
      userId: payload.holderUserId,
      market: 'co-own',
      amountGbp: acceptanceNotionalGbp,
      counterpartyUserId: offer.bidder_user_id,
    });

    if (amlAssessment.shouldBlock) {
      await client.query('ROLLBACK');

      if (amlAssessment.shouldCreateAlert) {
        amlAlert = await createAmlAlert(db, {
          userId: payload.holderUserId,
          relatedUserId: offer.bidder_user_id,
          market: 'co-own',
          eventType: 'trade',
          amountGbp: acceptanceNotionalGbp,
          referenceId: offerId,
          ruleCode: 'AML_BUYOUT_ACCEPT_BLOCK',
          notes: 'Buyout acceptance blocked by AML controls',
          context: {
            offerId,
            assetId: offer.asset_id,
            holderUserId: payload.holderUserId,
            bidderUserId: offer.bidder_user_id,
            acceptedUnits,
          },
          assessment: amlAssessment,
        });
      }

      await appendComplianceAuditSafe(request, {
        eventType: 'buyout.accept.blocked.aml',
        subjectUserId: payload.holderUserId,
        payload: {
          offerId,
          assetId: offer.asset_id,
          acceptedUnits,
          acceptanceNotionalGbp,
          riskScore: amlAssessment.riskScore,
          riskLevel: amlAssessment.riskLevel,
          alertId: amlAlert?.alertId ?? null,
        },
      });

      reply.code(403);
      return {
        ok: false,
        error: 'Buyout acceptance blocked by AML controls.',
        code: 'AML_BLOCKED',
        riskLevel: amlAssessment.riskLevel,
        alertId: amlAlert?.alertId ?? null,
      };
    }

    // FIN-02: buyout settlement prices the GBP→1ZE legs through the same
    // versioned quote the order path resolves — never a raw ×1000.
    const buyoutSettlementRate = await resolveCoOwnSettlementRateContext(client);

    await applyCoOwnTransfer(client, coOwnTransferLedgerDeps, {
      assetId: offer.asset_id,
      buyerId: offer.bidder_user_id,
      sellerId: payload.holderUserId,
      units: acceptedUnits,
      unitPriceGbp: Number(offer.offer_price_gbp),
      feeGbp: 0,
      sourceType: 'buyout',
      buyOrderId: null,
      sellOrderId: null,
      enforceSellerHolding: true,
      settlement: buyoutSettlementRate,
    });

    await client.query(
      `
        INSERT INTO coOwn_buyout_acceptances (
          offer_id,
          holder_user_id,
          units,
          status,
          responded_at,
          metadata
        )
        VALUES ($1, $2, $3, 'accepted', NOW(), $4::jsonb)
        ON CONFLICT (offer_id, holder_user_id)
        DO UPDATE
          SET
            -- Ledger honesty: each accept call transfers acceptedUnits
            -- via applyCoOwnTransfer and accumulates offer.accepted_units.
            -- The acceptance row must therefore accumulate too — overwriting
            -- units would understate the holder's total committed units on
            -- a second acceptance (transferred 3+2 but row says 2).
            units = CASE
              WHEN coOwn_buyout_acceptances.status = 'accepted'
                THEN coOwn_buyout_acceptances.units + EXCLUDED.units
              ELSE EXCLUDED.units
            END,
            status = EXCLUDED.status,
            responded_at = NOW(),
            metadata = coOwn_buyout_acceptances.metadata || EXCLUDED.metadata
      `,
      [offerId, payload.holderUserId, acceptedUnits, toJsonString(payload.metadata ?? {})]
    );

    const nextAcceptedUnits = offer.accepted_units + acceptedUnits;
    // B11/U47: An offer remains accept-capable ('open') until filled or
    // expired. A partial acceptance must NOT change the status to
    // 'accepted' — that would cause the next holder's acceptance to be
    // rejected with "offer is no longer open". Two holders can contribute
    // sequentially; the offer only closes when accepted_units reaches
    // target_units ('settled') or the deadline passes ('expired').
    const nextStatus = nextAcceptedUnits >= offer.target_units ? 'settled' : 'open';

    await client.query(
      `
        UPDATE coOwn_buyout_offers
        SET
          accepted_units = $2,
          status = $3,
          updated_at = NOW()
        WHERE id = $1
      `,
      [offerId, nextAcceptedUnits, nextStatus]
    );

    const bidderHolding = await getCoOwnHoldingForUpdate(client, offer.bidder_user_id, offer.asset_id);
    const bidderUnits = bidderHolding?.units_owned ?? 0;
    if (nextStatus === 'settled' && bidderUnits >= offer.total_units) {
      await client.query(
        `
          UPDATE coOwn_assets
          SET is_open = FALSE, updated_at = NOW()
          WHERE id = $1
        `,
        [offer.asset_id]
      );
    }

    const nextHolders = await recalcCoOwnHolders(client, offer.asset_id);
    await client.query(
      `
        UPDATE coOwn_assets
        SET holders = $2, updated_at = NOW()
        WHERE id = $1
      `,
      [offer.asset_id, nextHolders]
    );

    if (amlAssessment.shouldCreateAlert) {
      amlAlert = await createAmlAlert(client, {
        userId: payload.holderUserId,
        relatedUserId: offer.bidder_user_id,
        market: 'co-own',
        eventType: 'trade',
        amountGbp: acceptanceNotionalGbp,
        referenceId: offerId,
        ruleCode: 'AML_BUYOUT_ACCEPT_MONITOR',
        notes: 'Buyout acceptance generated elevated AML risk score',
        context: {
          offerId,
          assetId: offer.asset_id,
          holderUserId: payload.holderUserId,
          bidderUserId: offer.bidder_user_id,
          acceptedUnits,
        },
        assessment: amlAssessment,
      });
    }

    // C6: the offer just went fully subscribed — tell the bidder through
    // the durable outbox (the per-acceptance notification above already
    // fired for this holder's units).
    if (nextStatus === 'settled') {
      await appendDomainEvent(client, {
        aggregateType: 'coown_buyout_offer',
        aggregateId: `coown_buyout_offer:${offerId}`,
        eventType: 'coown.buyout.settled',
        payload: {
          offerId,
          assetId: offer.asset_id,
          bidderUserId: offer.bidder_user_id,
          acceptedUnits: nextAcceptedUnits,
          targetUnits: offer.target_units,
          offerPriceGbp: Number(offer.offer_price_gbp),
        },
        actorId: payload.holderUserId,
        idempotencyKey: `coown_buyout_settled_${offerId}`,
        deduplicationKey: `coown_buyout_settled_${offerId}`,
      });
    }

    await client.query('COMMIT');

    publishRealtimeEvent({
      topic: `co-own.asset:${offer.asset_id}`,
      type: 'buyout.offer.accepted',
      payload: {
        offerId,
        holderUserId: payload.holderUserId,
        units: acceptedUnits,
        acceptedUnits: nextAcceptedUnits,
        status: nextStatus,
      },
    });

    try {
      await queueUserNotification({
        userId: offer.bidder_user_id,
        title: 'Buyout accepted',
        body: `${payload.holderUserId} accepted ${acceptedUnits} units from your buyout offer.`,
        eventType: 'coown_buyout_accepted',
        payload: {
          offerId,
          assetId: offer.asset_id,
          holderUserId: payload.holderUserId,
          units: acceptedUnits,
          event: 'buyout_acceptance',
        },
        route: { screen: 'AssetDetail', params: { assetId: offer.asset_id } },
        metadata: {
          source: 'buyout_accept_route',
        },
      });
    } catch (error) {
      request.log.error({ err: error, offerId }, 'Failed to queue bidder buyout notification');
    }

    await appendComplianceAuditSafe(request, {
      eventType: 'buyout.accepted',
      subjectUserId: payload.holderUserId,
      payload: {
        offerId,
        assetId: offer.asset_id,
        holderUserId: payload.holderUserId,
        bidderUserId: offer.bidder_user_id,
        acceptedUnits,
        status: nextStatus,
        amlAlertId: amlAlert?.alertId ?? null,
      },
    });

    return {
      ok: true,
      offer: {
        id: offerId,
        assetId: offer.asset_id,
        bidderUserId: offer.bidder_user_id,
        offerPriceGbp: Number(offer.offer_price_gbp),
        targetUnits: offer.target_units,
        acceptedUnits: nextAcceptedUnits,
        status: nextStatus,
        expiresAt: offer.expires_at,
      },
      accepted: {
        holderUserId: payload.holderUserId,
        units: acceptedUnits,
      },
      aml: amlAlert
        ? {
          alertId: amlAlert.alertId,
          status: amlAlert.status,
        }
        : null,
    };
  } catch (error) {
    await client.query('ROLLBACK');

    const apiError = getApiError(error);
    if (apiError) {
      // FIN-06/FIN-07: settlement rejections (lockup 423, insufficient
      // balance, missing counterparty wallet, FX unavailable) surface with
      // their named code + status — never an opaque 500.
      reply.code(apiError.statusCode ?? (apiError.code === 'CO_OWN_SELLER_UNITS_INSUFFICIENT' ? 409 : 500));
      return {
        ok: false,
        error: apiError.message,
        code: apiError.code,
        details: apiError.details,
      };
    }

    reply.code(500);
    return {
      ok: false,
      error: `Unable to accept buyout offer: ${(error as Error).message}`,
    };
  } finally {
    client.release();
  }
});

// ── Lookup co-own asset by listing ID ──
// Returns the co-own asset associated with a standard listing, if one exists.
// This powers the "Buy Shares" section on the listing detail screen — when a
// listing has been syndicated into a co-own asset, the listing detail page
// shows share availability, price per unit, and a CTA to the trade screen.
app.get('/co-own/assets/by-listing/:listingId', async (request, reply) => {
  const paramsSchema = z.object({ listingId: z.string().min(2).max(128) });
  const { listingId } = paramsSchema.parse(request.params);

  const result = await db.query<{
    id: string;
    listing_id: string;
    issuer_id: string;
    title: string;
    image_url: string | null;
    total_units: number;
    available_units: number;
    unit_price_gbp: number;
    is_open: boolean;
    created_at: string;
    issuer_username: string | null;
    issuer_display_name: string | null;
    issuer_avatar: string | null;
  }>(
    `SELECT
       sa.id, sa.listing_id, sa.issuer_id, sa.title, sa.image_url,
       sa.total_units, sa.available_units, sa.unit_price_gbp, sa.is_open,
       sa.created_at,
       u.username AS issuer_username,
       u.display_name AS issuer_display_name,
       u.avatar AS issuer_avatar
     FROM coOwn_assets sa
     LEFT JOIN users u ON u.id = sa.issuer_id
     WHERE sa.listing_id = $1
     ORDER BY sa.created_at DESC
     LIMIT 1`,
    [listingId]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(404);
    return { ok: false, error: 'No co-own asset found for this listing' };
  }

  return {
    ok: true,
    asset: {
      id: row.id,
      listingId: row.listing_id,
      issuerId: row.issuer_id,
      title: row.title,
      imageUrl: row.image_url,
      totalUnits: row.total_units,
      availableUnits: row.available_units,
      unitPriceGbp: Number(row.unit_price_gbp),
      isOpen: row.is_open,
      createdAt: row.created_at,
      issuer: row.issuer_username
        ? {
            username: row.issuer_username,
            displayName: row.issuer_display_name,
            avatar: row.issuer_avatar,
          }
        : null,
    },
  };
});

app.get('/co-own/assets/:assetId', async (request, reply) => {
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const { assetId } = paramsSchema.parse(request.params);

  const result = await db.query<{
    id: string;
    listing_id: string;
    issuer_id: string;
    title: string;
    image_url: string | null;
    total_units: number;
    available_units: number;
    unit_price_gbp: number;
    unit_price_stable: number;
    settlement_mode: string;
    issuer_jurisdiction: string | null;
    market_move_pct_24h: number;
    holders: number;
    volume_24h_gbp: number;
    is_open: boolean;
    created_at: string;
    updated_at: string;
    issuer_username: string | null;
    issuer_display_name: string | null;
    issuer_avatar: string | null;
    issuer_location: string | null;
    issuer_verification_tier: 'email' | 'id' | 'seller' | null;
    issuer_verification_tier_set_at: string | null;
    issuer_seller_standards_met: boolean | null;
    legal_vehicle_type: 'spv' | 'llc' | 'trust' | 'series_llc' | 'none' | null;
    legal_vehicle_name: string | null;
    legal_vehicle_jurisdiction: string | null;
    custodian_name: string | null;
    custodian_location: string | null;
    custody_insured: boolean;
    custody_insurer: string | null;
    custody_policy_ref: string | null;
    custody_coverage_gbp: string | number | null;
    authenticity_status: 'unverified' | 'pending' | 'verified' | null;
    authenticity_method: string | null;
    authenticity_verified_at: string | null;
    provenance: string | null;
    condition_grade: string | null;
    appraisal_value_gbp: string | number | null;
    appraisal_valued_at: string | null;
    appraisal_valuer: string | null;
    appraisal_evidence_ref: string | null;
    appraisal_provenance: string | null;
    appraisal_reviewed_by: string | null;
    appraisal_reviewed_at: string | null;
    custody_insurance_provenance: string | null;
    custody_insurance_reviewed_by: string | null;
    custody_insurance_reviewed_at: string | null;
    buyer_protection: boolean;
    buyer_protection_terms_url: string | null;
    listing_tier: 'preview' | 'listed' | 'badged' | 'delisted';
    escrow_partner: string | null;
    escrow_terms_url: string | null;
    settlement_eta_hours: number | null;
    safeguarded: boolean;
    safeguarding_partner: string | null;
    safeguarding_evidence_url: string | null;
    safeguarding_terms_url: string | null;
    recourse_agreement_signed: boolean;
    recourse_status: string | null;
    total_traded_value_gbp: string | number;
    active_verification_demands: number;
    lockup_end_date: string | null;
    lockup_months: number | null;
    management_fee_pct: string | number | null;
    performance_fee_pct: string | number | null;
    platform_fee_pct: string | number | null;
    sourcing_fee_gbp: string | number | null;
  }>(
    `
      SELECT
        sa.*,
        u.username AS issuer_username,
        u.display_name AS issuer_display_name,
        u.avatar AS issuer_avatar,
        u.location AS issuer_location,
        ivp.verification_tier AS issuer_verification_tier,
        ivp.verification_tier_set_at AS issuer_verification_tier_set_at,
        ivp.seller_standards_met AS issuer_seller_standards_met
      FROM coOwn_assets sa
      LEFT JOIN users u ON u.id = sa.issuer_id
      LEFT JOIN coown_issuer_verification_profile ivp ON ivp.user_id = sa.issuer_id
      WHERE sa.id = $1
      LIMIT 1
    `,
    [assetId]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(404);
    return { ok: false, error: 'Asset not found' };
  }

  const trustEventsResult = await db.query<{
    event_type: string;
    changed_by: string | null;
    created_at: string;
  }>(
    `
      SELECT event_type, changed_by, created_at
      FROM coown_asset_trust_events
      WHERE asset_id = $1
      ORDER BY created_at DESC
      LIMIT 10
    `,
    [assetId]
  );

  // Freshness derives from the *actual* valuation date, never from when the
  // issuer filed it — that distinction is the entire point of the R8 fix.
  const appraisalStaleDays = appraisalAgeDays(row.appraisal_valued_at);

  const marketAuditResult = await db.query<{
    id: number;
    event_type: string;
    event_payload: unknown;
    created_at: string;
  }>(
    `SELECT id, event_type, event_payload, created_at
     FROM coown_market_audit_events
     WHERE asset_id = $1 AND visibility = 'public'
     ORDER BY created_at DESC, id DESC
     LIMIT 10`,
    [assetId]
  );

  const staleMarkResult = await db.query<{ last_event_at: string | null }>(
    `SELECT MAX(created_at) AS last_event_at FROM coown_market_audit_events
     WHERE asset_id = $1 AND visibility = 'public'`,
    [assetId]
  );
  const lastMarketEventAt = staleMarkResult.rows[0]?.last_event_at ?? null;
  const staleMarkDays = lastMarketEventAt
    ? Math.max(0, Math.floor((Date.now() - new Date(lastMarketEventAt).getTime()) / (24 * 60 * 60 * 1000)))
    : null;

  const snapshotResult = await db.query<{
    last_execution_price_gbp: string | null;
    last_execution_at: string | null;
    volume_24h_gbp: string | null;
    price_24h_ago_gbp: string | null;
    best_bid_gbp: string | null;
    best_ask_gbp: string | null;
    order_book_updated_at: string | null;
  }>(
    `
      WITH last_trade AS (
        SELECT unit_price_gbp, created_at
        FROM coOwn_trades
        WHERE asset_id = $1 AND settlement_status = 'settled'
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      ),
      vol_24h AS (
        SELECT COALESCE(SUM(notional_gbp), 0)::text AS volume
        FROM coOwn_trades
        WHERE asset_id = $1
          AND settlement_status = 'settled'
          AND created_at >= NOW() - INTERVAL '24 hours'
      ),
      price_24h_ago AS (
        SELECT unit_price_gbp
        FROM coOwn_trades
        WHERE asset_id = $1
          AND settlement_status = 'settled'
          AND created_at < NOW() - INTERVAL '24 hours'
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      ),
      best_bid AS (
        SELECT MAX(unit_price_gbp)::text AS price
        FROM coOwn_orders
        WHERE asset_id = $1
          AND side = 'buy'
          AND status IN ('open', 'partially_filled')
          AND remaining_units > 0
          AND (expires_at IS NULL OR expires_at > NOW())
      ),
      best_ask AS (
        SELECT MIN(unit_price_gbp)::text AS price
        FROM coOwn_orders
        WHERE asset_id = $1
          AND side = 'sell'
          AND status IN ('open', 'partially_filled')
          AND remaining_units > 0
          AND (expires_at IS NULL OR expires_at > NOW())
      ),
      order_book_mark AS (
        SELECT MAX(updated_at) AS updated_at
        FROM coOwn_orders
        WHERE asset_id = $1
          AND status IN ('open', 'partially_filled')
          AND remaining_units > 0
          AND (expires_at IS NULL OR expires_at > NOW())
      )
      SELECT
        (SELECT unit_price_gbp::text FROM last_trade) AS last_execution_price_gbp,
        (SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM last_trade) AS last_execution_at,
        (SELECT volume FROM vol_24h) AS volume_24h_gbp,
        (SELECT unit_price_gbp::text FROM price_24h_ago) AS price_24h_ago_gbp,
        (SELECT price FROM best_bid) AS best_bid_gbp,
        (SELECT price FROM best_ask) AS best_ask_gbp,
        (SELECT to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM order_book_mark) AS order_book_updated_at
    `,
    [assetId]
  );

  const snap = snapshotResult.rows[0];
  const lastExecutionPriceGbp = snap?.last_execution_price_gbp
    ? Number(snap.last_execution_price_gbp)
    : null;
  const price24hAgo = snap?.price_24h_ago_gbp ? Number(snap.price_24h_ago_gbp) : null;
  const volume24h = snap?.volume_24h_gbp ? Number(snap.volume_24h_gbp) : 0;
  let marketMovePct24h: number | null = null;
  if (lastExecutionPriceGbp != null && price24hAgo != null && price24hAgo > 0) {
    marketMovePct24h = ((lastExecutionPriceGbp - price24hAgo) / price24hAgo) * 100;
  }

  // `asOf` is the response assembly time. `sourceAsOf` is the newest
  // timestamp represented by the snapshot, which is the value clients must
  // use for freshness labels. A freshly assembled response must not make an
  // old market mark look live.
  const marketSourceTimes = [
    lastMarketEventAt,
    snap?.last_execution_at ?? null,
    snap?.order_book_updated_at ?? null,
  ]
    .map((value) => (value ? new Date(value).getTime() : Number.NaN))
    .filter((value) => Number.isFinite(value));
  const sourceAsOf = marketSourceTimes.length > 0
    ? new Date(Math.max(...marketSourceTimes)).toISOString()
    : row.updated_at;

  const marketSnapshot = {
    version: 1,
    asOf: new Date().toISOString(),
    sourceAsOf,
    connectionStatus: row.is_open
      ? (staleMarkDays != null && staleMarkDays > 7 ? 'stale' : 'live')
      : 'closed',
    lastExecutionPriceGbp,
    lastExecutionAt: snap?.last_execution_at ?? null,
    volume24hGbp: volume24h > 0 ? volume24h : null,
    marketMovePct24h,
    bestBidGbp: snap?.best_bid_gbp ? Number(snap.best_bid_gbp) : null,
    bestAskGbp: snap?.best_ask_gbp ? Number(snap.best_ask_gbp) : null,
  };

  const historyAsOf = new Date();
  const weekStart = new Date(historyAsOf.getTime() - 7 * 86_400_000);
  const week = await loadCoOwnPriceHistory(db, assetId, '1d', 8, weekStart, historyAsOf);
  const candles = week.map((c) => ({
    timestamp: c.timestamp,
    periodStart: c.periodStart,
    periodEnd: c.periodEnd,
    openGbp: c.openGbpMinor / 100,
    highGbp: c.highGbpMinor / 100,
    lowGbp: c.lowGbpMinor / 100,
    closeGbp: c.closeGbpMinor / 100,
    volume: c.volumeUnits,
  }));

  const rightsResult = await db.query<{
    id: string;
    version: number;
    rights_type: string;
    jurisdiction: string;
    governing_law: string | null;
    summary_terms: string;
    transferable: boolean;
    min_holding_units: number;
    published_at: string;
    tbc_eta_date: string | null;
    tbc_reason: string | null;
    economic_rights: string | null;
    voting_rights: string | null;
    exit_rights: string | null;
    fee_rights: string | null;
  }>(
    `
      SELECT id, version, rights_type, jurisdiction, governing_law,
             summary_terms, transferable, min_holding_units, published_at,
             tbc_eta_date, tbc_reason,
             economic_rights, voting_rights, exit_rights, fee_rights
      FROM coown_rights
      WHERE asset_id = $1 AND status = 'published'
      ORDER BY version DESC
      LIMIT 1
    `,
    [assetId]
  );

  const rights = rightsResult.rows[0]
    ? {
        id: rightsResult.rows[0].id,
        version: rightsResult.rows[0].version,
        rightsType: rightsResult.rows[0].rights_type,
        jurisdiction: rightsResult.rows[0].jurisdiction,
        governingLaw: rightsResult.rows[0].governing_law,
        summaryTerms: rightsResult.rows[0].summary_terms,
        transferable: rightsResult.rows[0].transferable,
        minHoldingUnits: rightsResult.rows[0].min_holding_units,
        publishedAt: rightsResult.rows[0].published_at,
        tbcEtaDate: rightsResult.rows[0].tbc_eta_date,
        tbcReason: rightsResult.rows[0].tbc_reason,
        economicRights: rightsResult.rows[0].economic_rights,
        votingRights: rightsResult.rows[0].voting_rights,
        exitRights: rightsResult.rows[0].exit_rights,
        feeRights: rightsResult.rows[0].fee_rights,
      }
    : null;

  const riskResult = await db.query<{
    id: string;
    version: number;
    market_risk: string | null;
    liquidity_risk: string | null;
    custody_risk: string | null;
    regulatory_risk: string | null;
    counterparty_risk: string | null;
    other_risks: string | null;
    published_at: string;
  }>(
    `SELECT id, version, market_risk, liquidity_risk, custody_risk,
            regulatory_risk, counterparty_risk, other_risks, published_at
     FROM coown_risk_disclosures
     WHERE asset_id = $1 AND status = 'published'
     ORDER BY version DESC
     LIMIT 1`,
    [assetId]
  );

  const riskDisclosures = riskResult.rows[0]
    ? {
        marketRisk: riskResult.rows[0].market_risk,
        liquidityRisk: riskResult.rows[0].liquidity_risk,
        custodyRisk: riskResult.rows[0].custody_risk,
        regulatoryRisk: riskResult.rows[0].regulatory_risk,
        counterpartyRisk: riskResult.rows[0].counterparty_risk,
        otherRisks: riskResult.rows[0].other_risks,
        publishedAt: riskResult.rows[0].published_at,
      }
    : null;

  // Lifecycle projection inputs: an active exit corporate action (announced or
  // executing) terminally closes the secondary market. This matches the
  // hasActiveExitAction guard used by command endpoints (line 755), so the
  // detail endpoint and command endpoints apply the same lifecycle policy.
  const exitActionResult = await db.query<{ id: string }>(
    `SELECT id FROM coown_corporate_actions
     WHERE asset_id = $1 AND action_type = 'exit'
       AND status IN ('announced', 'executing')
     LIMIT 1`,
    [assetId]
  );
  const hasExitAction = exitActionResult.rows.length > 0;

  const haltState = await getOnezeMintBurnHaltState();

  const offeringStatus = computeOfferingStatus(row.is_open, row.available_units);
  const marketStatus = computeMarketStatus(offeringStatus, hasExitAction, haltState.halted);
  const capabilities = resolveCoOwnCapabilities(marketStatus);

  // Embed the single most recent active (status = 'open') buyout offer for
  // this asset. The coOwn_buyout_offers table uses 'open' as the active status
  // (not 'active' or 'pending'); there is no expiry_date column, so expiry is
  // derived from expires_at. offer_price_gbp is a per-unit price (the trade
  // path multiplies it by accepted units for the notional), so premiumPct is
  // computed against the current reference mark: the last settled secondary
  // execution when one exists, otherwise the asset's primary unit price —
  // the same fallback the trade path applies for referencePriceGbp.
  // premiumPct stays null only when no positive mark exists.
  const activeBuyoutOfferResult = await db.query<{
    offer_price_gbp: string;
    expires_at: string | null;
  }>(
    `
      SELECT offer_price_gbp::text, expires_at::text
      FROM coOwn_buyout_offers
      WHERE asset_id = $1
        AND status = 'open'
        AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [assetId]
  );
  const activeBuyoutOfferRow = activeBuyoutOfferResult.rows[0] ?? null;
  const buyoutMarkGbp = lastExecutionPriceGbp ?? Number(row.unit_price_gbp);
  const buyoutPremiumPct =
    activeBuyoutOfferRow != null && Number.isFinite(buyoutMarkGbp) && buyoutMarkGbp > 0
      ? roundTo(((Number(activeBuyoutOfferRow.offer_price_gbp) - buyoutMarkGbp) / buyoutMarkGbp) * 100, 2)
      : null;

  return {
    ok: true,
    item: parseCoOwnAssetRead(serializeCoOwnDateValues({
      id: row.id,
      listingId: row.listing_id,
      issuerId: row.issuer_id,
      issuer: row.issuer_username
        ? {
            username: row.issuer_username,
            displayName: row.issuer_display_name,
            avatar: row.issuer_avatar,
            location: row.issuer_location,
          }
        : null,
      issuerVerification: row.issuer_verification_tier
        ? {
            tier: row.issuer_verification_tier,
            tierSetAt: row.issuer_verification_tier_set_at,
            kycVerified: row.issuer_verification_tier === 'id' || row.issuer_verification_tier === 'seller',
            sellerStandardsMet: row.issuer_seller_standards_met ?? false,
          }
        : null,
      title: row.title,
      imageUrl: row.image_url,
      totalUnits: row.total_units,
      availableUnits: row.available_units,
      unitPriceGbp: Number(row.unit_price_gbp),
      unitPriceStable: Number(row.unit_price_stable),
      settlementMode: row.settlement_mode,
      issuerJurisdiction: row.issuer_jurisdiction,
      marketMovePct24h: row.market_move_pct_24h == null ? null : Number(row.market_move_pct_24h),
      holders: row.holders,
      volume24hGbp: row.volume_24h_gbp == null ? null : Number(row.volume_24h_gbp),
      isOpen: row.is_open,
      offeringStatus,
      marketStatus,
      capabilities,
      lastTradePriceGbp: lastExecutionPriceGbp,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      legalVehicleType: row.legal_vehicle_type,
      legalVehicleName: row.legal_vehicle_name,
      legalVehicleJurisdiction: row.legal_vehicle_jurisdiction,
      custodianName: row.custodian_name,
      custodianLocation: row.custodian_location,
      custodyInsured: row.custody_insured,
      custodyInsurer: row.custody_insurer,
      custodyPolicyRef: row.custody_policy_ref,
      custodyCoverageGbp: row.custody_coverage_gbp == null ? null : Number(row.custody_coverage_gbp),
      // Provenance honesty: an insured declaration is issuer-reported until a
      // platform reviewer verifies it — it must never project as a verified
      // badge on the strength of the issuer's word alone.
      custodyInsuranceProvenance: resolveClaimProvenance(
        row.custody_insurance_provenance,
        row.custody_insured === true
      ),
      custodyInsuranceReviewedBy: row.custody_insurance_reviewed_by,
      custodyInsuranceReviewedAt: row.custody_insurance_reviewed_at,
      authenticityStatus: resolveAuthenticityProjection(
        row.authenticity_status,
        row.authenticity_verified_at
      ),
      authenticityMethod: row.authenticity_method,
      authenticityVerifiedAt: row.authenticity_verified_at,
      provenance: row.provenance,
      conditionGrade: row.condition_grade,
      appraisalValueGbp: row.appraisal_value_gbp == null ? null : Number(row.appraisal_value_gbp),
      appraisalValuedAt: row.appraisal_valued_at,
      appraisalValuer: row.appraisal_valuer,
      appraisalEvidenceRef: row.appraisal_evidence_ref,
      appraisalProvenance: resolveClaimProvenance(
        row.appraisal_provenance,
        row.appraisal_value_gbp != null
      ),
      appraisalReviewedBy: row.appraisal_reviewed_by,
      appraisalReviewedAt: row.appraisal_reviewed_at,
      appraisalStaleDays,
      buyerProtection: row.buyer_protection,
      buyerProtectionTermsUrl: row.buyer_protection_terms_url,
      listingTier: row.listing_tier,
      escrowPartner: row.escrow_partner,
      escrowTermsUrl: row.escrow_terms_url,
      settlementEtaHours: row.settlement_eta_hours,
      safeguarded: row.safeguarded,
      safeguardingPartner: row.safeguarding_partner,
      safeguardingEvidenceUrl: row.safeguarding_evidence_url,
      safeguardingTermsUrl: row.safeguarding_terms_url,
      recourseAgreementSigned: row.recourse_agreement_signed ?? false,
      recourseStatus: row.recourse_status ?? 'pending',
      totalTradedValueGbp: row.total_traded_value_gbp != null ? Number(row.total_traded_value_gbp) : 0,
      activeVerificationDemands: row.active_verification_demands ?? 0,
      lockupEndDate: row.lockup_end_date ? new Date(row.lockup_end_date).toISOString() : null,
      lockupMonths: row.lockup_months ?? null,
      feeSchedule: {
        managementFeePct: row.management_fee_pct != null ? Number(row.management_fee_pct) : null,
        performanceFeePct: row.performance_fee_pct != null ? Number(row.performance_fee_pct) : null,
        platformFeePct: row.platform_fee_pct != null ? Number(row.platform_fee_pct) : null,
        sourcingFeeGbp: row.sourcing_fee_gbp != null ? Number(row.sourcing_fee_gbp) : null,
      },
      activeBuyoutOffer: activeBuyoutOfferRow ? {
        priceGbp: Number(activeBuyoutOfferRow.offer_price_gbp),
        premiumPct: buyoutPremiumPct,
        expiry: activeBuyoutOfferRow.expires_at ? new Date(activeBuyoutOfferRow.expires_at).toISOString() : null,
      } : null,
      // Platform-level secondary-market fee — coOwn_assets carries no
      // per-asset trading fee column (the asset-level feeSchedule only holds
      // management/performance/platform/sourcing fees), and the trade
      // execution path charges the same constant. Reported here so clients
      // can disclose the fee before order entry.
      tradingFeeRate: CO_OWN_TRADE_FEE_RATE,
      trustAuditEvents: trustEventsResult.rows.map((e) => ({
        eventType: e.event_type,
        createdAt: e.created_at,
        changedByLabel: e.changed_by ?? null,
      })),
      staleMarkDays,
      marketAuditEvents: marketAuditResult.rows.map((e) => ({
        id: e.id,
        eventType: e.event_type,
        payload: e.event_payload,
        createdAt: e.created_at,
      })),
      marketSnapshot,
      candles,
      rights,
      riskDisclosures,
    })),
  };
});

// ── Recourse & verification demands (migration 101) ──
// Consignment-with-recourse: the seller retains physical custody of a
// fractionalised asset and signs a recourse agreement making them personally
// liable for proving authenticity/possession/condition on demand. The liable
// seller is always resolved through coown_recourse_agreements.seller_id —
// the same join the seller-hub verification_demand task uses.

type CoOwnVerificationDemandRow = {
  id: number | string;
  requested_by: string;
  demand_type: string;
  deadline: Date | string;
  status: string;
  responded_at: Date | string | null;
  evidence_url: string | null;
  evidence_urls: string[] | null;
  evidence_notes: string | null;
  inspector_verdict: string | null;
  created_at: Date | string;
};

const serializeVerificationDemand = (row: CoOwnVerificationDemandRow) => ({
  id: Number(row.id),
  requestedBy: row.requested_by,
  demandType: row.demand_type,
  deadline: new Date(row.deadline).toISOString(),
  status: row.status,
  respondedAt: row.responded_at ? new Date(row.responded_at).toISOString() : null,
  // The set is the answer. `evidenceUrl` stays, because it is the first item of
  // that set and every consumer that already renders "the evidence" reads it. A
  // demand answered before the set existed had one URL, and one URL is a
  // one-item answer: it serializes as one, not as nothing.
  evidenceUrl: row.evidence_url,
  evidenceUrls: row.evidence_urls ?? (row.evidence_url ? [row.evidence_url] : []),
  evidenceNotes: row.evidence_notes,
  inspectorVerdict: row.inspector_verdict,
  createdAt: new Date(row.created_at).toISOString(),
});

// GET /co-own/assets/:assetId/recourse — recourse posture for an asset.
// Read by the seller's verification-response flow and by buyer due
// diligence (the seller liability profile exists for display to buyers).
app.get('/co-own/assets/:assetId/recourse', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const paramsSchema = z.object({ assetId: z.string().min(2) });
  const { assetId } = paramsSchema.parse(request.params);

  const assetExists = await db.query('SELECT id FROM coOwn_assets WHERE id = $1 LIMIT 1', [assetId]);
  if (!assetExists.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Co-Own asset not found' };
  }

  const agreementResult = await db.query<{
    id: string;
    seller_id: string;
    agreement_version: number;
    agreement_url: string | null;
    signed_at: Date | string;
    max_liability_gbp: number | string;
    personal_guarantee: boolean;
    status: string;
    triggered_at: Date | string | null;
    triggered_reason: string | null;
    settled_at: Date | string | null;
    settled_amount_gbp: number | string | null;
  }>(
    `
      SELECT
        id, seller_id, agreement_version, agreement_url, signed_at,
        max_liability_gbp, personal_guarantee, status,
        triggered_at, triggered_reason, settled_at, settled_amount_gbp
      FROM coown_recourse_agreements
      WHERE asset_id = $1
      LIMIT 1
    `,
    [assetId]
  );
  const agreementRow = agreementResult.rows[0] ?? null;

  let sellerLiability: {
    totalActiveLiabilityGbp: number;
    activeAgreementCount: number;
    totalAgreementsSigned: number;
    totalRecourseTriggered: number;
    totalDebtRecoveredGbp: number;
    riskTier: string;
    backgroundCheckStatus: string;
  } | null = null;
  if (agreementRow) {
    const liabilityResult = await db.query<{
      total_active_liability_gbp: number | string;
      active_agreement_count: number;
      total_agreements_signed: number;
      total_recourse_triggered: number;
      total_debt_recovered_gbp: number | string;
      risk_tier: string;
      background_check_status: string;
    }>(
      `
        SELECT
          total_active_liability_gbp, active_agreement_count,
          total_agreements_signed, total_recourse_triggered,
          total_debt_recovered_gbp, risk_tier, background_check_status
        FROM coown_seller_liability_profile
        WHERE user_id = $1
        LIMIT 1
      `,
      [agreementRow.seller_id]
    );
    const liabilityRow = liabilityResult.rows[0];
    if (liabilityRow) {
      sellerLiability = {
        totalActiveLiabilityGbp: Number(liabilityRow.total_active_liability_gbp),
        activeAgreementCount: liabilityRow.active_agreement_count,
        totalAgreementsSigned: liabilityRow.total_agreements_signed,
        totalRecourseTriggered: liabilityRow.total_recourse_triggered,
        totalDebtRecoveredGbp: Number(liabilityRow.total_debt_recovered_gbp),
        riskTier: liabilityRow.risk_tier,
        backgroundCheckStatus: liabilityRow.background_check_status,
      };
    }
  }

  const demandsResult = await db.query<CoOwnVerificationDemandRow>(
    `
      SELECT
        id, requested_by, demand_type, deadline, status,
        responded_at, evidence_url, evidence_urls, evidence_notes,
        inspector_verdict, created_at
      FROM coown_verification_demands
      WHERE asset_id = $1
      ORDER BY created_at DESC, id DESC
    `,
    [assetId]
  );

  // Internal events are ops-only; everything else feeds the due-diligence
  // timeline and the seller's own audit trail.
  const eventsResult = await db.query<{
    id: number | string;
    event_type: string;
    event_payload: unknown;
    amount_gbp: number | string | null;
    triggered_by: string | null;
    created_at: Date | string;
  }>(
    `
      SELECT id, event_type, event_payload, amount_gbp, triggered_by, created_at
      FROM coown_recourse_events
      WHERE asset_id = $1 AND visibility <> 'internal'
      ORDER BY created_at DESC, id DESC
      LIMIT 100
    `,
    [assetId]
  );

  return {
    ok: true,
    agreement: agreementRow
      ? {
          id: agreementRow.id,
          sellerId: agreementRow.seller_id,
          version: agreementRow.agreement_version,
          agreementUrl: agreementRow.agreement_url,
          signedAt: new Date(agreementRow.signed_at).toISOString(),
          maxLiabilityGbp: Number(agreementRow.max_liability_gbp),
          personalGuarantee: agreementRow.personal_guarantee,
          status: agreementRow.status,
          triggeredAt: agreementRow.triggered_at
            ? new Date(agreementRow.triggered_at).toISOString()
            : null,
          triggeredReason: agreementRow.triggered_reason,
          settledAt: agreementRow.settled_at
            ? new Date(agreementRow.settled_at).toISOString()
            : null,
          settledAmountGbp: agreementRow.settled_amount_gbp == null
            ? null
            : Number(agreementRow.settled_amount_gbp),
        }
      : null,
    sellerLiability,
    verificationDemands: demandsResult.rows.map(serializeVerificationDemand),
    events: eventsResult.rows.map((row) => ({
      id: Number(row.id),
      eventType: row.event_type,
      payload: row.event_payload,
      amountGbp: row.amount_gbp == null ? null : Number(row.amount_gbp),
      triggeredBy: row.triggered_by,
      createdAt: new Date(row.created_at).toISOString(),
    })),
  };
});

// ── Issuer pipeline (migration 101 schema) — recourse signing, listing
// promotion, appraisal refresh and holder-initiated verification demands.
// These complete the consignment-with-recourse model the native client
// already calls: an asset is issued at 'preview' tier and only becomes
// tradeable once the issuer signs the personal-liability agreement. ────

interface CoOwnRecourseAgreementRow {
  id: string;
  seller_id: string;
  agreement_version: number;
  agreement_url: string | null;
  signed_at: Date | string;
  max_liability_gbp: number | string;
  personal_guarantee: boolean;
  status: string;
  triggered_at: Date | string | null;
  triggered_reason: string | null;
  settled_at: Date | string | null;
  settled_amount_gbp: number | string | null;
}

function serializeRecourseAgreement(row: CoOwnRecourseAgreementRow) {
  return {
    id: row.id,
    sellerId: row.seller_id,
    version: row.agreement_version,
    agreementUrl: row.agreement_url,
    signedAt: new Date(row.signed_at).toISOString(),
    maxLiabilityGbp: Number(row.max_liability_gbp),
    personalGuarantee: row.personal_guarantee,
    status: row.status,
    triggeredAt: row.triggered_at ? new Date(row.triggered_at).toISOString() : null,
    triggeredReason: row.triggered_reason,
    settledAt: row.settled_at ? new Date(row.settled_at).toISOString() : null,
    settledAmountGbp:
      row.settled_amount_gbp == null ? null : Number(row.settled_amount_gbp),
  };
}

const RECOURSE_AGREEMENT_COLS =
  'id, seller_id, agreement_version, agreement_url, signed_at, ' +
  'max_liability_gbp, personal_guarantee, status, triggered_at, ' +
  'triggered_reason, settled_at, settled_amount_gbp';

// POST /co-own/assets/:assetId/recourse-agreement — the issuer signs the
// personal-liability agreement. Signing is the act that makes the asset
// tradeable: on success the agreement row is written, the seller's
// liability profile is credited, and a 'preview' asset promotes to
// 'listed' in the same transaction (native treats signature as the last
// issuance step — it never calls promote explicitly). One agreement per
// asset (UNIQUE asset_id): a repeat sign replays the existing row.
app.post('/co-own/assets/:assetId/recourse-agreement', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const { assetId } = z.object({ assetId: z.string().min(2).max(128) }).parse(request.params);
  const body = z
    .object({
      agreementUrl: z.string().url().max(2048).optional(),
      personalGuarantee: z.boolean().default(true),
    })
    .parse(request.body ?? {});

  const assetResult = await db.query<{
    issuer_id: string;
    listing_tier: string;
    total_units: number;
    unit_price_gbp: number | string;
    title: string;
  }>(
    `SELECT issuer_id, listing_tier, total_units, unit_price_gbp, title
     FROM coOwn_assets WHERE id = $1 LIMIT 1`,
    [assetId]
  );
  const asset = assetResult.rows[0];
  if (!asset) {
    reply.code(404);
    return { ok: false, error: 'Asset not found' };
  }
  if (asset.issuer_id !== request.authUser.userId) {
    reply.code(403);
    return { ok: false, error: 'Only the issuer can sign the recourse agreement' };
  }

  // Replay path — a prior sign (or a crashed retry) already wrote the row.
  const existing = await db.query<CoOwnRecourseAgreementRow>(
    `SELECT ${RECOURSE_AGREEMENT_COLS} FROM coown_recourse_agreements
     WHERE asset_id = $1 AND status = 'active' LIMIT 1`,
    [assetId]
  );
  if (existing.rows[0]) {
    // A 'preview' asset with a signed agreement should never stay preview —
    // reconcile the tier here so a failed promote can never strand it.
    if (asset.listing_tier === 'preview') {
      await db.query(
        `UPDATE coOwn_assets SET listing_tier = 'listed', updated_at = NOW() WHERE id = $1`,
        [assetId]
      );
    }
    return { ok: true, agreement: serializeRecourseAgreement(existing.rows[0]) };
  }

  const maxLiability = roundTo(asset.total_units * Number(asset.unit_price_gbp), 2);
  const agreementId = `ra_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const signatureIp = request.ip ?? null;
  const signatureUa =
    typeof request.headers['user-agent'] === 'string'
      ? request.headers['user-agent'].slice(0, 512)
      : null;

  const client = await db.connect();
  let agreement: CoOwnRecourseAgreementRow;
  try {
    await client.query('BEGIN');

    const inserted = await client.query<CoOwnRecourseAgreementRow>(
      `
        INSERT INTO coown_recourse_agreements (
          id, asset_id, seller_id, agreement_url,
          signature_ip, signature_user_agent,
          total_units_at_signing, unit_price_at_signing, max_liability_gbp,
          personal_guarantee
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (asset_id) DO NOTHING
        RETURNING ${RECOURSE_AGREEMENT_COLS}
      `,
      [
        agreementId,
        assetId,
        asset.issuer_id,
        body.agreementUrl ?? null,
        signatureIp,
        signatureUa,
        asset.total_units,
        Number(asset.unit_price_gbp),
        maxLiability,
        body.personalGuarantee,
      ]
    );

    const row = inserted.rows[0];
    if (!row) {
      // Lost the race — the concurrent signer owns the row; replay it.
      await client.query('ROLLBACK');
      const replayed = await db.query<CoOwnRecourseAgreementRow>(
        `SELECT ${RECOURSE_AGREEMENT_COLS} FROM coown_recourse_agreements
         WHERE asset_id = $1 LIMIT 1`,
        [assetId]
      );
      return { ok: true, agreement: serializeRecourseAgreement(replayed.rows[0]!) };
    }
    agreement = row;

    await client.query(
      `
        UPDATE coOwn_assets
        SET recourse_agreement_signed = TRUE,
            recourse_status = 'active',
            listing_tier = CASE WHEN listing_tier = 'preview' THEN 'listed' ELSE listing_tier END,
            updated_at = NOW()
        WHERE id = $1
      `,
      [assetId]
    );

    // Seller liability profile — one row per seller, upserted.
    await client.query(
      `
        INSERT INTO coown_seller_liability_profile (
          user_id, total_active_liability_gbp, active_agreement_count,
          total_agreements_signed
        ) VALUES ($1, $2, 1, 1)
        ON CONFLICT (user_id) DO UPDATE SET
          total_active_liability_gbp = coown_seller_liability_profile.total_active_liability_gbp + EXCLUDED.total_active_liability_gbp,
          active_agreement_count = coown_seller_liability_profile.active_agreement_count + 1,
          total_agreements_signed = coown_seller_liability_profile.total_agreements_signed + 1,
          updated_at = NOW()
      `,
      [asset.issuer_id, maxLiability]
    );

    await client.query(
      `
        INSERT INTO coown_recourse_events (
          asset_id, agreement_id, event_type, event_payload, amount_gbp,
          triggered_by, visibility
        ) VALUES ($1, $2, 'agreement_signed', $3::jsonb, $4, $5, 'public')
      `,
      [
        assetId,
        agreement.id,
        toJsonString({
          agreementVersion: agreement.agreement_version,
          personalGuarantee: body.personalGuarantee,
          totalUnits: asset.total_units,
        }),
        maxLiability,
        asset.issuer_id,
      ]
    );

    // Market audit — a tier transition is a public market fact.
    if (asset.listing_tier === 'preview') {
      await client.query(
        `
          INSERT INTO coown_market_audit_events (
            asset_id, event_type, event_payload, visibility, created_by
          ) VALUES ($1, 'listing_tier_transition', $2::jsonb, 'public', $3)
        `,
        [assetId, toJsonString({ from: 'preview', to: 'listed' }), asset.issuer_id]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    app.log.error({ err, assetId }, 'POST /co-own recourse-agreement failed');
    reply.code(500);
    return { ok: false, error: 'Failed to sign recourse agreement' };
  } finally {
    client.release();
  }

  return { ok: true, agreement: serializeRecourseAgreement(agreement) };
});

// POST /co-own/assets/:assetId/promote — explicit preview→listed flip for
// assets that signed recourse but never got promoted (crash recovery, or
// assets created before signing auto-promoted). Idempotent: already-listed
// or worse tiers replay their current tier instead of erroring.
app.post('/co-own/assets/:assetId/promote', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const { assetId } = z.object({ assetId: z.string().min(2).max(128) }).parse(request.params);

  const assetResult = await db.query<{ issuer_id: string; listing_tier: string }>(
    `SELECT issuer_id, listing_tier FROM coOwn_assets WHERE id = $1 LIMIT 1`,
    [assetId]
  );
  const asset = assetResult.rows[0];
  if (!asset) {
    reply.code(404);
    return { ok: false, error: 'Asset not found' };
  }
  if (asset.issuer_id !== request.authUser.userId && request.authUser.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'Only the issuer can promote this asset' };
  }
  if (asset.listing_tier !== 'preview') {
    return { ok: true, listingTier: asset.listing_tier };
  }

  const agreement = await db.query(
    `SELECT id FROM coown_recourse_agreements
     WHERE asset_id = $1 AND status = 'active' LIMIT 1`,
    [assetId]
  );
  if (!agreement.rowCount) {
    reply.code(409);
    return {
      ok: false,
      error: 'A signed recourse agreement is required before the asset can go live',
      code: 'RECOURSE_REQUIRED',
    };
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE coOwn_assets SET listing_tier = 'listed', updated_at = NOW()
       WHERE id = $1 AND listing_tier = 'preview'`,
      [assetId]
    );
    await client.query(
      `
        INSERT INTO coown_market_audit_events (
          asset_id, event_type, event_payload, visibility, created_by
        ) VALUES ($1, 'listing_tier_transition', $2::jsonb, 'public', $3)
      `,
      [assetId, toJsonString({ from: 'preview', to: 'listed' }), request.authUser.userId]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    app.log.error({ err, assetId }, 'POST /co-own promote failed');
    reply.code(500);
    return { ok: false, error: 'Failed to promote asset' };
  } finally {
    client.release();
  }

  return { ok: true, listingTier: 'listed' };
});

// POST /co-own/assets/:assetId/trust/refresh-appraisal — the issuer files a
// third-party appraisal. The valuation the issuer *declares* replaces the
// dossier figures; the change is trust-audited verbatim.
//
// R8 provenance contract: the issuer must supply the actual valuation date
// (appraisalValuedAt) and the evidence document identity
// (appraisalEvidenceRef) — this endpoint used to stamp appraisal_valued_at =
// NOW(), which let an issuer refresh the *age* of a historical third-party
// valuation without touching the valuation itself. updated_at still records
// when the filing reached us; appraisal_valued_at records when the valuer
// dated the work. Every issuer filing lands as issuer_reported; only the
// reviewer path (trust/review-claim) can mark it independently_verified, so
// a re-filed appraisal also resets any prior verification.
app.post('/co-own/assets/:assetId/trust/refresh-appraisal', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const { assetId } = z.object({ assetId: z.string().min(2).max(128) }).parse(request.params);
  const body = z
    .object({
      appraisalValueGbp: z.number().nonnegative().max(100_000_000),
      appraisalValuer: z.string().min(2).max(180),
      appraisalValuedAt: z.string().datetime().optional(),
      appraisalEvidenceRef: z.string().min(2).max(500).optional(),
      appraisalNotes: z.string().max(4000).optional(),
    })
    .parse(request.body);

  // The filing must carry the valuation's real date and the evidence it was
  // filed against — a figure without a dated, identified document is exactly
  // the staleness laundering this route used to permit.
  if (!body.appraisalValuedAt) {
    reply.code(400);
    return {
      ok: false,
      error: 'appraisalValuedAt — the actual valuation date — is required',
      code: 'APPRAISAL_DATE_REQUIRED',
    };
  }
  if (!isAppraisalValuedAtUsable(body.appraisalValuedAt)) {
    reply.code(400);
    return {
      ok: false,
      error: 'appraisalValuedAt must be a real valuation date, not a future one',
      code: 'APPRAISAL_DATE_INVALID',
    };
  }
  if (!body.appraisalEvidenceRef) {
    reply.code(400);
    return {
      ok: false,
      error: 'appraisalEvidenceRef — the valuation document reference — is required',
      code: 'APPRAISAL_EVIDENCE_REQUIRED',
    };
  }

  const assetResult = await db.query<{ issuer_id: string }>(
    `SELECT issuer_id FROM coOwn_assets WHERE id = $1 LIMIT 1`,
    [assetId]
  );
  const asset = assetResult.rows[0];
  if (!asset) {
    reply.code(404);
    return { ok: false, error: 'Asset not found' };
  }
  if (asset.issuer_id !== request.authUser.userId && request.authUser.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'Only the issuer can refresh the appraisal' };
  }

  const refreshedAt = new Date().toISOString();
  const filedValuedAt = new Date(body.appraisalValuedAt).toISOString();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `
        UPDATE coOwn_assets
        SET appraisal_value_gbp = $2,
            appraisal_valued_at = $3,
            appraisal_valuer = $4,
            appraisal_evidence_ref = $5,
            appraisal_provenance = $6,
            appraisal_reviewed_by = NULL,
            appraisal_reviewed_at = NULL,
            updated_at = NOW()
        WHERE id = $1
      `,
      [
        assetId,
        roundTo(body.appraisalValueGbp, 2),
        filedValuedAt,
        body.appraisalValuer,
        body.appraisalEvidenceRef,
        COOWN_CLAIM_PROVENANCE.issuerReported,
      ]
    );
    await client.query(
      `
        INSERT INTO coown_asset_trust_events (asset_id, event_type, changed_by, new_payload)
        VALUES ($1, 'appraisal_refreshed', $2, $3::jsonb)
      `,
      [
        assetId,
        request.authUser.userId,
        toJsonString({
          appraisalValueGbp: roundTo(body.appraisalValueGbp, 2),
          appraisalValuer: body.appraisalValuer,
          appraisalValuedAt: filedValuedAt,
          appraisalEvidenceRef: body.appraisalEvidenceRef,
          provenance: COOWN_CLAIM_PROVENANCE.issuerReported,
          appraisalNotes: body.appraisalNotes ?? null,
        }),
      ]
    );
    await client.query(
      `
        INSERT INTO coown_market_audit_events (
          asset_id, event_type, event_payload, visibility, created_by
        ) VALUES ($1, 'appraisal_refreshed', $2::jsonb, 'public', $3)
      `,
      [
        assetId,
        toJsonString({
          appraisalValueGbp: roundTo(body.appraisalValueGbp, 2),
          appraisalValuedAt: filedValuedAt,
          provenance: COOWN_CLAIM_PROVENANCE.issuerReported,
        }),
        request.authUser.userId,
      ]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    app.log.error({ err, assetId }, 'POST /co-own refresh-appraisal failed');
    reply.code(500);
    return { ok: false, error: 'Failed to refresh appraisal' };
  } finally {
    client.release();
  }

  return {
    ok: true,
    refreshedAt,
    appraisalValuedAt: filedValuedAt,
    provenance: COOWN_CLAIM_PROVENANCE.issuerReported,
  };
});

// POST /co-own/assets/:assetId/trust/review-claim — a platform reviewer
// marks an issuer-filed claim (appraisal or custody insurance) as
// independently verified, or rejects it back to issuer_reported. This is the
// ONLY write path to 'independently_verified': issuers cannot self-verify,
// and a reviewer who is also the asset's issuer is not independent — the
// independence guard is the point of the class.
app.post('/co-own/assets/:assetId/trust/review-claim', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  if (request.authUser.role !== 'admin') {
    reply.code(403);
    return {
      ok: false,
      error: 'Only platform reviewers can verify a trust claim',
      code: 'REVIEWER_ONLY',
    };
  }
  const { assetId } = z.object({ assetId: z.string().min(2).max(128) }).parse(request.params);
  const body = z
    .object({
      claim: z.enum(['appraisal', 'custody_insurance']),
      verdict: z.enum(['verified', 'rejected']),
      notes: z.string().max(4000).optional(),
    })
    .parse(request.body);

  const assetResult = await db.query<{
    issuer_id: string;
    appraisal_value_gbp: string | number | null;
    custody_insured: boolean;
  }>(
    `SELECT issuer_id, appraisal_value_gbp, custody_insured
     FROM coOwn_assets WHERE id = $1 LIMIT 1`,
    [assetId]
  );
  const asset = assetResult.rows[0];
  if (!asset) {
    reply.code(404);
    return { ok: false, error: 'Asset not found' };
  }
  // Independence: the reviewer must not be the issuer whose claim is under
  // review — an issuer wearing an admin hat still cannot self-verify.
  if (asset.issuer_id === request.authUser.userId) {
    reply.code(403);
    return {
      ok: false,
      error: 'The reviewer must be independent of the issuer',
      code: 'REVIEWER_NOT_INDEPENDENT',
    };
  }
  const claimPresent =
    body.claim === 'appraisal'
      ? asset.appraisal_value_gbp != null
      : asset.custody_insured === true;
  if (!claimPresent) {
    reply.code(409);
    return {
      ok: false,
      error: 'There is no issuer-filed claim to review',
      code: 'CLAIM_ABSENT',
    };
  }

  const verified = body.verdict === 'verified';
  const provenance = verified
    ? COOWN_CLAIM_PROVENANCE.independentlyVerified
    : COOWN_CLAIM_PROVENANCE.issuerReported;

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Claim-presence guard on the UPDATE itself: a concurrent re-file/removal
    // landing between the presence check and this statement must not inherit
    // the verdict. rowCount 0 → 409, never a silent stamp.
    const claimGuard =
      body.claim === 'appraisal'
        ? 'AND appraisal_value_gbp IS NOT NULL'
        : 'AND custody_insured = TRUE';
    const reviewUpdate =
      body.claim === 'appraisal'
        ? await client.query(
            `
              UPDATE coOwn_assets
              SET appraisal_provenance = $2,
                  appraisal_reviewed_by = $3,
                  appraisal_reviewed_at = NOW(),
                  updated_at = NOW()
              WHERE id = $1 ${claimGuard}
            `,
            [assetId, provenance, request.authUser.userId]
          )
        : await client.query(
            `
              UPDATE coOwn_assets
              SET custody_insurance_provenance = $2,
                  custody_insurance_reviewed_by = $3,
                  custody_insurance_reviewed_at = NOW(),
                  updated_at = NOW()
              WHERE id = $1 ${claimGuard}
            `,
            [assetId, provenance, request.authUser.userId]
          );
    if (reviewUpdate.rowCount === 0) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'The claim under review changed during review — re-read and retry',
        code: 'CLAIM_CHANGED',
      };
    }
    await client.query(
      `
        INSERT INTO coown_asset_trust_events (asset_id, event_type, changed_by, new_payload)
        VALUES ($1, 'claim_reviewed', $2, $3::jsonb)
      `,
      [
        assetId,
        request.authUser.userId,
        toJsonString({
          claim: body.claim,
          verdict: body.verdict,
          provenance,
          notes: body.notes ?? null,
        }),
      ]
    );
    // A verification verdict is public-interest disclosure: buyers must be
    // able to see when a claim gained — or lost — its verified tier.
    await client.query(
      `
        INSERT INTO coown_market_audit_events (
          asset_id, event_type, event_payload, visibility, created_by
        ) VALUES ($1, 'claim_reviewed', $2::jsonb, 'public', $3)
      `,
      [
        assetId,
        toJsonString({ claim: body.claim, verdict: body.verdict, provenance }),
        request.authUser.userId,
      ]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    app.log.error({ err, assetId }, 'POST /co-own review-claim failed');
    reply.code(500);
    return { ok: false, error: 'Failed to review claim' };
  } finally {
    client.release();
  }

  return { ok: true, claim: body.claim, verdict: body.verdict, provenance };
});

// POST /co-own/assets/:assetId/verification-demand — a unit holder demands
// the custodian prove authenticity, possession or condition. Requesters
// must hold units (the demand is a holder right, not a public action);
// the seller is notified and the deadline starts now.
app.post('/co-own/assets/:assetId/verification-demand', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const { assetId } = z.object({ assetId: z.string().min(2).max(128) }).parse(request.params);
  const body = z
    .object({
      demandType: z.enum(['authenticity', 'possession', 'condition', 'inspection']),
      deadlineDays: z.number().int().min(1).max(60).default(14),
      notes: z.string().max(4000).optional(),
    })
    .parse(request.body);

  const assetResult = await db.query<{ issuer_id: string; title: string }>(
    `SELECT issuer_id, title FROM coOwn_assets WHERE id = $1 LIMIT 1`,
    [assetId]
  );
  const asset = assetResult.rows[0];
  if (!asset) {
    reply.code(404);
    return { ok: false, error: 'Asset not found' };
  }

  const requesterId = request.authUser.userId;
  if (requesterId === asset.issuer_id) {
    reply.code(400);
    return { ok: false, error: 'The issuer cannot demand verification of their own asset' };
  }
  const holding = await db.query<{ units_owned: number }>(
    `SELECT units_owned FROM coOwn_holdings WHERE asset_id = $1 AND user_id = $2`,
    [assetId, requesterId]
  );
  if (Number(holding.rows[0]?.units_owned ?? 0) <= 0 && request.authUser.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'Only unit holders can demand verification', code: 'HOLDER_ONLY' };
  }

  const client = await db.connect();
  let demand: CoOwnVerificationDemandRow;
  try {
    await client.query('BEGIN');

    // One pending demand per (holder, asset, type): a double-tap retry must
    // not create two pending demands — each one bumps the asset counter,
    // opens a recourse event and notifies the issuer. The advisory xact lock
    // serializes concurrent creations for this exact triple (a read-then-
    // insert check alone races under READ COMMITTED); the pending check then
    // answers a retry with an honest 409 instead of a second demand.
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
      [`coown-verification-demand:${assetId}:${requesterId}:${body.demandType}`]
    );
    const existingPending = await client.query<{ id: string }>(
      `
        SELECT id
        FROM coown_verification_demands
        WHERE asset_id = $1
          AND requested_by = $2
          AND demand_type = $3
          AND status = 'pending'
        LIMIT 1
      `,
      [assetId, requesterId, body.demandType]
    );
    if (existingPending.rowCount) {
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: 'A pending verification demand of this type already exists for this asset',
        code: 'VERIFICATION_DEMAND_ALREADY_PENDING',
        demandId: Number(existingPending.rows[0]!.id),
      };
    }

    const inserted = await client.query<CoOwnVerificationDemandRow>(
      `
        INSERT INTO coown_verification_demands (
          asset_id, requested_by, demand_type, deadline
        ) VALUES ($1, $2, $3, NOW() + ($4 || ' days')::interval)
        RETURNING
          id, requested_by, demand_type, deadline, status,
          responded_at, evidence_url, evidence_urls, evidence_notes,
          inspector_verdict, created_at
      `,
      [assetId, requesterId, body.demandType, body.deadlineDays]
    );
    demand = inserted.rows[0]!;

    await client.query(
      `
        UPDATE coOwn_assets
        SET active_verification_demands = active_verification_demands + 1,
            updated_at = NOW()
        WHERE id = $1
      `,
      [assetId]
    );

    await client.query(
      `
        INSERT INTO coown_recourse_events (
          asset_id, agreement_id, event_type, event_payload, triggered_by, visibility
        ) VALUES (
          $1,
          (SELECT id FROM coown_recourse_agreements WHERE asset_id = $1 LIMIT 1),
          'verification_demand_sent',
          $2::jsonb,
          $3,
          'issuer'
        )
      `,
      [
        assetId,
        toJsonString({
          demandId: demand.id,
          demandType: body.demandType,
          deadlineDays: body.deadlineDays,
          notes: body.notes ?? null,
        }),
        requesterId,
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    app.log.error({ err, assetId }, 'POST /co-own verification-demand failed');
    reply.code(500);
    return { ok: false, error: 'Failed to create verification demand' };
  } finally {
    client.release();
  }

  // Notify the liable seller — a demand without delivery is silent failure.
  try {
    await queueUserNotification({
      userId: asset.issuer_id,
      title: 'Verification demanded',
      body: `A unit holder requested ${body.demandType} verification for ${asset.title}. Respond by the deadline to avoid recourse.`,
      eventType: 'coown_verification_demanded',
      payload: { assetId, demandId: demand.id, demandType: body.demandType },
      // The seller's response form — the action surface for the demand, not
      // the asset shell. demand.id is int8 (node-pg surfaces it as a string);
      // the client route contract requires a numeric demandId.
      route: { screen: 'VerificationResponse', params: { assetId, demandId: Number(demand.id) } },
      metadata: { source: 'verification_demand_create_route' },
    });
  } catch (error) {
    request.log.error({ err: error, assetId }, 'Failed to queue verification demand notification');
  }

  return { ok: true, demand: serializeVerificationDemand(demand) };
});

// GET /co-own/seller/:userId/liability — the seller's aggregated active
// recourse exposure. Buyer-facing (due-diligence surfaces render the
// custodian's risk posture), so any authenticated user may read it; a
// seller with no agreements returns liability: null, not a synthetic zero.
app.get('/co-own/seller/:userId/liability', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const { userId } = z.object({ userId: z.string().min(1).max(128) }).parse(request.params);

  const result = await db.query<{
    total_active_liability_gbp: number | string;
    active_agreement_count: number;
    total_agreements_signed: number;
    total_recourse_triggered: number;
    total_debt_recovered_gbp: number | string;
    risk_tier: string;
    background_check_status: string;
  }>(
    `
      SELECT
        total_active_liability_gbp, active_agreement_count,
        total_agreements_signed, total_recourse_triggered,
        total_debt_recovered_gbp, risk_tier, background_check_status
      FROM coown_seller_liability_profile
      WHERE user_id = $1
      LIMIT 1
    `,
    [userId]
  );
  const row = result.rows[0];
  if (!row) {
    return { ok: true, liability: null };
  }
  return {
    ok: true,
    liability: {
      totalActiveLiabilityGbp: Number(row.total_active_liability_gbp),
      activeAgreementCount: row.active_agreement_count,
      totalAgreementsSigned: row.total_agreements_signed,
      totalRecourseTriggered: row.total_recourse_triggered,
      totalDebtRecoveredGbp: Number(row.total_debt_recovered_gbp),
      riskTier: row.risk_tier,
      backgroundCheckStatus: row.background_check_status,
    },
  };
});

// POST /co-own/assets/:assetId/verification-demand/:demandId/respond —
// the liable custodian submits evidence against a pending demand. Silence
// past the deadline is what triggers recourse, so only a status='pending'
// row may transition (optimistically guarded in the UPDATE itself).
app.post('/co-own/assets/:assetId/verification-demand/:demandId/respond', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const paramsSchema = z.object({
    assetId: z.string().min(2),
    demandId: z.coerce.number().int().positive(),
  });
  // A verification answer is the set of photographs the custodian attached to the
  // demand. `evidenceUrl` is still accepted as the one-item form it always was,
  // so a client written against the old shape keeps working; what gets stored is
  // always the set. The cap is the app's own picker limit
  // (VerificationResponseScreen MAX_EVIDENCE_PHOTOS) — a demand answered with
  // more evidence than the app can attach is a shape neither side has.
  const MAX_VERIFICATION_EVIDENCE = 6;
  const bodySchema = z.object({
    evidenceUrls: z.array(z.string().min(1).max(2048)).max(MAX_VERIFICATION_EVIDENCE).optional(),
    evidenceUrl: z.string().min(1).max(2048).optional(),
    evidenceNotes: z.string().max(4000).optional(),
  }).refine(
    (value) => (value.evidenceUrls?.length ?? 0) > 0 || Boolean(value.evidenceUrl),
    { message: 'At least one evidence URL is required to respond to a verification demand' },
  );
  const { assetId, demandId } = paramsSchema.parse(request.params);
  const body = bodySchema.parse(request.body);
  const evidenceUrls = body.evidenceUrls?.length
    ? body.evidenceUrls
    : [body.evidenceUrl as string];

  const demandResult = await db.query<{
    id: number | string;
    status: string;
    requested_by: string;
    seller_id: string | null;
  }>(
    `
      SELECT d.id, d.status, d.requested_by, ra.seller_id
      FROM coown_verification_demands d
      LEFT JOIN coown_recourse_agreements ra ON ra.asset_id = d.asset_id
      WHERE d.id = $1 AND d.asset_id = $2
      LIMIT 1
    `,
    [demandId, assetId]
  );
  const demand = demandResult.rows[0];
  if (!demand) {
    reply.code(404);
    return { ok: false, error: 'Verification demand not found' };
  }
  if (demand.seller_id !== request.authUser.userId && request.authUser.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'Only the liable seller can respond to this demand' };
  }
  if (demand.status !== 'pending') {
    reply.code(409);
    return { ok: false, error: 'Verification demand is no longer pending' };
  }

  const client = await db.connect();
  let updatedRow: CoOwnVerificationDemandRow;
  try {
    await client.query('BEGIN');
    const updated = await client.query<CoOwnVerificationDemandRow>(
      `
        UPDATE coown_verification_demands
        SET status = 'responded',
            responded_at = NOW(),
            evidence_urls = $3,
            evidence_url = $4,
            evidence_notes = $5,
            updated_at = NOW()
        WHERE id = $1 AND asset_id = $2 AND status = 'pending'
        RETURNING
          id, requested_by, demand_type, deadline, status,
          responded_at, evidence_url, evidence_urls, evidence_notes,
          inspector_verdict, created_at
      `,
      // The set is stored, and `evidence_url` is its first entry — the same
      // value it held when one URL was all the contract could carry.
      [demandId, assetId, evidenceUrls, evidenceUrls[0], body.evidenceNotes ?? null]
    );
    const row = updated.rows[0];
    if (!row) {
      // Lost the race with an expiry/verdict transition.
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, error: 'Verification demand is no longer pending' };
    }
    updatedRow = row;

    // Append-only audit trail (SEC 17Ad-7 pattern — migration 101).
    await client.query(
      `
        INSERT INTO coown_recourse_events (
          asset_id, agreement_id, event_type, event_payload, triggered_by, visibility
        )
        VALUES (
          $1,
          (SELECT id FROM coown_recourse_agreements WHERE asset_id = $1 LIMIT 1),
          'verification_demand_responded',
          $2::jsonb,
          $3,
          'issuer'
        )
      `,
      [
        assetId,
        toJsonString({ demandId, demandType: row.demand_type, evidenceUrls, evidenceUrl: evidenceUrls[0] }),
        request.authUser.userId,
      ]
    );

    // Keep the denormalised counter on coOwn_assets consistent.
    await client.query(
      `
        UPDATE coOwn_assets
        SET active_verification_demands = GREATEST(0, active_verification_demands - 1),
            updated_at = NOW()
        WHERE id = $1
      `,
      [assetId]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    app.log.error({ err, assetId, demandId }, 'POST /co-own verification-demand respond failed');
    reply.code(500);
    return { ok: false, error: 'Failed to submit verification response' };
  } finally {
    client.release();
  }

  // Notify the requester — the response screen tells the seller "the buyer
  // has been notified", so the notification is part of the contract.
  if (demand.requested_by !== 'platform') {
    try {
      await queueUserNotification({
        userId: demand.requested_by,
        title: 'Verification evidence submitted',
        body: 'The seller has responded to your verification request.',
        eventType: 'coown_verification_responded',
        payload: { assetId, demandId },
        route: { screen: 'AssetDetail', params: { assetId } },
        metadata: { source: 'verification_demand_respond_route' },
      });
    } catch (error) {
      request.log.error({ err: error, demandId }, 'Failed to queue verification response notification');
    }
  }

  return { ok: true, demand: serializeVerificationDemand(updatedRow) };
});

// GET /co-own/seller/:userId/verification-demands — every demand against the
// assets a seller custodies, pending first by nearest deadline, then history
// newest-first. The screen splits sections itself; ordering only needs to be
// stable and urgency-correct.
app.get('/co-own/seller/:userId/verification-demands', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Authentication required' };
  }
  const paramsSchema = z.object({ userId: z.string().min(1).max(128) });
  const { userId } = paramsSchema.parse(request.params);

  // A seller reads only their own demands; admins may inspect any seller.
  if (request.authUser.userId !== userId && request.authUser.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  const result = await db.query<CoOwnVerificationDemandRow & {
    asset_id: string;
    asset_title: string | null;
    asset_image_url: string | null;
  }>(
    `
      SELECT
        d.id, d.asset_id, d.requested_by, d.demand_type, d.deadline,
        d.status, d.responded_at, d.evidence_url, d.evidence_urls, d.evidence_notes,
        d.inspector_verdict, d.created_at,
        a.title AS asset_title,
        a.image_url AS asset_image_url
      FROM coown_verification_demands d
      JOIN coown_recourse_agreements ra ON ra.asset_id = d.asset_id
      LEFT JOIN coOwn_assets a ON a.id = d.asset_id
      WHERE ra.seller_id = $1
      ORDER BY
        CASE WHEN d.status = 'pending' THEN 0 ELSE 1 END,
        CASE WHEN d.status = 'pending' THEN d.deadline END ASC,
        d.created_at DESC,
        d.id DESC
    `,
    [userId]
  );

  return {
    ok: true,
    demands: result.rows.map((row) => ({
      ...serializeVerificationDemand(row),
      assetId: row.asset_id,
      assetTitle: row.asset_title ?? 'Co-Own asset',
      assetImageUrl: row.asset_image_url,
    })),
  };
});

// ── C6: buyout-offer expiry sweep ──────────────────────────────────────
// expires_at was stored but nothing transitioned offers to 'expired' —
// the only enforcement was the (previously rolled-back) accept-path
// check. This sweep flips lapsed 'open' offers and emits the durable
// event the outbox drain turns into the bidder notification. The
// status='open' predicate makes concurrent sweeps idempotent: a second
// updater re-evaluates the predicate after the row lock and matches 0
// rows.
async function sweepExpiredCoOwnBuyoutOffers(): Promise<number> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const expired = await client.query<{
      id: string;
      asset_id: string;
      bidder_user_id: string;
      accepted_units: number;
      target_units: number;
      offer_price_gbp: string;
    }>(
      `
        UPDATE coOwn_buyout_offers
        SET status = 'expired', updated_at = NOW()
        WHERE status = 'open' AND expires_at <= NOW()
        RETURNING id, asset_id, bidder_user_id, accepted_units, target_units, offer_price_gbp::text
      `
    );

    const expiredAtIso = new Date().toISOString();
    for (const offer of expired.rows) {
      await appendDomainEvent(client, {
        aggregateType: 'coown_buyout_offer',
        aggregateId: `coown_buyout_offer:${offer.id}`,
        eventType: 'coown.buyout.expired',
        payload: {
          offerId: offer.id,
          assetId: offer.asset_id,
          bidderUserId: offer.bidder_user_id,
          acceptedUnits: offer.accepted_units,
          targetUnits: offer.target_units,
          offerPriceGbp: Number(offer.offer_price_gbp),
          timestamp: expiredAtIso,
        },
        actorId: offer.bidder_user_id,
        idempotencyKey: `coown_buyout_expired_${offer.id}`,
        deduplicationKey: `coown_buyout_expired_${offer.id}`,
      });
    }

    await client.query('COMMIT');
    return expired.rows.length;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// Same in-process scheduler posture as the recurring-order sweep above:
// 60s interval + one startup tick, unref'd.
function startCoOwnBuyoutExpiryScheduler(): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const expired = await sweepExpiredCoOwnBuyoutOffers();
      if (expired > 0) {
        app.log.info({ expired }, 'Co-Own buyout offers expired by sweep');
      }
    } catch (error) {
      app.log.error({ err: error }, 'Co-Own buyout expiry sweep failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 60_000);
  timer.unref?.();
  const startup = setTimeout(() => void tick(), 20_000);
  startup.unref?.();
  return () => {
    clearInterval(timer);
    clearTimeout(startup);
  };
}

startCoOwnRecurringOrderScheduler(app, db as import('pg').Pool);
startCoOwnBuyoutExpiryScheduler();
};
