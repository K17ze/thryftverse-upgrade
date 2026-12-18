'use client';

/**
 * Syndicate queries — fixture mode keeps the react-query cache as the
 * session pool store, mirroring useSupportTickets: seeds from
 * fixtures-syndicate on first mount; create/contribute mutate the cache
 * so pools survive in-app navigation for the whole client session. A
 * hard reload re-seeds — honest fixture-mode behaviour.
 * Live mode reads and writes the real /co-own/syndicates surface — the
 * wire carries members + executions inline, so the server response
 * replaces cache entries whole rather than being merged.
 */

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import type {
  ContributionIssue,
  Syndicate,
  SyndicateMember,
} from '@/lib/contracts/syndicate';
import {
  checkContribution,
  remainingGbp,
} from '@/lib/contracts/syndicate';
import { CO_OWN_ASSETS } from '@/lib/data/fixtures-coown';
import { SYNDICATES } from '@/lib/data/fixtures-syndicate';
import { DATA_MODE } from '@/lib/api/client';
import { ApiRequestError, parseApiError } from '@/lib/api/http';
import * as syndicatesService from '@/lib/api/services/syndicates';
import { sessionEpoch, sessionIdentityIsCurrent } from '@/lib/session/identityEpoch';
import { invalidateWalletSurfaces } from '@/lib/queryFamilies';
import {
  fetchWallet,
  type WalletData,
} from '@/components/wallet/useWalletData';
import type { WalletLedgerEntry } from '@/components/wallet/ledgerViewModel';
import { walletKeys } from '@/components/wallet/walletKeys';
import { GBP_PER_USD } from '@/components/wallet/convertViewModel';

const SYNDICATES_KEY = ['syndicates'] as const;
/** Per-pool detail key — live mode reads one pool straight off
 *  GET /co-own/syndicates/:id (a deep link must resolve a pool that
 *  isn't on the hub's first page); fixture mode keeps the shared list
 *  as the session store. */
const SYNDICATE_KEY = (id: string) => ['syndicate', id] as const;

const tick = (ms = 120) => new Promise((r) => setTimeout(r, ms));

/** Deep copy — session mutations must never write into the fixture. */
function seedSyndicates(): Syndicate[] {
  return SYNDICATES.map((s) => ({
    ...s,
    members: s.members?.map((m) => ({ ...m })),
    executions: s.executions.map((e) => ({ ...e })),
  }));
}

async function fetchSyndicates(): Promise<Syndicate[]> {
  if (DATA_MODE === 'live') {
    // Follow the opaque-offset cursor until the list is exhausted — the
    // hub splits "yours" from "discover" locally, so it needs the whole
    // surface. Detect broken cursors instead of truncating the inventory.
    const items: Syndicate[] = [];
    let cursor: string | null = null;
    const seen = new Set<string>();
    do {
      if(cursor){if(seen.has(cursor))throw new Error('Pool pagination did not advance');seen.add(cursor);}
      const next = await syndicatesService.fetchSyndicates({
        limit: 200,
        cursor: cursor ?? undefined,
      });
      items.push(...next.items);
      cursor = next.nextCursor;
      if (!cursor) break;
    } while(cursor);
    return items;
  }
  await tick();
  return seedSyndicates();
}

export function useSyndicates() {
  return useQuery({
    queryKey: SYNDICATES_KEY,
    queryFn: fetchSyndicates,
    staleTime: DATA_MODE === 'live' ? undefined : Infinity,
    gcTime: DATA_MODE === 'live' ? undefined : Infinity,
  });
}

export function useSyndicate(id: string) {
  return useQuery({
    queryKey: DATA_MODE === 'live' ? SYNDICATE_KEY(id) : SYNDICATES_KEY,
    queryFn: async (): Promise<Syndicate[] | Syndicate | null> =>
      DATA_MODE === 'live' ? syndicatesService.fetchSyndicate(id) : fetchSyndicates(),
    staleTime: DATA_MODE === 'live' ? undefined : Infinity,
    gcTime: DATA_MODE === 'live' ? undefined : Infinity,
    select: (data): Syndicate | null =>
      Array.isArray(data) ? data.find((s) => s.id === id) ?? null : data,
  });
}

// ── Session actions ───────────────────────────────────────────────────

/** Who the session writes as — the organizer on create, the member on join. */
export interface SyndicateActor {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
}

