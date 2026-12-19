import { describe, expect, it, vi } from 'vitest';

// The wallet hook in syndicate-queries' import chain reaches
// SessionProvider.tsx. The lifecycle under test never renders a session —
// the mock keeps the session out of the module graph. (Wave 76 lifted the
// runner's no-JSX limit — iconButtonAccessibility.test.ts renders through
// it; this mock stands on the lifecycle, not the transform.)
vi.mock('@/lib/session/SessionProvider', () => ({
  useSession: () => ({ user: null, isGuest: true }),
}));

// ── Syndicate contribution durability (P1/P2, 2026-12-14 audit) ─────────
// The web parity pin of the same contract the native suites enforce
// (frontend/src/__tests__/syndicateContributionDurability.test.ts and
// syndicatePoolsPanelDurability.test.tsx): the idempotency key belongs to
// the persisted intent, not to the attempt — a contribution whose response
// was lost after commit retries under the IDENTICAL key and debits exactly
// once; a cold start resolves by replay; a definite rejection clears the
// dead intent while 401/403/408/429/5xx/network stay ambiguous; and an
// execute retry after a committed execute resolves to the pool's real
// state (409 SYNDICATE_NOT_OPEN on an executed pool ⇒ success), never a
// failure of a money-move that happened.

import {
  clearContributionIntent,
  peekContributionIntent,
  readContributionIntent,
  runLiveSyndicateContribution,
  syndicateContributionIntentKey,
  type SyndicateContributionIntent,
} from '@/lib/hooks/syndicate-queries';
import { isSyndicateNotOpenError } from '@/components/pools/poolLifecycle';
import { ApiRequestError } from '@/lib/api/http';
import type { Syndicate } from '@/lib/contracts/syndicate';

/** The creator-parity suite's injectable storage — a real Storage over a
 *  Map, so the lifecycle is pinned without a browser. */
