/**
 * Persisted-intent lifecycle for syndicate pool contributions (P1).
 *
 * WHY THIS EXISTS (2026-12-14 audit): the pools panel minted
 * `createStableId('syn_contrib')` at call time and fired the POST. If the
 * request committed but its response was lost, the key died with the
 * attempt — the next tap minted a NEW key, the server's replay check
 * (backend coOwnSyndicates.ts — it replays only the SAME
 * (syndicate, user, key), before any validation) found no row, and the
 * escrow was debited twice. The withdraw path in the same panel already
 * had the rule right — "The key belongs to the intent, not to the
 * attempt" — it just never survived the attempt.
 *
 * The lifecycle here makes that literal (the shape is
 * services/listingOfferAttempt.ts, the repo's money-attempt precedent):
 *
 *  1. The intent { syndicateId, amountGbp, idempotencyKey, createdAt }
 *     is persisted BEFORE the POST (the publish-pipeline recovery
 *     durability rule, commit 47426b49 — a kill between the persist and
 *     the response leaves a resolvable intent, not a lost key).
 *  2. A confirmed commit clears the intent; the typed amount is cleared
 *     by the caller only on a confirmed commit.
 *  3. An ambiguous outcome — response lost, 5xx, offline, timeout —
 *     keeps the SAME key. Retry and cold-start resolve replay it. The
 *     server's replay check runs before validation, so a replay is a
 *     lookup: the stored response when the original committed, a fresh
 *     attempt when it did not. It can never double-debit.
 *  4. A definite rejection — a 4xx the server authored past its auth
 *     gate — proves no row exists for this key (the replay check would
 *     have answered first), so the dead intent is cleared and a
 *     corrected amount starts a fresh one. 401/403/408 are NOT definite:
 *     those gates run before the replay check and prove nothing about a
 *     stored row, so the intent must survive to be replayed.
 *  5. Cold start with a pending intent resolves by replaying the same
 *     key — never a fresh one.
 *
 * Reference grounding (rea 6.3.0 + shipped bundle, 2026-12-14):
 * Coinbase 14.42.24's Android class inventory (39,748 classes, complete
 * coverage) carries no ClientOrderId / PendingTransaction / OrderState /
 * lookup classes — the app is React Native and its money logic ships in
 * assets/index.android.bundle. The shipped Hermes bundle's string table
 * carries `client_order_id`, an `IDEMPOTENCY_KEY_CONFLICT` API code,
 * `pendingOrderId` tracking and order-state reads
 * (`getOrderState`), plus a dedicated unconfirmed-outcome surface
 * (prediction_buy_viewed_outcome_unconfirmed_tray with try-again /
 * cancel-from-outcome events, prediction_buy_submit_missing_order_id):
 * the order id belongs to the intent, and an ambiguous submission is a
 * first-class state resolved by reading order state — never by minting
 * a fresh id, never by showing success. Robinhood 2026.45.1 could not be
 * class-searched (JADX class-inventory integrity failure on that APK);
 * Coinbase's public client-order-id docs describe the same contract: a
 * client-generated id attached at placement and reused on retry so the
 * server deduplicates instead of double-filling.
 */
import { ApiRequestError, isMutationOutcomeUnknown, isRecord, parseApiError } from '../lib/apiClient';
import { isAccountScopeCurrent, type AccountScope } from '../lib/accountScope';
import { appStorage } from '../storage/mmkv';
import { createStableId } from '../utils/createStableId';
import { contributeToSyndicate, SyndicatesUnavailableError, type Syndicate } from './marketApi';

export interface SyndicateContributionIntent {
  version: 1;
  ownerId: string;
  syndicateId: string;
  amountGbp: number;
  idempotencyKey: string;
  /** When the intent was persisted — before the POST, so a kill mid-flight
   *  leaves a timestamped, resolvable commitment rather than a lost key. */
  createdAt: string;
}

export type SyndicateContributionAction =
  | { kind: 'submit'; amountGbp: number }
  | { kind: 'resolve' };

export type SyndicateContributionOutcome =
  /** The commitment committed (fresh or replayed) — the only outcome that
   *  clears the intent and the typed amount. */
  | { status: 'confirmed'; syndicate: Syndicate; funded: boolean; intent: SyndicateContributionIntent }
  /** The server definitively rejected it (past its replay check — no row
   *  exists for this key). The dead intent is cleared. `intent` is null
   *  only for the defensive invalid-amount guard, where no intent exists. */
  | { status: 'rejected'; error: unknown; intent: SyndicateContributionIntent | null }
  /** §37.7 unknown outcome: the request may have committed. The intent and
   *  its key persist for a same-key retry — never a success, never a plain
   *  failure. */
  | { status: 'unconfirmed'; intent: SyndicateContributionIntent }
  /** A different-amount intent for this pool is unresolved. Stacking a
   *  second commitment on an unknown outcome could double-debit — the
   *  caller must resolve the pending one first. */
  | { status: 'pending'; intent: SyndicateContributionIntent }
  /** Nothing persisted to resolve. */
  | { status: 'none' }
  /** The account scope moved, or an attempt is already in flight — the
   *  result must not be presented to a different session. */
  | { status: 'ignored' }
  /** Local data exists but cannot be decoded — it cannot tell us whether
   *  an earlier write was sent, so no new commitment may be fired. */
  | { status: 'store_unavailable' };