export interface NewSyndicateInput {
  name: string;
  assetId: string;
  memberCap: number;
  unitsTarget: number;
  minContributionGbp: number;
  maxContributionGbp: number;
  termsNote: string | null;
}

/**
 * Contribution outcomes beyond the pool rules: 'insufficient_funds'
 * when the funding pocket can't cover the commitment — the 1ZE position
 * in both fixture and live modes (the backend rejects a
 * short escrow debit with INSUFFICIENT_1ZE_BALANCE, which maps onto the
 * same verdict).
 */
export type ContributeIssue = ContributionIssue | 'insufficient_funds';

export type ContributeResult =
  | { ok: true; funded: boolean }
  | { ok: false; issue: ContributeIssue }
  /** §37.7 unknown outcome (P1): the POST may have committed while its
   *  response was lost. Never a success, never a plain failure — the
   *  persisted intent and its key survive for a same-key resolve. */
  | { ok: false; outcome: 'unconfirmed'; intent: SyndicateContributionIntent }
  /** A different-amount intent for this pool is unresolved — resolving it
   *  comes before committing anything else. */
  | { ok: false; outcome: 'pending'; intent: SyndicateContributionIntent }
  /** The session moved on mid-flight, or an identical attempt is already
   *  in flight — there is nothing honest to present. */
  | { ok: false; outcome: 'ignored' };

// ── Persisted contribution intent (P1 — 2026-12-14 audit) ──────────────
//
// The attempt key belongs to the intent, not to the attempt: the
// { syndicateId, amountGbp, idempotencyKey, createdAt } intent is
// persisted BEFORE the POST, a confirmed commit clears it, an ambiguous
// outcome keeps the SAME key, and a cold start (reload, reopened tab)
// resolves by replaying it. Before this, every attempt minted a fresh
// `newSyndicateAttemptKey()` — a contribution whose response was lost
// after commit retried under a NEW key, the backend's replay check
// (which answers only the SAME (syndicate, user, key), before any
// validation) found no row, and the escrow was debited twice. The
// native twin of this lifecycle is
// frontend/src/services/syndicateContributionAttempt.ts — same contract,
// same outcome union, so both stacks pin the same acceptance criteria.
// The web storage/session rules follow web/src/lib/api/orderWriteAttempt.ts
// (definite-vs-ambiguous classification, in-flight guard, identity epoch).

export interface SyndicateContributionIntent {
  version: 1;
  ownerId: string;
  syndicateId: string;
  amountGbp: number;
  idempotencyKey: string;
  createdAt: string;
}

export type SyndicateContributionAction =
  | { kind: 'submit'; amountGbp: number }
  | { kind: 'resolve' };

export type SyndicateContributionOutcome =
  | { status: 'confirmed'; syndicate: Syndicate; funded: boolean; intent: SyndicateContributionIntent }
  | { status: 'rejected'; error: unknown; intent: SyndicateContributionIntent | null }
  | { status: 'unconfirmed'; intent: SyndicateContributionIntent }
  | { status: 'pending'; intent: SyndicateContributionIntent }
  | { status: 'none' }
  | { status: 'ignored' }
  | { status: 'store_unavailable' };

/** One intent per (owner, pool) — the same cardinality as the native
 *  lifecycle. Account-scoped so another session never reads this one's
 *  pending money intent. */
export function syndicateContributionIntentKey(ownerId: string, syndicateId: string): string {
  return `thryft.web.syndicate-contribution-attempt.v1:${encodeURIComponent(ownerId)}:${encodeURIComponent(syndicateId)}`;
}

export type ContributionIntentRead =
  | { status: 'none' }
  | { status: 'intent'; intent: SyndicateContributionIntent }
  /** Local data exists but cannot be decoded — it cannot tell us whether
   *  an earlier write was sent, so no fresh key may be fired over it. */
  | { status: 'corrupt' };

function validIntent(record: unknown, ownerId: string, syndicateId: string): record is SyndicateContributionIntent {
  const value = record as Partial<SyndicateContributionIntent> | null;
  return !!value && typeof value === 'object'
    && value.version === 1
    && value.ownerId === ownerId
    && value.syndicateId === syndicateId
    && typeof value.amountGbp === 'number' && Number.isFinite(value.amountGbp) && value.amountGbp > 0
    && typeof value.idempotencyKey === 'string'
    && value.idempotencyKey.length >= 8 && value.idempotencyKey.length <= 140
    && typeof value.createdAt === 'string';
}