class DurableStorage implements Storage {
  private values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

const poolFixture = (overrides: Partial<Syndicate> = {}): Syndicate =>
  ({
    id: 'syn-1',
    name: 'Birkin Circle',
    assetId: 'co1',
    organizerId: 'u2',
    organizerUsername: 'marie',
    memberCap: 8,
    unitsTarget: 4,
    minContributionGbp: 50,
    maxContributionGbp: 1500,
    termsNote: null,
    status: 'open',
    members: [],
    executions: [],
    createdAt: '2026-12-14T11:05:00Z',
    ...overrides,
  }) as Syndicate;

interface FakeBackend {
  committedGbp: number;
  storedKeys: Map<string, { syndicate: Syndicate; funded: boolean }>;
  posts: Array<{ syndicateId: string; amountGbp: number; idempotencyKey: string }>;
  loseNextResponses: number;
  nextError: null | { status?: number; details?: unknown };
}

let backend: FakeBackend;

const responseLost = () =>
  new ApiRequestError(
    'Network request failed for https://api.test/contributions: socket closed',
    undefined,
    { networkErrorType: 'network' },
  );

const makeDeps = () => ({
  submit: async (syndicateId: string, amountGbp: number, idempotencyKey: string) => {
    backend.posts.push({ syndicateId, amountGbp, idempotencyKey });
    if (backend.nextError) {
      const { status, details } = backend.nextError;
      throw new ApiRequestError(`Request failed (${status ?? 'network'})`, status, details);
    }
    // Replay check first — the backend answers a stored key with the stored
    // response and never debits again.
    const replay = backend.storedKeys.get(idempotencyKey);
    if (replay) return replay;
    backend.committedGbp = Math.round((backend.committedGbp + amountGbp) * 100) / 100;
    const response = { syndicate: poolFixture(), funded: false };
    backend.storedKeys.set(idempotencyKey, response);
    if (backend.loseNextResponses > 0) {
      backend.loseNextResponses -= 1;
      throw responseLost();
    }
    return response;
  },
});

const actor = { id: 'u1', username: 'u1', displayName: null, avatar: null };
const target = { syndicateId: 'syn-1' };

function resetBackend() {
  backend = {
    committedGbp: 0,
    storedKeys: new Map(),
    posts: [],
    loseNextResponses: 0,
    nextError: null,
  };
}

const intentOf = (storage: Storage) =>
  readContributionIntent(storage, 'u1', 'syn-1');

describe('web syndicate contribution attempt lifecycle (parity)', () => {
  it('(a) a response lost after commit retries under the identical key — committed exactly once', async () => {
    resetBackend();
    const storage = new DurableStorage();
    backend.loseNextResponses = 1;

    const first = await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'submit', amountGbp: 250 }, makeDeps(),
    );
    expect(first.status).toBe('unconfirmed');
    expect(backend.committedGbp).toBe(250); // the debit landed; the reply was lost
    const key = backend.posts[0].idempotencyKey;
    expect(intentOf(storage)).toMatchObject({ status: 'intent' });

    const second = await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'submit', amountGbp: 250 }, makeDeps(),
    );
    expect(second.status).toBe('confirmed');
    expect(backend.posts).toHaveLength(2);
    expect(backend.posts[1].idempotencyKey).toBe(key);
    expect(backend.committedGbp).toBe(250); // exactly once
    expect(peekContributionIntent('u1', 'syn-1', storage)).toBeNull();
  });

  it('(b) a cold start resolves the pending intent by replay — never a fresh key', async () => {
    resetBackend();
    const storage = new DurableStorage();
    backend.loseNextResponses = 1;
    await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'submit', amountGbp: 180 }, makeDeps(),
    );
    const key = backend.posts[0].idempotencyKey;

    // Relaunch: nothing but storage survives; the resolve replays it.
    const resolved = await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'resolve' }, makeDeps(),
    );
    expect(resolved.status).toBe('confirmed');
    expect(backend.posts).toHaveLength(2);
    expect(backend.posts[1].idempotencyKey).toBe(key);
    expect(backend.committedGbp).toBe(180);
    expect(peekContributionIntent('u1', 'syn-1', storage)).toBeNull();
  });

  it('refuses a different-amount submit while an intent is unresolved', async () => {
    resetBackend();
    const storage = new DurableStorage();
    backend.loseNextResponses = 1;
    await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'submit', amountGbp: 200 }, makeDeps(),
    );
    const blocked = await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'submit', amountGbp: 400 }, makeDeps(),
    );
    expect(blocked.status).toBe('pending');
    expect(backend.posts).toHaveLength(1); // nothing fired over the unknown outcome
  });

  it('a definite rejection clears the dead intent; 401/403/408/429/5xx/network stay ambiguous', async () => {
    resetBackend();
    const storage = new DurableStorage();
    backend.nextError = { status: 422, details: { code: 'SYNDICATE_OVER_REMAINING', error: 'Only £5 left' } };
    const rejected = await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'submit', amountGbp: 500 }, makeDeps(),
    );
    expect(rejected.status).toBe('rejected');
    expect(peekContributionIntent('u1', 'syn-1', storage)).toBeNull();

    for (const error of [
      { status: 401, details: { code: 'UNAUTHENTICATED' } },
      { status: 403, details: { code: 'FORBIDDEN' } },
      { status: 408, details: { code: 'TIMEOUT' } },
      { status: 429, details: { code: 'RATE_LIMITED' } },
      { status: 500, details: { error: 'boom' } },
      { status: undefined, details: { code: 'OFFLINE_UNREACHABLE' } },
    ]) {
      storage.clear();
      backend.posts.length = 0;
      backend.storedKeys.clear();
      backend.committedGbp = 0;
      backend.nextError = error;
      const outcome = await runLiveSyndicateContribution(
        storage, actor, target, { kind: 'submit', amountGbp: 120 }, makeDeps(),
      );
      expect(outcome.status, JSON.stringify(error)).toBe('unconfirmed');
      expect(intentOf(storage).status, JSON.stringify(error)).toBe('intent');
    }
  });

  it('corrupt local data fails closed — no fresh key over an unknown write', async () => {
    resetBackend();
    const storage = new DurableStorage();
    storage.setItem(syndicateContributionIntentKey('u1', 'syn-1'), '{ broken');
    const outcome = await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'submit', amountGbp: 120 }, makeDeps(),
    );
    expect(outcome.status).toBe('store_unavailable');
    expect(backend.posts).toHaveLength(0);
  });

  it('clears only its own key — a newer intent written meanwhile survives', async () => {
    resetBackend();
    const storage = new DurableStorage();
    backend.loseNextResponses = 1;
    await runLiveSyndicateContribution(
      storage, actor, target, { kind: 'submit', amountGbp: 110 }, makeDeps(),
    );
    const oldKey = backend.posts[0].idempotencyKey;
    const newer: SyndicateContributionIntent = {
      version: 1,
      ownerId: 'u1',
      syndicateId: 'syn-1',
      amountGbp: 130,
      idempotencyKey: 'newer_intent_key_0000001',
      createdAt: new Date().toISOString(),
    };
    storage.setItem(
      syndicateContributionIntentKey('u1', 'syn-1'),
      JSON.stringify(newer),
    );
    clearContributionIntent(storage, 'u1', 'syn-1', oldKey);
    expect(peekContributionIntent('u1', 'syn-1', storage)?.idempotencyKey)
      .toBe(newer.idempotencyKey);
  });

  it('an identity change mid-flight never presents one user’s outcome to another', async () => {
    resetBackend();
    const storage = new DurableStorage();
    let current = true;
    let respond!: (value: { syndicate: Syndicate; funded: boolean }) => void;
    const deps = {
      submit: () =>
        new Promise<{ syndicate: Syndicate; funded: boolean }>((resolve) => {
          respond = resolve;
        }),
      isCurrent: () => current,
    };
    const flight = runLiveSyndicateContribution(storage, actor, target, { kind: 'submit', amountGbp: 90 }, deps);
    current = false; // the session moved on while the POST was in flight
    respond({ syndicate: poolFixture(), funded: false });
    expect(await flight).toEqual({ status: 'ignored' });
    // The intent stays persisted for the identity that owns it.
    expect(intentOf(storage).status).toBe('intent');
  });
});

describe('execute 409 resolution (P2 parity)', () => {
  it('pins the exact SYNDICATE_NOT_OPEN envelope and nothing else', () => {
    expect(isSyndicateNotOpenError(
      new ApiRequestError('Request failed (409)', 409, {
        code: 'SYNDICATE_NOT_OPEN',
        error: 'Pool is executed — it cannot be executed',
      }),
    )).toBe(true);
    // Unrelated 409s (not funded, not organizer) must NOT trigger the
    // resolve-as-success recovery.
    expect(isSyndicateNotOpenError(
      new ApiRequestError('Request failed (409)', 409, { code: 'SYNDICATE_NOT_FUNDED' }),
    )).toBe(false);
    expect(isSyndicateNotOpenError(
      new ApiRequestError('Request failed (409)', 409, { code: 'SYNDICATE_NOT_ORGANIZER' }),
    )).toBe(false);
    expect(isSyndicateNotOpenError(
      new ApiRequestError('Request failed (422)', 422, { code: 'SYNDICATE_NOT_OPEN' }),
    )).toBe(false);
    expect(isSyndicateNotOpenError(new Error('boom'))).toBe(false);
    expect(isSyndicateNotOpenError(undefined)).toBe(false);
  });
});
