'use client';

/**
 * Pool lifecycle — the member/organizer state transitions the syndicate
 * contract exposes client-side:
 *  - withdraw: POST /co-own/syndicates/:id/withdrawals (the wire
 *    contract withdraws an amount; the UI exposes the full commitment,
 *    which releases the member from the pool).
 *  - execute: POST /co-own/syndicates/:id/execute — organizer-only, on
 *    a funded pool; settles the pooled buy against the asset's primary
 *    allocation and records proportional member holdings.
 *  - dissolve: POST /co-own/syndicates/:id/dissolve — organizer recourse
 *    (C1) on any still-open pool, funded included; refunds every member's
 *    commitment to their wallet in the segments it was debited from.
 *    Fixture pools can't dissolve — there is no escrow ledger to refund
 *    against, so preview mode refuses honestly rather than marking a
 *    pool dissolved without moving money.
 *
 * Fixture mode keeps the session-store posture: a contribution debits
 * the wallet's GBP pocket when it lands, so withdrawal is a real refund
 * — the wallet only ever pays back what this session debited (see
 * syndicateStakeInWallet). Live mode delegates settlement entirely to
 * the server: the returned pool replaces the detail cache, the list
 * invalidates, and the wallet surfaces re-read because real 1ZE moved.
 */

import { useQueryClient } from '@tanstack/react-query';
import type { Syndicate, SyndicateExecution } from '@/lib/contracts/syndicate';
import { memberByUserId, syndicatePhase } from '@/lib/contracts/syndicate';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import { CO_OWN_ASSETS } from '@/lib/data/fixtures-coown';
import { SYNDICATES } from '@/lib/data/fixtures-syndicate';
import { DATA_MODE } from '@/lib/api/client';
import { ApiRequestError, parseApiError } from '@/lib/api/http';
import * as syndicatesService from '@/lib/api/services/syndicates';
import { invalidateWalletSurfaces } from '@/lib/queryFamilies';
import { walletKeys } from '@/components/wallet/walletKeys';
import type { WalletData } from '@/components/wallet/useWalletData';
import {
  creditSyndicateRefund,
  syndicateStakeInWallet,
} from '@/lib/hooks/syndicate-queries';

const SYNDICATES_KEY = ['syndicates'] as const;
const SYNDICATE_KEY = (id: string) => ['syndicate', id] as const;

/**
 * The execute route answers a pool that is no longer open with 409
 * SYNDICATE_NOT_OPEN — including the ambiguous case where this attempt's
 * POST committed but its response was lost, and the retry meets the pool
 * it already moved. Pinning the exact envelope (status + code) keeps the
 * resolve-as-success recovery from firing on an unrelated 409
 * (not-funded, not-organizer). Mirrors the native classifier in
 * frontend/src/components/coown/syndicate/syndicateDomain.ts.
 */
export function isSyndicateNotOpenError(error: unknown): boolean {
  return error instanceof ApiRequestError
    && error.status === 409
    && typeof error.details === 'object'
    && error.details !== null
    && !Array.isArray(error.details)
    && (error.details as { code?: unknown }).code === 'SYNDICATE_NOT_OPEN';
}