/** One intent per (owner, pool): a person cannot hold two ambiguous
 *  contributions to the same pool at once. Account-scoped so a session
 *  switch can never read another user's pending money intent. */
export function contributionAttemptKey(ownerId: string, syndicateId: string): string {
  return `syndicate-contribution-attempt:v1:${encodeURIComponent(ownerId)}:${encodeURIComponent(syndicateId)}`;
}

function validIntent(record: Record<string, unknown>): boolean {
  // The key bounds mirror the backend's body schema (min 8, max 140) so a
  // locally-stored intent can never be rejected by the wire for shape.
  return record.version === 1
    && typeof record.ownerId === 'string' && record.ownerId.length > 0
    && typeof record.syndicateId === 'string' && record.syndicateId.length >= 2
    && typeof record.amountGbp === 'number' && Number.isFinite(record.amountGbp) && record.amountGbp > 0
    && typeof record.idempotencyKey === 'string'
    && record.idempotencyKey.length >= 8 && record.idempotencyKey.length <= 140
    && typeof record.createdAt === 'string';
}

export function decodeContributionAttempt(
  raw: string | undefined,
  ownerId: string,
  syndicateId: string,
): SyndicateContributionIntent | null {
  if (!raw) return null;
  try {
    const record: unknown = JSON.parse(raw);
    if (!isRecord(record) || !validIntent(record)
      || record.ownerId !== ownerId || record.syndicateId !== syndicateId) {
      return null;
    }
    return record as unknown as SyndicateContributionIntent;
  } catch {
    return null;
  }
}

/** Read-only peek for the cold-start path: the persisted intent for this
 *  (owner, pool), or null when there is none (or one that cannot be
 *  decoded — the submit/resolve path fails closed on corrupt data). */
export function peekContributionIntent(
  scope: AccountScope,
  syndicateId: string,
): SyndicateContributionIntent | null {
  if (!scope.ownerId || !isAccountScopeCurrent(scope)) return null;
  try {
    return decodeContributionAttempt(
      appStorage.getString(contributionAttemptKey(scope.ownerId, syndicateId)),
      scope.ownerId,
      syndicateId,
    );
  } catch {
    return null;
  }
}

/** Clear the intent — but only when the stored key still matches the one
 *  being confirmed, so a newer intent written meanwhile is never clobbered. */
export function clearContributionIntent(
  scope: AccountScope,
  syndicateId: string,
  idempotencyKey: string,
): void {
  if (!scope.ownerId || !isAccountScopeCurrent(scope)) return;
  const key = contributionAttemptKey(scope.ownerId, syndicateId);
  try {
    const stored = decodeContributionAttempt(appStorage.getString(key), scope.ownerId, syndicateId);
    if (stored?.idempotencyKey === idempotencyKey) appStorage.remove(key);
  } catch {
    // The original key remains recoverable if storage cleanup fails.
  }
}

/**
 * The 403 codes that PROVE a post-replay non-commitment: the co-own
 * trading-policy denial vocabulary. Backend source of truth —
 * lib/compliance.ts evaluateMarketEligibility's deny() codes plus the
 * WALLET_CAPABILITY_* family (evaluateWalletCapability owns the whole
 * prefix), and lib/coOwnEligibility.ts's halt/exit codes (those answer
 * 423 and never reach this rule). The contribution route evaluates that
 * policy AFTER its idempotency replay check, so a denial carrying one of
 * these codes means the server looked for this key's row, found none, and
 * refused — a proved non-commitment.
 *
 * Fail-safe direction: an UNLISTED 403 stays ambiguous. A backend that
 * later adds a denial code would degrade to the check-result loop (a UX
 * bug, flagged by the sync comment below) — never to a cleared intent that
 * could lose a committed commitment (a money bug).
 */
const TRADING_POLICY_DENIAL_CODES: ReadonlySet<string> = new Set([
  // evaluateMarketEligibility (compliance.ts) — jurisdiction / KYC /
  // sanctions / trading-enabled / notional-limit denials.
  'JURISDICTION_RULE_MISSING',
  'JURISDICTION_BLOCKED',
  'SANCTIONS_BLOCKED',
  'SANCTIONS_REVIEW_REQUIRED',
  'TRADING_DISABLED',
  'KYC_REQUIRED',
  'KYC_LEVEL_INSUFFICIENT',
  'RISK_DISCLOSURE_REQUIRED',
  'MAX_ORDER_NOTIONAL_EXCEEDED',
  'MAX_DAILY_NOTIONAL_EXCEEDED',
  'MAX_OPEN_ORDERS_EXCEEDED',
]);

