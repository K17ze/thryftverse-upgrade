/**
 * Smart Sell — auto-negotiation policy service
 * ----------------------------------------------------------------------------
 * Smart Sell is a deterministic, money-impacting automation policy applied
 * to authoritative offers. It must be transactional, versioned, auditable,
 * instantly pausable and never probabilistic at decision time.
 *
 * TRUTH PRINCIPLES (AGENTS.md):
 *   - Capability is server-driven, never derived from `__DEV__`. The
 *     `SMART_SELL_DEMO_MODE = __DEV__` pattern was a release fail-open: in
 *     release `isDemo` became false while the implementation was still
 *     in-memory Maps. This is removed. Capability is explicitly checked.
 *   - No fabricated metrics. The hardcoded `conversionUplift: 0.6` is
 *     removed. Never fabricate performance metrics, sale probability,
 *     conversion uplift, or "optimal" price.
 *   - No fabricated buyers or offers. `simulateOfferReceived` is removed.
 *   - The primary mental model is minimum expected net payout, not gross
 *     thresholds. Sellers care about what they receive after fees.
 *   - Money is represented clearly: gross, fee, net. The fee policy version
 *     is tracked so stale quotes can be detected.
 *
 * BACKEND INTEGRATION:
 *   The backend owns this contract end to end:
 *     POST   /smart-sell/policies              — create a policy
 *     GET    /smart-sell/policies/:policyId     — get a policy
 *     GET    /smart-sell/policies               — list seller's policies
 *     PATCH  /smart-sell/policies/:policyId     — update/pause/resume/cancel
 *     GET    /smart-sell/policies/:policyId/decisions — decision history
 *     POST   /smart-sell/evaluate               — internal worker endpoint
 *
 *   One module, one contract: this file is the server-contract half only.
 *   The former synchronous in-memory policy store (fetchSmartSellPolicy /
 *   enableSmartSell / disableSmartSell / pauseSmartSell and the preview-mode
 *   types built on it) was deleted — it had zero production callers, and a
 *   second local source of truth for a money-impacting policy is exactly the
 *   kind of split this module must not carry. Policy state, decisions and
 *   audit history live on the server; the async functions below are the only
 *   way in. The pure price-math helpers (computeNetQuote / computeGrossForNet)
 *   remain: they mirror the fee policy the server quotes against and are
 *   stateless by construction.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_FEE_RATE = 0.1; // 10% platform fee
const FEE_POLICY_VERSION = 'commerce-gbp-2026-08-26.1';

// ---------------------------------------------------------------------------
// Net proceeds calculation
// ---------------------------------------------------------------------------

/**
 * Net proceeds quote for a given gross offer amount.
 */
export interface NetQuote {
  gross: number;
  fee: number;
  net: number;
  currency: 'GBP';
  feePolicyVersion: string;
}

/**
 * Compute the net proceeds for a given gross offer amount.
 * net = gross - (gross * feeRate)
 */
export function computeNetQuote(
  gross: number,
  feeRate: number = DEFAULT_FEE_RATE,
): NetQuote {
  const fee = Math.round(gross * feeRate * 100) / 100;
  const net = Math.round((gross - fee) * 100) / 100;
  return {
    gross,
    fee,
    net,
    currency: 'GBP',
    feePolicyVersion: FEE_POLICY_VERSION,
  };
}

/**
 * Compute the gross threshold needed to achieve a target net payout.
 * gross = net / (1 - feeRate)
 */
