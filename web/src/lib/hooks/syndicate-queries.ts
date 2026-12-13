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
import { ApiRequestError } from '@/lib/api/http';
import * as syndicatesService from '@/lib/api/services/syndicates';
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
  | { ok: false; issue: ContributeIssue };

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
     * 1ZE escrow debit — the server answers rule violations with the same `issue`
     * union the local check produces, and the returned pool refreshes
     * the detail + list caches and the wallet surfaces it debited.
     */
    async contribute(
      syndicateId: string,
      amountGbp: number,
      actor: SyndicateActor,
    ): Promise<ContributeResult> {
      if (DATA_MODE === 'live') {
        try {
          const result = await syndicatesService.contributeToSyndicate(syndicateId, {
            amountGbp,
            idempotencyKey: syndicatesService.newSyndicateAttemptKey(),
          });
          queryClient.setQueryData(SYNDICATE_KEY(syndicateId), result.syndicate);
          void queryClient.invalidateQueries({ queryKey: SYNDICATES_KEY });
          invalidateWalletSurfaces(queryClient);
          return { ok: true, funded: result.funded };
        } catch (error) {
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
          throw error;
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
  };
}