export function readContributionIntent(
  storage: Storage,
  ownerId: string,
  syndicateId: string,
): ContributionIntentRead {
  let raw: string | null;
  try {
    raw = storage.getItem(syndicateContributionIntentKey(ownerId, syndicateId));
  } catch {
    return { status: 'none' };
  }
  if (!raw) return { status: 'none' };
  try {
    const record: unknown = JSON.parse(raw);
    if (!validIntent(record, ownerId, syndicateId)) return { status: 'corrupt' };
    return { status: 'intent', intent: record };
  } catch {
    return { status: 'corrupt' };
  }
}

/** Clear the intent — but only when the stored key still matches the one
 *  being confirmed, so a newer intent written meanwhile survives. */
export function clearContributionIntent(
  storage: Storage,
  ownerId: string,
  syndicateId: string,
  idempotencyKey: string,
): void {
  try {
    const stored = readContributionIntent(storage, ownerId, syndicateId);
    if (stored.status === 'intent' && stored.intent.idempotencyKey === idempotencyKey) {
      storage.removeItem(syndicateContributionIntentKey(ownerId, syndicateId));
    }
  } catch {
    // The original key remains recoverable if storage cleanup fails.
  }
}

/** The persisted intent for the composer's cold start, or null. */
export function peekContributionIntent(
  ownerId: string,
  syndicateId: string,
  storage: Storage = defaultContributionStore(),
): SyndicateContributionIntent | null {
  if (!ownerId || !storage) return null;
  const read = readContributionIntent(storage, ownerId, syndicateId);
  return read.status === 'intent' ? read.intent : null;
}

/** localStorage when usable; a session-memory shim when it is not. The
 *  shim keeps the invariant that matters in-session (a retry replays the
 *  SAME key) and degrades only cross-reload recovery — never minting a
 *  fresh key over a possibly-committed write. */
const memoryStore = new Map<string, string>();
const memoryShim: Storage = {
  getItem: (key) => memoryStore.get(key) ?? null,
  setItem: (key, value) => void memoryStore.set(key, value),
  removeItem: (key) => void memoryStore.delete(key),
  key: (index) => [...memoryStore.keys()][index] ?? null,
  clear: () => memoryStore.clear(),
  get length() {
    return memoryStore.size;
  },
};

export function defaultContributionStore(): Storage {
  if (typeof window === 'undefined') return memoryShim;
  try {
    const probe = '__thryft_contribution_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return memoryShim;
  }
}

/**
 * The 403 codes that PROVE a post-replay non-commitment: the co-own
 * trading-policy denial vocabulary (web port of the native fix in
 * commit eec2ad7df). Backend source of truth —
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
 * bug) — never to a cleared intent that could lose a committed
 * commitment (a money bug). SYNC: when the backend's policy vocabulary
 * grows (coOwnEligibility.ts / compliance.ts), add the new code here.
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
 * Definite vs ambiguous — the double-debit decision, shared with
 * orderWriteAttempt's rule and extended for this money surface: 401 is
 * answered by the auth gate that runs BEFORE the server's replay lookup
 * (an earlier same-key commit cannot be ruled out), 408 is a timeout,
 * 429 a rate limit — none proves anything about a committed
 * contribution, and clearing the intent on any of them could lose a
 * commitment that did commit.
 *
 * 403 is the one refinement: it is definite ONLY when the code is a
 * trading-policy denial (see above) — the policy runs after the replay
 * check, so its denial proves the key has no row, and clearing the dead
 * intent is what lets the denial's recovery (verify identity, accept the
 * disclosure) lead somewhere instead of stranding the user in an
 * unresolvable "check result" loop. Every other 403 — the global
 * actor-context gate, an ownership gate, an unrecognised code — stays
 * ambiguous.
 */
function isDefiniteContributionRejection(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return false;
  const { status, code } = parseApiError(error);
  if (status === undefined || status >= 500) return false;
  if (status === 401 || status === 408 || status === 429) return false;
  if (status === 403) {
    return Boolean(code && isTradingPolicyDenialCode(code));
  }
  return status >= 400;
}

/** In-flight guard: a double click must not fire two POSTs for one intent. */
const inFlightContributions = new Set<string>();