export function computeGrossForNet(
  targetNet: number,
  feeRate: number = DEFAULT_FEE_RATE,
): number {
  if (feeRate >= 1) return 0;
  return Math.round((targetNet / (1 - feeRate)) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Backend API types — mirror the backend route responses
// ---------------------------------------------------------------------------

import { fetchJson } from '../lib/apiClient';

/**
 * Server-authoritative Smart Sell policy as returned by the backend.
 */
export interface ServerSmartSellPolicy {
  id: string;
  listingId: string;
  sellerId: string;
  floorPriceGbp: number;
  listingPriceGbp: number;
  status: 'active' | 'paused' | 'cancelled';
  policyVersion: number;
  version: number;
  maxCounterRounds: number;
  counterStrategy: 'firm' | 'gradual';
  createdAt: string;
  updatedAt: string;
  pausedAt: string | null;
  cancelledAt: string | null;
}

/**
 * A single auto-negotiation decision recorded by the server.
 */
export interface SmartSellDecisionRecord {
  id: string;
  policyId: string;
  listingId: string;
  offerId: string;
  sellerId: string;
  buyerId: string;
  decision: 'accept' | 'counter' | 'decline' | 'escalate';
  reason: string;
  offerPriceGbp: number;
  counterPriceGbp: number | null;
  netProceedsGbp: number;
  platformFeeGbp: number;
  grossSaleGbp: number;
  policyVersion: number;
  counterRound: number;
  createdAt: string;
}

/**
 * Net proceeds breakdown returned by the backend on policy creation.
 */
export interface ServerNetProceeds {
  grossSaleGbp: number;
  platformFeeGbp: number;
  netProceedsGbp: number;
}

// ---------------------------------------------------------------------------
// Async backend API functions
// ---------------------------------------------------------------------------

/**
 * Create a Smart Sell policy on the backend.
 * The seller sets a floor price — the irrevocable minimum they will accept.
 * Smart Sell will never accept or counter below this amount.
 */
export async function createSmartSellPolicy(params: {
  listingId: string;
  floorPriceGbp: number;
  maxCounterRounds?: number;
  counterStrategy?: 'firm' | 'gradual';
  idempotencyKey?: string;
}): Promise<{ policy: ServerSmartSellPolicy; floorNetProceeds: ServerNetProceeds }> {
  const body = await fetchJson<{
    ok: boolean;
    policy: ServerSmartSellPolicy;
    floorNetProceeds: ServerNetProceeds;
    error?: string;
    code?: string;
  }>('/smart-sell/policies', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      listingId: params.listingId,
      floorPriceGbp: params.floorPriceGbp,
      maxCounterRounds: params.maxCounterRounds ?? 3,
      counterStrategy: params.counterStrategy ?? 'gradual',
      idempotencyKey: params.idempotencyKey,
    }),
  });
  if (!body.ok) throw new Error(body.error ?? 'Failed to create Smart Sell policy');
  return { policy: body.policy, floorNetProceeds: body.floorNetProceeds };
}

/**
 * Fetch a single Smart Sell policy by ID.
 */
export async function fetchSmartSellPolicyById(
  policyId: string,
): Promise<ServerSmartSellPolicy> {
  const body = await fetchJson<{ ok: boolean; policy: ServerSmartSellPolicy; error?: string }>(
    `/smart-sell/policies/${encodeURIComponent(policyId)}`,
  );
  if (!body.ok) throw new Error(body.error ?? 'Failed to fetch Smart Sell policy');
  return body.policy;
}

/**
 * List the seller's Smart Sell policies, optionally filtered by status.
 */
export async function listSmartSellPolicies(
  status?: 'active' | 'paused' | 'cancelled',
): Promise<ServerSmartSellPolicy[]> {
  const query = status ? `?status=${status}` : '';
  const body = await fetchJson<{ ok: boolean; policies: ServerSmartSellPolicy[] }>(
    `/smart-sell/policies${query}`,
  );
  if (!body.ok) return [];
  return body.policies;
}

/**
 * Update a Smart Sell policy — change floor price, pause, resume, or cancel.
 */
export async function updateSmartSellPolicyById(
  policyId: string,
  patch: {
    floorPriceGbp?: number;
    maxCounterRounds?: number;
    counterStrategy?: 'firm' | 'gradual';
    status?: 'active' | 'paused' | 'cancelled';
    idempotencyKey?: string;
  },
): Promise<ServerSmartSellPolicy> {
  const body = await fetchJson<{ ok: boolean; policy: ServerSmartSellPolicy; error?: string }>(
    `/smart-sell/policies/${encodeURIComponent(policyId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  );
  if (!body.ok) throw new Error(body.error ?? 'Failed to update Smart Sell policy');
  return body.policy;
}

/**
 * Pause Smart Sell for a policy. The policy remains configured but stops
 * governing offers until resumed.
 */
export async function pauseSmartSellPolicy(policyId: string): Promise<ServerSmartSellPolicy> {
  return updateSmartSellPolicyById(policyId, { status: 'paused' });
}

/**
 * Resume a paused Smart Sell policy.
 */
export async function resumeSmartSellPolicy(policyId: string): Promise<ServerSmartSellPolicy> {
  return updateSmartSellPolicyById(policyId, { status: 'active' });
}

/**
 * Cancel a Smart Sell policy permanently.
 */
export async function cancelSmartSellPolicy(policyId: string): Promise<ServerSmartSellPolicy> {
  return updateSmartSellPolicyById(policyId, { status: 'cancelled' });
}

/**
 * Fetch the decision history for a Smart Sell policy — the audit trail of
 * every auto-negotiation decision the server has made on the seller's behalf.
 */
export async function fetchSmartSellDecisions(
  policyId: string,
  limit?: number,
): Promise<SmartSellDecisionRecord[]> {
  const query = limit ? `?limit=${limit}` : '';
  const body = await fetchJson<{ ok: boolean; decisions: SmartSellDecisionRecord[] }>(
    `/smart-sell/policies/${encodeURIComponent(policyId)}/decisions${query}`,
  );
  if (!body.ok) return [];
  return body.decisions;
}