let counter = 0;
const nextId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}${Math.random()
    .toString(36)
    .slice(2, 5)}`;

export type LifecycleResult = { ok: true } | { ok: false; reason: string };

function entry(partial: Omit<SyndicateExecution, 'id' | 'at'>): SyndicateExecution {
  return { id: nextId('syn-e'), at: new Date().toISOString(), ...partial };
}

/** Same seeding contract as the query hooks — never mutate the fixture. */
function seedSyndicates(): Syndicate[] {
  return SYNDICATES.map((s) => ({
    ...s,
    members: s.members?.map((m) => ({ ...m })),
    executions: s.executions.map((e) => ({ ...e })),
  }));
}

export function usePoolLifecycle() {
  const queryClient = useQueryClient();

  /** Session price first (fills move it in the cache), fixture fallback. */
  const readAsset = (id: string): CoOwnAsset | undefined =>
    queryClient.getQueryData<CoOwnAsset | null>(['coown', 'asset', id]) ??
    (queryClient.getQueryData<CoOwnAsset[]>(['coown', 'assets']) ?? CO_OWN_ASSETS).find(
      (a) => a.id === id,
    ) ??
    CO_OWN_ASSETS.find((a) => a.id === id);

  /** Live writes land on every cache a pool mutation makes stale: the
   *  detail read gets the server's updated pool verbatim, the hub list
   *  and the wallet surfaces re-fetch, and executions that move real
   *  units also invalidate the co-own surfaces (portfolio, tape, book). */
  const applyLiveUpdate = (pool: Syndicate, touchesHoldings: boolean) => {
    queryClient.setQueryData(SYNDICATE_KEY(pool.id), pool);
    void queryClient.invalidateQueries({ queryKey: SYNDICATES_KEY });
    invalidateWalletSurfaces(queryClient);
    if (touchesHoldings) {
      void queryClient.invalidateQueries({ queryKey: ['coown'] });
    }
  };

  return {
    /**
     * A member pulls their commitment out of an open pool. Live mode is
     * a real escrow release — the wallet is refunded whatever the server
     * settled; fixture mode refunds whatever the session ledger actually
     * debited (seeded memberships release without cash movement).
     */
    async withdraw(pool: Syndicate, userId: string): Promise<LifecycleResult> {
      const member = memberByUserId(pool, userId);
      if (!member) return { ok: false, reason: 'You have no commitment in this pool.' };
      const asset = readAsset(pool.assetId);
      if (!asset || syndicatePhase(pool, asset) !== 'open') {
        return { ok: false, reason: 'Commitments are locked once the pool is funded.' };
      }

      if (DATA_MODE === 'live') {
        try {
          const updated = await syndicatesService.withdrawFromSyndicate(pool.id, {
            amountGbp: member.contributionGbp,
            idempotencyKey: syndicatesService.newSyndicateAttemptKey(),
          });
          applyLiveUpdate(updated, false);
          return { ok: true };
        } catch (error) {
          return {
            ok: false,
            reason: parseApiError(error, 'Withdrawal failed — try again.').message,
          };
        }
      }

      // Refund only what this session debited — capped at the commitment,
      // and zero for seeded memberships that never moved wallet funds.
      const wallet = queryClient.getQueryData<WalletData>(walletKeys.all(userId));
      const refundGbp = Math.min(
        member.contributionGbp,
        syndicateStakeInWallet(wallet, pool.id, userId),
      );

      queryClient.setQueryData<Syndicate[]>([...SYNDICATES_KEY], (old) =>
        (old ?? seedSyndicates()).map((s) => {
          if (s.id !== pool.id) return s;
          // The withdrawn row leaves the roster — the aggregates track it,
          // the same derivation the backend serializer applies.
          const members = s.members?.filter((m) => m.userId !== userId);
          return {
            ...s,
            members,
            memberCount: members ? members.length : s.memberCount,
            totalContributionsGbp: members
              ? Math.round(members.reduce((sum, m) => sum + m.contributionGbp, 0) * 100) / 100
              : s.totalContributionsGbp,
            executions: [
              ...s.executions,
              entry({
                kind: 'refund',
                actorUsername: member.username,
                amountGbp: member.contributionGbp,
                units: null,
                note: `@${member.username} withdrew their commitment.`,
              }),
            ],
          };
        }),
      );
      creditSyndicateRefund(queryClient, userId, pool, refundGbp);
      return { ok: true };
    },

    /**
     * Organizer settles the queued pooled buy — live only (fixture pools
     * have no order book to fill against; their funded state is the
     * settlement story already). The backend fills from the asset's
     * primary allocation, allocates units pro-rata and refunds each
     * member's unspent escrow, all in one transaction. An execute whose
     * response was lost after commit is resolved by re-reading the pool
     * (see the P2 note in the catch below) — never as a failure.
     */
    async execute(pool: Syndicate): Promise<LifecycleResult> {
      if (DATA_MODE !== 'live') {
        // Preview pools have no order book — the pooled buy is a manual
        // organizer action on the live backend, never automatic.
        return { ok: false, reason: 'Pooled buys can\u2019t be executed in preview.' };
      }
      try {
        const updated = await syndicatesService.executeSyndicate(pool.id);
        applyLiveUpdate(updated, true);
        return { ok: true };
      } catch (error) {
        // P2 (2026-12-14 audit): an execute whose response was lost after
        // commit meets 409 SYNDICATE_NOT_OPEN on retry — showing that as a
        // failure would call a succeeded money-move a failure. The 409 is
        // resolved by re-reading the pool: executed => the buy did run,
        // which resolves as success; anything else is an honest failure
        // with the caches refreshed to the pool's real state.
        if (isSyndicateNotOpenError(error)) {
          const current = await syndicatesService.fetchSyndicate(pool.id).catch(() => null);
          if (current?.status === 'executed') {
            // The pooled buy did run — the reply was what was lost.
            applyLiveUpdate(current, true);
            return { ok: true };
          }
          // The pool moved past open without this execute succeeding
          // (dissolved, gone): refresh so the panel renders the real
          // state, then fail honestly.
          if (current) queryClient.setQueryData(SYNDICATE_KEY(current.id), current);
          void queryClient.invalidateQueries({ queryKey: SYNDICATES_KEY });
        }
        return {
          ok: false,
          reason: parseApiError(error, 'The pooled buy failed — try again.').message,
        };
      }
    },

    /**
     * Organizer closes an open pool — funded included — and every
     * member's escrowed commitment refunds in one transaction. Live
     * only: fixture pools have no wallet ledger to refund against, so
     * preview refuses instead of faking a dissolve.
     */
    async dissolve(pool: Syndicate): Promise<LifecycleResult> {
      if (DATA_MODE !== 'live') {
        return { ok: false, reason: 'Preview pools can\u2019t be dissolved.' };
      }
      try {
        const updated = await syndicatesService.dissolveSyndicate(pool.id);
        applyLiveUpdate(updated, false);
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          reason: parseApiError(error, 'The pool could not be dissolved — try again.').message,
        };
      }
    },
  };
}