function isTradingPolicyDenialCode(code: string): boolean {
  return TRADING_POLICY_DENIAL_CODES.has(code) || code.startsWith('WALLET_CAPABILITY_');
}

/**
 * Definite vs ambiguous — the double-debit decision.
 *
 * A SyndicatesUnavailableError is marketApi's conversion of a 404 on the
 * syndicate surface (route missing or pool not found): the server
 * authored a refusal, nothing committed — definite.
 *
 * Otherwise the app's own unknown-outcome boundary
 * (isMutationOutcomeUnknown) decides: network drops, offline, 5xx,
 * statusless and IDEMPOTENCY_IN_PROGRESS are ambiguous. A remaining 4xx
 * is definite — with two exceptions this money surface adds over the
 * generic rule: 401 is answered by the auth gate that runs BEFORE the
 * server's replay lookup (an earlier same-key commit cannot be ruled
 * out), and 408 is a timeout, not a refusal. Clearing the intent on
 * either could lose a commitment that did commit.
 *
 * 403 is the one refinement: it is definite ONLY when the code is a
 * trading-policy denial (see above) — the policy runs after the replay
 * check, so its denial proves the key has no row, and clearing the dead
 * intent is what lets the denial's recovery (verify identity) lead
 * somewhere instead of stranding the user in an unresolvable "check
 * result" loop. Every other 403 — the global actor-context gate, an
 * ownership gate, an unrecognised code — stays ambiguous. SYNC: when the
 * backend's policy vocabulary grows (coOwnEligibility.ts /
 * compliance.ts), add the new code to TRADING_POLICY_DENIAL_CODES.
 */
function isDefiniteRejection(error: unknown): boolean {
  if (error instanceof SyndicatesUnavailableError) return true;
  if (!(error instanceof ApiRequestError)) return false;
  const parsed = parseApiError(error);
  if (isMutationOutcomeUnknown(parsed)) return false;
  const status = parsed.status;
  if (status === undefined || status < 400 || status >= 500) return false;
  if (status === 401 || status === 408) return false;
  if (status === 403) {
    return Boolean(parsed.code && isTradingPolicyDenialCode(parsed.code));
  }
  return true;
}

/** In-flight guard: a double-tap must not fire two POSTs for one intent
 *  even if the UI's busy state lags a frame. */
const active = new Set<string>();

export async function runSyndicateContribution(
  scope: AccountScope,
  target: { syndicateId: string },
  action: SyndicateContributionAction,
): Promise<SyndicateContributionOutcome> {
  const ownerId = scope.ownerId;
  if (!ownerId || !target.syndicateId || !isAccountScopeCurrent(scope)) {
    return { status: 'ignored' };
  }
  const key = contributionAttemptKey(ownerId, target.syndicateId);
  if (active.has(key)) return { status: 'ignored' };
  active.add(key);
  try {
    const raw = appStorage.getString(key);
    let intent = decodeContributionAttempt(raw, ownerId, target.syndicateId);
    // Corrupt local data cannot tell us whether an earlier write was sent.
    if (raw && !intent) return { status: 'store_unavailable' };

    if (action.kind === 'submit') {
      if (intent) {
        // Same amount → resume: the persisted key IS the retry, never a
        // fresh one. Different amount → the old intent's outcome is
        // unknown; resolve it before committing anything else.
        if (Math.abs(intent.amountGbp - action.amountGbp) > 0.005) {
          return { status: 'pending', intent };
        }
      } else {
        const amountGbp = Math.round(action.amountGbp * 100) / 100;
        if (!Number.isFinite(amountGbp) || amountGbp <= 0) {
          // Defensive: the caller validates before submitting. Nothing was
          // persisted, so there is no intent to clear or resume.
          return { status: 'rejected', error: null, intent: null };
        }
        intent = {
          version: 1,
          ownerId,
          syndicateId: target.syndicateId,
          amountGbp,
          idempotencyKey: createStableId('syn_contrib'),
          createdAt: new Date().toISOString(),
        };
        // Persisted BEFORE the POST — the whole point of the lifecycle.
        appStorage.set(key, JSON.stringify(intent));
      }
    } else if (!intent) {
      return { status: 'none' };
    }

    if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
    const { idempotencyKey, amountGbp, syndicateId } = intent;
    try {
      const result = await contributeToSyndicate(syndicateId, amountGbp, idempotencyKey);
      if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
      clearContributionIntent(scope, syndicateId, idempotencyKey);
      return { status: 'confirmed', syndicate: result.syndicate, funded: result.funded, intent };
    } catch (error) {
      if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
      if (isDefiniteRejection(error)) {
        // The server answered past its replay check and found no row for
        // this key — the commitment definitively did not commit. Clear
        // the dead intent so a corrected amount starts a fresh one.
        clearContributionIntent(scope, syndicateId, idempotencyKey);
        return { status: 'rejected', error, intent };
      }
      // Ambiguous — the SAME key stays persisted for retry/resolve.
      return { status: 'unconfirmed', intent };
    }
  } catch {
    return { status: 'store_unavailable' };
  } finally {
    active.delete(key);
  }
}