export interface LiveContributionDeps {
  submit: (
    syndicateId: string,
    amountGbp: number,
    idempotencyKey: string,
  ) => Promise<{ syndicate: Syndicate; funded: boolean }>;
  /** The identity guard — false when the session moved on mid-flight. */
  isCurrent?: () => boolean;
}

/**
 * The persisted-intent lifecycle for one live contribution attempt.
 * Storage and the wire are injected so the parity suite can pin the
 * contract without a browser or a backend.
 */
export async function runLiveSyndicateContribution(
  storage: Storage,
  actor: { id: string },
  target: { syndicateId: string },
  action: SyndicateContributionAction,
  deps: LiveContributionDeps,
): Promise<SyndicateContributionOutcome> {
  const ownerId = actor.id;
  if (!ownerId || !target.syndicateId) return { status: 'ignored' };
  const isCurrent = deps.isCurrent ?? (() => true);
  if (!isCurrent()) return { status: 'ignored' };
  const flightKey = `${ownerId}:${target.syndicateId}`;
  if (inFlightContributions.has(flightKey)) return { status: 'ignored' };
  inFlightContributions.add(flightKey);
  try {
    const read = readContributionIntent(storage, ownerId, target.syndicateId);
    if (read.status === 'corrupt') return { status: 'store_unavailable' };
    let intent = read.status === 'intent' ? read.intent : null;

    if (action.kind === 'submit') {
      if (intent) {
        // Same amount → resume: the persisted key IS the retry. Different
        // amount → resolve the pending intent before anything else.
        if (Math.abs(intent.amountGbp - action.amountGbp) > 0.005) {
          return { status: 'pending', intent };
        }
      } else {
        const amountGbp = Math.round(action.amountGbp * 100) / 100;
        if (!Number.isFinite(amountGbp) || amountGbp <= 0) {
          return { status: 'rejected', error: null, intent: null };
        }
        intent = {
          version: 1,
          ownerId,
          syndicateId: target.syndicateId,
          amountGbp,
          idempotencyKey: syndicatesService.newSyndicateAttemptKey(),
          createdAt: new Date().toISOString(),
        };
        // Persisted BEFORE the POST — a kill or a reload between here and
        // the response leaves a resolvable intent, not a lost key.
        try {
          storage.setItem(
            syndicateContributionIntentKey(ownerId, target.syndicateId),
            JSON.stringify(intent),
          );
        } catch {
          return { status: 'store_unavailable' };
        }
      }
    } else if (!intent) {
      return { status: 'none' };
    }

    if (!isCurrent()) return { status: 'ignored' };
    const { idempotencyKey, amountGbp, syndicateId } = intent;
    try {
      const result = await deps.submit(syndicateId, amountGbp, idempotencyKey);
      if (!isCurrent()) return { status: 'ignored' };
      clearContributionIntent(storage, ownerId, syndicateId, idempotencyKey);
      return { status: 'confirmed', syndicate: result.syndicate, funded: result.funded, intent };
    } catch (error) {
      if (!isCurrent()) return { status: 'ignored' };
      if (isDefiniteContributionRejection(error)) {
        // The server answered past its replay check and found no row for
        // this key — the commitment definitively did not commit. Clear the
        // dead intent so a corrected amount starts a fresh one.
        clearContributionIntent(storage, ownerId, syndicateId, idempotencyKey);
        return { status: 'rejected', error, intent };
      }
      // Ambiguous — the SAME key stays persisted for retry/resolve.
      return { status: 'unconfirmed', intent };
    }
  } finally {
    inFlightContributions.delete(flightKey);
  }
}

let counter = 0;
const nextId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

function assetFor(s: Syndicate): CoOwnAsset | undefined {
  return CO_OWN_ASSETS.find((a) => a.id === s.assetId);
}

// ── Wallet settlement ─────────────────────────────────────────────────
// Pool commitments are tracked in GBP for target/member math, and settle in
// 1ZE in both modes. Fixture conversion uses the same documented at-par
// USD anchor as the fixture conversion screen. The session ledger records
// actual 1ZE movements so the wallet never presents a GBP debit as escrow.
// Seeded memberships never moved funds, so refunds only pay contributions
// this session debited.

const round2 = (n: number) => Math.round(n * 100) / 100;

const DEBIT_PREFIX = (poolId: string, userId: string) => `sync-${poolId}-${userId}`;
const REFUND_PREFIX = (poolId: string, userId: string) => `synr-${poolId}-${userId}`;
const gbpToFixtureIze = (amountGbp: number) => Math.ceil((amountGbp / GBP_PER_USD) * 1000) / 1000;

