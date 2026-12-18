/**
 * syndicateContributionDurability — a pool commitment must never debit the
 * escrow twice across a lost response, and an ambiguous outcome must never
 * be resolved with a fresh key (P1, 2026-12-14 audit).
 *
 * The service under test (services/syndicateContributionAttempt.ts) is the
 * persisted-intent lifecycle: the { syndicateId, amountGbp, idempotencyKey,
 * createdAt } intent is written BEFORE the POST, a confirmed commit clears
 * it, an ambiguous outcome keeps the SAME key for replay, and a cold start
 * resolves by replaying it. The backend's contribution route replays only
 * the SAME (syndicate, user, key) — before any validation — so the fake
 * server here mirrors exactly that: a stored key answers with the stored
 * response and never debits twice.
 *
 * Covered:
 *   - response lost AFTER commit → the retry carries the identical key and
 *     the commitment increments exactly once (acceptance a);
 *   - kill mid-contribute → a fresh session resolves the pending intent by
 *     replay, committed-or-not, with no new key ever minted (acceptance b);
 *   - a different-amount submit while an intent is unresolved is refused —
 *     stacking a second commitment on an unknown outcome could double-debit;
 *   - a definite rejection (4xx past the replay check) clears the dead
 *     intent so a corrected amount starts fresh; 401/403/408/5xx/network
 *     stay ambiguous and survive for replay;
 *   - corrupt local data fails closed — no fresh key over an unknown write;
 *   - an account switch mid-flight never presents one user's outcome.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountScope, setAccountScope } from '../lib/accountScope';
import { ApiRequestError } from '../lib/apiClient';
import { appStorage } from '../storage/mmkv';

const gateway = vi.hoisted(() => ({
  contributeToSyndicate: vi.fn(),
}));
vi.mock('../services/marketApi', async (load) => {
  const real = await load<typeof import('../services/marketApi')>();
  return { ...real, contributeToSyndicate: gateway.contributeToSyndicate };
});

import {
  clearContributionIntent,
  contributionAttemptKey,
  decodeContributionAttempt,
  peekContributionIntent,
  runSyndicateContribution,
} from '../services/syndicateContributionAttempt';
import type { Syndicate } from '../services/marketApi';

// ── The fake syndicate backend ─────────────────────────────────────────
// Mirrors backend/api/src/routes/coOwnSyndicates.ts: idempotent on
// (syndicate, user, idempotencyKey) — a repeated key replays the stored
// response and never debits again. `loseNextResponses` commits the debit
// and stores the response, then drops the reply — the audit's scenario.

interface FakeServer {
  committedGbp: number;
  storedKeys: Map<string, { syndicate: Syndicate; funded: boolean }>;
  posts: Array<{ syndicateId: string; amountGbp: number; idempotencyKey: string }>;
  loseNextResponses: number;
  nextError: null | { status?: number; details?: unknown };
}

let server: FakeServer;

const poolFixture = (overrides: Partial<Syndicate> = {}): Syndicate => ({
  id: 'syn-1',
  name: 'Birkin Circle',
  assetId: 'co1',
  organizerId: 'u2',
  organizerUsername: 'marie',
  memberCap: 8,
  unitsTarget: 4,
  minContributionGbp: 100,
  maxContributionGbp: 1500,
  termsNote: null,
  status: 'open',
  members: [],
  executions: [],
  createdAt: '2026-12-14T11:05:00Z',
  ...overrides,
} as Syndicate);

const responseLost = () =>
  new ApiRequestError('Network request failed for https://api.test/contributions: socket closed', undefined, {
    networkErrorType: 'network',
  });

beforeEach(() => {
  vi.resetAllMocks();
  setAccountScope('u1');
  appStorage.clearAll();
  server = {
    committedGbp: 0,
    storedKeys: new Map(),
    posts: [],
    loseNextResponses: 0,
    nextError: null,
  };
  gateway.contributeToSyndicate.mockImplementation(async (syndicateId: string, amountGbp: number, idempotencyKey: string) => {
    server.posts.push({ syndicateId, amountGbp, idempotencyKey });
    if (server.nextError) {
      const { status, details } = server.nextError;
      throw new ApiRequestError(`Request failed (${status ?? 'network'})`, status, details);
    }
    // Replay check first — the backend answers a stored key with the stored
    // response regardless of how the pool has since moved.
    const replay = server.storedKeys.get(idempotencyKey);
    if (replay) return replay;
    server.committedGbp = Math.round((server.committedGbp + amountGbp) * 100) / 100;
    const response = { syndicate: poolFixture(), funded: false };
    server.storedKeys.set(idempotencyKey, response);
    if (server.loseNextResponses > 0) {
      server.loseNextResponses -= 1;
      throw responseLost();
    }
    return response;
  });
});

const scope = () => getAccountScope();
const storedIntent = (syndicateId = 'syn-1') =>
  decodeContributionAttempt(
    appStorage.getString(contributionAttemptKey('u1', syndicateId)),
    'u1',
    syndicateId,
  );

describe('syndicate contribution attempt lifecycle', () => {
  it('(a) a response lost after commit retries under the identical key — the commitment increments exactly once', async () => {
    server.loseNextResponses = 1;

    const first = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 250 });
    expect(first.status).toBe('unconfirmed');
    expect(server.committedGbp).toBe(250); // the debit landed; only the reply was lost
    const key = server.posts[0].idempotencyKey;
    expect(storedIntent()?.idempotencyKey).toBe(key);

    // The retry — same intent, same amount — must carry the SAME key.
    const second = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 250 });
    expect(second.status).toBe('confirmed');
    expect(server.posts).toHaveLength(2);
    expect(server.posts[1].idempotencyKey).toBe(key);
    // Exactly once: the replay answered, it did not debit again.
    expect(server.committedGbp).toBe(250);
    // Confirmed commit clears the intent.
    expect(peekContributionIntent(scope(), 'syn-1')).toBeNull();
  });

  it('(b) a kill mid-contribute resolves on relaunch by replay — committed-or-not, never a fresh key', async () => {
    server.loseNextResponses = 1;
    const first = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 180 });
    expect(first.status).toBe('unconfirmed');
    const key = server.posts[0].idempotencyKey;

    // Relaunch: nothing but storage survives. The pending intent is still
    // there, and resolving it replays the same key.
    const pending = peekContributionIntent(scope(), 'syn-1');
    expect(pending?.idempotencyKey).toBe(key);
    expect(pending?.amountGbp).toBe(180);

    const resolved = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'resolve' });
    expect(resolved.status).toBe('confirmed');
    expect(server.posts).toHaveLength(2);
    expect(server.posts[1].idempotencyKey).toBe(key);
    expect(server.committedGbp).toBe(180); // committed exactly once
    expect(peekContributionIntent(scope(), 'syn-1')).toBeNull();
  });

  it('refuses a different-amount submit while an intent is unresolved — no stacked commitment', async () => {
    server.loseNextResponses = 1;
    await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 200 });
    expect(server.posts).toHaveLength(1);

    const blocked = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 400 });
    expect(blocked.status).toBe('pending');
    expect(server.posts).toHaveLength(1); // nothing new fired over the unknown outcome

    // Resolving first unblocks the corrected amount as a fresh intent.
    server.nextError = null;
    const resolved = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'resolve' });
    expect(resolved.status).toBe('confirmed');
    const fresh = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 400 });
    expect(fresh.status).toBe('confirmed');
    expect(server.posts).toHaveLength(3);
    expect(server.posts[2].idempotencyKey).not.toBe(server.posts[0].idempotencyKey);
    expect(server.committedGbp).toBe(600);
  });

  it('a definite rejection clears the dead intent; the next submit starts fresh', async () => {
    server.nextError = { status: 422, details: { code: 'SYNDICATE_OVER_REMAINING', error: 'Only £5 left to fund' } };
    const rejected = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 500 });
    expect(rejected.status).toBe('rejected');
    expect(server.committedGbp).toBe(0);
    // The server answered past its replay check and found no row — the dead
    // key is cleared, not kept to block a corrected amount forever.
    expect(peekContributionIntent(scope(), 'syn-1')).toBeNull();

    server.nextError = null;
    const fresh = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 5 });
    expect(fresh.status).toBe('confirmed');
    expect(server.posts).toHaveLength(2);
    expect(server.posts[1].idempotencyKey).not.toBe(server.posts[0].idempotencyKey);
  });

  it('401/403/408, 5xx and network drops stay ambiguous — the intent survives for replay', async () => {
    for (const error of [
      { status: 401, details: { code: 'UNAUTHENTICATED', error: 'Sign in' } },
      { status: 403, details: { code: 'FORBIDDEN', error: 'Not allowed' } },
      { status: 403, details: { code: 'FORBIDDEN_USER_CONTEXT', error: 'Forbidden: user context mismatch' } },
      { status: 408, details: { code: 'TIMEOUT', error: 'Timed out' } },
      { status: 500, details: { error: 'boom' } },
      { status: undefined, details: { code: 'OFFLINE_UNREACHABLE', status: 'unknown' } },
    ]) {
      appStorage.clearAll();
      server.posts.length = 0;
      server.storedKeys.clear();
      server.committedGbp = 0;
      server.nextError = error;
      const outcome = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 120 });
      expect(outcome.status, JSON.stringify(error)).toBe('unconfirmed');
      // The intent survived — those gates run before the server's replay
      // check, so they prove nothing about a stored row.
      expect(storedIntent(), JSON.stringify(error)).not.toBeNull();
    }
  });

  it('a trading-policy 403 denial is definite — the replay check ran, the key has no row', async () => {
    // The contribution route evaluates the shared co-own trading policy
    // AFTER its idempotency replay check, so a policy denial (KYC family,
    // wallet capability) proves no commitment exists for this key. The
    // dead intent must clear — otherwise a KYC-blocked member is stranded
    // in an unresolvable "check result" loop with no path to the recovery
    // (verify identity) the denial names.
    for (const code of ['KYC_REQUIRED', 'WALLET_CAPABILITY_KYC_REQUIRED', 'SANCTIONS_BLOCKED']) {
      appStorage.clearAll();
      server.posts.length = 0;
      server.storedKeys.clear();
      server.committedGbp = 0;
      server.nextError = { status: 403, details: { code, error: 'Denied' } };
      const outcome = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 120 });
      expect(outcome.status, code).toBe('rejected');
      expect(peekContributionIntent(scope(), 'syn-1'), code).toBeNull();
    }
  });

  it('a syndicate-unavailable 404 is definite — the pool is not there, nothing committed', async () => {
    const { SyndicatesUnavailableError } = await import('../services/marketApi');
    gateway.contributeToSyndicate.mockRejectedValueOnce(new SyndicatesUnavailableError());
    const outcome = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 120 });
    expect(outcome.status).toBe('rejected');
    expect(peekContributionIntent(scope(), 'syn-1')).toBeNull();
  });

  it('corrupt local data fails closed — no fresh key over an unknown write', async () => {
    appStorage.set(contributionAttemptKey('u1', 'syn-1'), '{ not the intent json');
    const outcome = await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 120 });
    expect(outcome.status).toBe('store_unavailable');
    expect(server.posts).toHaveLength(0); // nothing fired over an unreadable past
  });

  it('an account switch mid-flight never presents one user’s outcome to another', async () => {
    let respond!: (value: { syndicate: Syndicate; funded: boolean }) => void;
    gateway.contributeToSyndicate.mockReturnValueOnce(
      new Promise((resolve) => { respond = resolve; }),
    );
    const flight = runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 90 });
    setAccountScope('u2');
    respond({ syndicate: poolFixture(), funded: false });
    expect(await flight).toEqual({ status: 'ignored' });
    // The intent stays scoped to its owner — the new session cannot read it.
    expect(peekContributionIntent(getAccountScope(), 'syn-1')).toBeNull();
    expect(storedIntent()).not.toBeNull();
  });

  it('clears only its own key — a newer intent written meanwhile survives', async () => {
    server.loseNextResponses = 1;
    await runSyndicateContribution(scope(), { syndicateId: 'syn-1' }, { kind: 'submit', amountGbp: 110 });
    const oldKey = server.posts[0].idempotencyKey;
    // Another writer (a second tab, a resumed session) persists a newer intent.
    const newer = {
      version: 1 as const,
      ownerId: 'u1',
      syndicateId: 'syn-1',
      amountGbp: 130,
      idempotencyKey: createKey('newer'),
      createdAt: new Date().toISOString(),
    };
    appStorage.set(contributionAttemptKey('u1', 'syn-1'), JSON.stringify(newer));
    clearContributionIntent(scope(), 'syn-1', oldKey);
    expect(peekContributionIntent(scope(), 'syn-1')?.idempotencyKey).toBe(newer.idempotencyKey);
  });
});

function createKey(prefix: string): string {
  return `${prefix}_000000000000000000000000`;
}