/** GBP still held against this member's commitment in the session ledger. */
export function syndicateStakeInWallet(
  wallet: WalletData | undefined,
  poolId: string,
  userId: string,
): number {
  if (!wallet) return 0;
  const debit = DEBIT_PREFIX(poolId, userId);
  const refund = REFUND_PREFIX(poolId, userId);
  let outIze = 0;
  for (const e of wallet.session) {
    if (e.id.startsWith(debit)) outIze -= e.amount;
    else if (e.id.startsWith(refund)) outIze += e.amount;
  }
  return round2(Math.max(0, outIze * GBP_PER_USD));
}

/** Credit a released commitment back to the wallet + session ledger. */
export function creditSyndicateRefund(
  queryClient: QueryClient,
  userId: string,
  pool: Syndicate,
  amountGbp: number,
): void {
  if (amountGbp <= 0) return;
  const now = new Date().toISOString();
  const amountIze = gbpToFixtureIze(amountGbp);
  queryClient.setQueryData<WalletData>(walletKeys.all(userId), (old) => {
    if (!old?.ize) return old;
    const entry: WalletLedgerEntry = {
      id: `${REFUND_PREFIX(pool.id, userId)}-${Date.now().toString(36)}-${(counter++).toString(36)}`,
      kind: 'refund',
      amount: amountIze,
      currency: '1ZE',
      asset: '1ZE',
      status: 'completed',
      date: now,
      description: `Pool commitment returned — ${pool.name}`,
      balance: null,
    };
    return {
      ...old,
      ize: {
        ...old.ize,
        settled: round2(old.ize.settled + amountIze),
        available: round2(old.ize.available + amountIze),
        withdrawable: round2(old.ize.withdrawable + amountIze),
      },
      session: [entry, ...old.session],
    };
  });
}

export function useSyndicateActions() {
  const queryClient = useQueryClient();

  const update = (fn: (list: Syndicate[]) => Syndicate[]) => {
    // Seed on a cold cache — the create wizard can write before the hub
    // or a detail page ever fetched the list. Live mode never seeds:
    // fixture pools must not appear as real data.
    queryClient.setQueryData<Syndicate[]>(SYNDICATES_KEY, (old) =>
      fn(old ?? (DATA_MODE === 'live' ? [] : seedSyndicates())),
    );
  };

  return {
    /**
     * Create a pool from the wizard and return it for navigation. Live
     * mode POSTs the real pool — the server makes the caller its
     * organizer member and writes the "Pool opened" history line itself,
     * so the response seeds the detail cache directly.
     */
    async createSyndicate(
      input: NewSyndicateInput,
      organizer: SyndicateActor,
    ): Promise<Syndicate> {
      if (DATA_MODE === 'live') {
        const syndicate = await syndicatesService.createSyndicate(input);
        queryClient.setQueryData(SYNDICATE_KEY(syndicate.id), syndicate);
        void queryClient.invalidateQueries({ queryKey: SYNDICATES_KEY });
        return syndicate;
      }
      const now = new Date().toISOString();
      const id = nextId('syn');
      const syndicate: Syndicate = {
        id,
        name: input.name.trim(),
        assetId: input.assetId,
        organizerId: organizer.id,
        organizerUsername: organizer.username,
        memberCap: input.memberCap,
        unitsTarget: input.unitsTarget,
        minContributionGbp: input.minContributionGbp,
        maxContributionGbp: input.maxContributionGbp,
        termsNote: input.termsNote?.trim() ? input.termsNote.trim() : null,
        status: 'open',
        members: [],
        memberCount: 0,
        totalContributionsGbp: 0,
        executions: [
          {
            id: `${id}-e0`,
            kind: 'note',
            actorUsername: null,
            amountGbp: null,
            units: null,
            note: `Pool opened by @${organizer.username}.`,
            at: now,
          },
        ],
        createdAt: now,
      };
      update((list) => [syndicate, ...list]);
      return syndicate;
    },

    /**
     * Commit funds to a pool. Validates against the pool rules first —
     * join is folded in: a non-member with a valid contribution becomes a
     * member; an existing member's amount folds into their commitment.
     * When a contribution closes the target, a milestone lands in the
     * order history and the pool reads as funded.
     *
     * Settlement: fixture mode debits the 1ZE pocket using its documented
     * GBP/USD anchor rate and records a 1ZE ledger entry. Live mode is a real
     * 1ZE escrow debit through the persisted-intent lifecycle (P1): the key
     * belongs to the intent, a lost response retries under the SAME key, and
     * an ambiguous outcome is reported as one — never a success, never a
     * plain failure. The server answers rule violations with the same `issue`
     * union the local check produces, and a confirmed commit refreshes
     * the detail + list caches and the wallet surfaces it debited.
     */
    async contribute(
      syndicateId: string,
      amountGbp: number,
      actor: SyndicateActor,
    ): Promise<ContributeResult> {
      if (DATA_MODE === 'live') {
        const epoch = sessionEpoch();
        const outcome = await runLiveSyndicateContribution(
          defaultContributionStore(),
          actor,
          { syndicateId },
          { kind: 'submit', amountGbp },
          {
            submit: (id, amount, key) =>
              syndicatesService.contributeToSyndicate(id, { amountGbp: amount, idempotencyKey: key }),
            isCurrent: () => sessionIdentityIsCurrent(actor.id, epoch),
          },
        );
        switch (outcome.status) {
          case 'confirmed':
            queryClient.setQueryData(SYNDICATE_KEY(syndicateId), outcome.syndicate);
            void queryClient.invalidateQueries({ queryKey: SYNDICATES_KEY });
            invalidateWalletSurfaces(queryClient);
            return { ok: true, funded: outcome.funded };
          case 'unconfirmed':
            return { ok: false, outcome: 'unconfirmed', intent: outcome.intent };
          case 'pending':
            return { ok: false, outcome: 'pending', intent: outcome.intent };
          case 'store_unavailable':
            throw new Error(
              'This device couldn’t verify your last contribution — check the pool before committing again.',
            );
          case 'ignored':
          case 'none':
            // The session moved on, or nothing was pending — present nothing.
            return { ok: false, outcome: 'ignored' };
          case 'rejected': {
            const error = outcome.error;
            const issue = syndicatesService.syndicateIssueFromError(error);
            if (issue) return { ok: false, issue };
            if (syndicatesService.isInsufficientFundsError(error)) {
              return { ok: false, issue: 'insufficient_funds' };
            }
            // A gone pool is the same verdict the local rules give a
            // closed one — anything else throws for the caller to toast.
            if (error instanceof ApiRequestError && error.status === 404) {
              return { ok: false, issue: 'pool_closed' };
            }
            throw error ?? new Error('Contribution not accepted');
          }
        }
      }
      const list = queryClient.getQueryData<Syndicate[]>(SYNDICATES_KEY) ?? seedSyndicates();
      const target = list.find((s) => s.id === syndicateId);
      const asset = target ? assetFor(target) : undefined;
      if (!target || !asset) return { ok: false, issue: 'pool_closed' };

      const issue = checkContribution(target, asset, actor.id, amountGbp);
      if (issue) return { ok: false, issue };

      // Seed the wallet cache on a cold session — a contribution can be
      // the first wallet touch — then gate on the real balance.
      const walletKey = walletKeys.all(actor.id);
      const wallet =
        queryClient.getQueryData<WalletData>(walletKey) ??
        (await queryClient.ensureQueryData<WalletData>({
          queryKey: [...walletKey],
          queryFn: () => fetchWallet(actor.id),
        }));
      if (!wallet?.ize || wallet.ize.available + 0.0005 < gbpToFixtureIze(amountGbp)) {
        return { ok: false, issue: 'insufficient_funds' };
      }

      const now = new Date().toISOString();
      const wasMember = target.members?.some((m) => m.userId === actor.id) ?? false;
      const closesPool = amountGbp >= remainingGbp(target, asset) - 0.005;

      update((current) =>
        current.map((s) => {
          if (s.id !== syndicateId) return s;
          const roster = s.members ?? [];
          const members: SyndicateMember[] = wasMember
            ? roster.map((m) =>
                m.userId === actor.id
                  ? { ...m, contributionGbp: Math.round((m.contributionGbp + amountGbp) * 100) / 100 }
                  : m,
              )
            : [
                ...roster,
                {
                  id: `${s.id}-m${Date.now().toString(36)}`,
                  userId: actor.id,
                  username: actor.username,
                  displayName: actor.displayName,
                  avatar: actor.avatar,
                  role: s.organizerId === actor.id ? ('organizer' as const) : ('member' as const),
                  contributionGbp: amountGbp,
                  joinedAt: now,
                },
              ];
          const executions = [
            ...s.executions,
            {
              id: nextId(`${s.id}-e`),
              kind: 'contribution' as const,
              actorUsername: actor.username,
              amountGbp,
              units: null,
              note: null,
              at: now,
            },
            ...(closesPool
              ? [
                  {
                    id: nextId(`${s.id}-e`),
                    kind: 'note' as const,
                    actorUsername: null,
                    amountGbp: null,
                    units: null,
                    note: 'Pool target reached — the pooled buy is queued.',
                    at: now,
                  },
                ]
              : []),
          ];
          // The aggregates track the roster in the session store — the
          // same derivation the backend serializer applies.
          return {
            ...s,
            members,
            executions,
            memberCount: members.length,
            totalContributionsGbp: round2(members.reduce((sum, m) => sum + m.contributionGbp, 0)),
          };
        }),
      );

      // The money side: the commitment leaves the 1ZE pocket now and is
      // returned by creditSyndicateRefund if it's released before settle.
      queryClient.setQueryData<WalletData>(walletKey, (old) => {
        if (!old?.ize) return old;
        const amountIze = gbpToFixtureIze(amountGbp);
        const debit: WalletLedgerEntry = {
          id: `${DEBIT_PREFIX(target.id, actor.id)}-${Date.now().toString(36)}-${(counter++).toString(36)}`,
          kind: 'purchase',
          amount: -amountIze,
          currency: '1ZE',
          asset: '1ZE',
          status: 'completed',
          date: now,
          description: `Pool commitment — ${target.name}`,
          balance: null,
        };
        return {
          ...old,
          ize: {
            ...old.ize,
            settled: round2(old.ize.settled - amountIze),
            available: round2(old.ize.available - amountIze),
            withdrawable: round2(old.ize.withdrawable - amountIze),
          },
          session: [debit, ...old.session],
        };
      });
      return { ok: true, funded: closesPool };
    },

    /**
     * Resolve the pool's persisted contribution intent (P1) — the
     * "check result" action behind an unconfirmed outcome. Replays the
     * SAME key with no client-side validation: the backend's replay check
     * answers with the stored response when the original committed, and a
     * fresh attempt when it did not — so this is never a second
     * commitment and never a new key. Live mode only; fixture contributions
     * are local cache writes with no ambiguous outcomes.
     */
    async resolveContribution(
      syndicateId: string,
      actor: SyndicateActor,
    ): Promise<ContributeResult> {
      if (DATA_MODE !== 'live') return { ok: false, outcome: 'ignored' };
      const epoch = sessionEpoch();
      const outcome = await runLiveSyndicateContribution(
        defaultContributionStore(),
        actor,
        { syndicateId },
        { kind: 'resolve' },
        {
          submit: (id, amount, key) =>
            syndicatesService.contributeToSyndicate(id, { amountGbp: amount, idempotencyKey: key }),
          isCurrent: () => sessionIdentityIsCurrent(actor.id, epoch),
        },
      );
      switch (outcome.status) {
        case 'confirmed':
          queryClient.setQueryData(SYNDICATE_KEY(syndicateId), outcome.syndicate);
          void queryClient.invalidateQueries({ queryKey: SYNDICATES_KEY });
          invalidateWalletSurfaces(queryClient);
          return { ok: true, funded: outcome.funded };
        case 'unconfirmed':
          return { ok: false, outcome: 'unconfirmed', intent: outcome.intent };
        case 'pending':
          return { ok: false, outcome: 'pending', intent: outcome.intent };
        case 'store_unavailable':
          throw new Error(
            'This device couldn’t verify your last contribution — check the pool before committing again.',
          );
        case 'ignored':
        case 'none':
          return { ok: false, outcome: 'ignored' };
        case 'rejected': {
          const error = outcome.error;
          const issue = syndicatesService.syndicateIssueFromError(error);
          if (issue) return { ok: false, issue };
          if (syndicatesService.isInsufficientFundsError(error)) {
            return { ok: false, issue: 'insufficient_funds' };
          }
          if (error instanceof ApiRequestError && error.status === 404) {
            return { ok: false, issue: 'pool_closed' };
          }
          throw error ?? new Error('Contribution not accepted');
        }
      }
    },
  };
}
