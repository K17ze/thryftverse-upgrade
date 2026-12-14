/**
 * syndicatePoolsPanelDurability — the pools panel's money actions through
 * the real stack (panel → attempt service → marketApi → the wire) against a
 * fake syndicate backend that mirrors the backend's own guarantees:
 * contributions are idempotent on (syndicate, user, idempotencyKey) with
 * the replay check running before validation, and execute answers a pool
 * that is no longer open with 409 SYNDICATE_NOT_OPEN.
 *
 * Covered (the 2026-12-14 audit's acceptance criteria):
 *   (a) a contribution whose response was lost after commit retries under
 *       the identical key — the commitment increments exactly once, the
 *       amount survives the failure, and only a confirmed commit clears it;
 *   (b) an app kill mid-contribute: a relaunched panel restores the typed
 *       amount and resolves the pending intent by replaying the same key —
 *       committed-or-not, never a fresh key;
 *   (c) an execute retry after a committed execute surfaces success — the
 *       409 is resolved by re-reading the pool's actual state, never shown
 *       as a failure of a money-move that happened.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, fetchJson } from '../lib/apiClient';
import { setAccountScope } from '../lib/accountScope';
import { appStorage } from '../storage/mmkv';
import type { MarketCoOwnAsset } from '../services/marketApi';
import { SyndicatePoolsPanel } from '../components/coown/syndicate/SyndicatePoolsPanel';

const mocks = vi.hoisted(() => ({
  show: vi.fn(),
  confirmationRequests: [] as Array<{ title: string; onConfirm: () => unknown | Promise<unknown> }>,
}));

vi.mock('../lib/apiClient', async (load) => ({
  ...(await load<typeof import('../lib/apiClient')>()),
  fetchJson: vi.fn(),
}));
vi.mock('react-native', async () => ({
  ...(await import('./reactNativeTestSurface')),
  Keyboard: { dismiss: vi.fn() },
}));
vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  const theme = { colors: LIGHT_COLORS };
  return { useAppTheme: () => theme };
});
vi.mock('../i18n/useAppTranslation', () => {
  // Echo the resolved key + params so assertions pin the DATA the surface
  // fed the copy, not the translation table. The function identity is
  // module-stable on purpose: the panel's load effect is keyed on `t`, and
  // a per-render identity would re-fire the fetch loop forever.
  const t = (key: string, params?: Record<string, unknown>) =>
    params
      ? `${key} ${Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).join(' ')}`
      : key;
  return { useAppTranslation: () => ({ t }) };
});
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../utils/media', () => ({ getCategoryFocalPoint: () => 'center' }));
vi.mock('../utils/readerLocale', () => ({ readerLocale: () => 'en-GB' }));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: mocks.show }),
}));
// The sheet itself is useConfirmation's own contract (its states, its busy
// gate, its inline retry). This suite pins the PANEL's side: what the
// confirmed action resolves to — success, honest failure, or the
// re-read-and-render-actual-state recovery.
vi.mock('../hooks/useConfirmation', () => ({
  useConfirmation: () => ({
    ask: (request: { title: string; onConfirm: () => unknown | Promise<unknown> }) => {
      mocks.confirmationRequests.push(request);
    },
    close: () => undefined,
    pending: false,
    node: null,
  }),
}));
// Asset reads are enrichment on this panel — a simple fixture stands in so
// the syndicate wire (the surface under test) stays the only parser in play.
vi.mock('../services/marketApi', async (load) => {
  const real = await load<typeof import('../services/marketApi')>();
  const asset = {
    id: 'co1',
    title: 'Birkin 30',
    unitPriceGbp: 100,
    imageUrl: null,
    category: 'bags',
  } as unknown as MarketCoOwnAsset;
  return {
    ...real,
    listCoOwnAssets: vi.fn(async () => [asset]),
    fetchCoOwnAssetById: vi.fn(async () => asset),
  };
});

const request = vi.mocked(fetchJson);

// ── The fake syndicate backend ─────────────────────────────────────────

interface WireState {
  pool: Record<string, unknown>;
  posts: Array<{ syndicateId: string; amountGbp: number; idempotencyKey: string }>;
  storedKeys: Map<string, unknown>;
  loseNextResponses: number;
  loseNextExecutes: number;
  /** Suspends delivery of the next contribution POST's answer so a test can
   *  observe the in-flight cold-start resolve before it lands. */
  holdNext: Promise<unknown> | null;
}

let wire: WireState;

const responseLost = () =>
  new ApiRequestError('Network request failed for https://api.test/contributions: socket closed', undefined, {
    networkErrorType: 'network',
  });

/** An open pool raising 4 × £100 = £400 — the viewer (u1) is not yet a member. */
const openPoolWire = () => ({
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
  memberCount: 0,
  totalContributionsGbp: 0,
});

/** A funded pool (2 × £100 = £200, u1 the organizer holding the commitment). */
const fundedPoolWire = () => ({
  ...openPoolWire(),
  unitsTarget: 2,
  organizerId: 'u1',
  members: [
    {
      id: 'm-u1',
      userId: 'u1',
      username: 'u1',
      displayName: null,
      avatar: null,
      role: 'organizer',
      contributionGbp: 200,
      joinedAt: '2026-12-14T11:06:00Z',
    },
  ],
  memberCount: 1,
  totalContributionsGbp: 200,
});

function resetWire(pool: Record<string, unknown>) {
  wire = {
    pool: structuredClone(pool),
    posts: [],
    storedKeys: new Map(),
    loseNextResponses: 0,
    loseNextExecutes: 0,
    holdNext: null,
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Fold a contribution into the wire pool the way the backend does: a valid
 *  contribution from a non-member inserts the member row; an existing
 *  member's amount folds into their commitment. */
function wireCommit(amountGbp: number): { funded: boolean } {
  const pool = wire.pool as {
    members: Array<Record<string, unknown>>;
    totalContributionsGbp: number;
    memberCount: number;
    unitsTarget: number;
  };
  const existing = pool.members.find((m) => m.userId === 'u1');
  if (existing) {
    existing.contributionGbp = round2(Number(existing.contributionGbp) + amountGbp);
  } else {
    pool.members.push({
      id: 'm-u1',
      userId: 'u1',
      username: 'u1',
      displayName: null,
      avatar: null,
      role: 'member',
      contributionGbp: amountGbp,
      joinedAt: '2026-12-14T11:07:00Z',
    });
  }
  pool.totalContributionsGbp = round2(
    pool.members.reduce((sum, m) => sum + Number(m.contributionGbp), 0),
  );
  pool.memberCount = pool.members.length;
  const target = pool.unitsTarget * 100;
  return { funded: pool.totalContributionsGbp >= target - 0.005 };
}

function installWireRouter() {
  request.mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';

    if ((path === '/co-own/syndicates' || path.startsWith('/co-own/syndicates?')) && method === 'GET') {
      return { ok: true, items: [structuredClone(wire.pool)], nextCursor: null };
    }

    const contribution = path.match(/^\/co-own\/syndicates\/([^/?]+)\/contributions$/);
    if (contribution && method === 'POST') {
      const body = JSON.parse(String(init?.body));
      wire.posts.push({
        syndicateId: contribution[1],
        amountGbp: body.amountGbp,
        idempotencyKey: body.idempotencyKey,
      });
      // The server reaches its answer first — replay check before anything
      // else (backend coOwnSyndicates.ts): a stored key answers with the
      // stored response and never debits again.
      let response: unknown;
      const replay = wire.storedKeys.get(body.idempotencyKey);
      if (replay) {
        response = replay;
      } else {
        const { funded } = wireCommit(body.amountGbp);
        response = { ok: true, syndicate: structuredClone(wire.pool), funded };
        wire.storedKeys.set(body.idempotencyKey, response);
        if (wire.loseNextResponses > 0) {
          wire.loseNextResponses -= 1;
          throw responseLost();
        }
      }
      // Delivery hold: the answer exists server-side but its flight is
      // suspended, so a test can observe the in-flight cold-start resolve.
      if (wire.holdNext) {
        const held = wire.holdNext;
        wire.holdNext = null;
        return held;
      }
      return response;
    }

    const execute = path.match(/^\/co-own\/syndicates\/([^/?]+)\/execute$/);
    if (execute && method === 'POST') {
      const pool = wire.pool as { status: string };
      if (pool.status !== 'open') {
        // The backend's answer for a pool it already moved — including the
        // ambiguous case where this attempt's POST committed and the reply
        // was lost.
        throw new ApiRequestError(
          `Request failed (409) for ${path}`,
          409,
          { code: 'SYNDICATE_NOT_OPEN', error: `Pool is ${pool.status} — it cannot be executed` },
        );
      }
      pool.status = 'executed';
      const response = { ok: true, syndicate: structuredClone(wire.pool) };
      if (wire.loseNextExecutes > 0) {
        wire.loseNextExecutes -= 1;
        throw responseLost();
      }
      return response;
    }

    const detail = path.match(/^\/co-own\/syndicates\/([^/?]+)$/);
    if (detail && method === 'GET') {
      return { ok: true, syndicate: structuredClone(wire.pool) };
    }

    throw new ApiRequestError(`Request failed (404) for ${path}`, 404);
  });
}

// ── Tree helpers ───────────────────────────────────────────────────────

const pressables = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => (node.type as unknown) === 'Pressable');

const pressableByLabel = (
  tree: TestRenderer.ReactTestRenderer,
  labelPart: string,
): TestRenderer.ReactTestInstance => {
  const found = pressables(tree).find((node) =>
    String(node.props.accessibilityLabel ?? '').includes(labelPart));
  if (!found) {
    throw new Error(`No Pressable with label containing "${labelPart}"`);
  }
  return found;
};

const textInput = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => (node.type as unknown) === 'TextInput')[0];

const allText = (tree: TestRenderer.ReactTestRenderer): string =>
  tree.root
    .findAll((node) => String(node.type) === 'Text')
    .flatMap((node) => node.children.filter((child): child is string => typeof child === 'string'))
    .join(' ');

/** The action chains are several awaits deep (handler → attempt service →
 *  marketApi → the wire). Yield enough turns for the whole chain plus the
 *  resulting renders to settle. */
const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => { await Promise.resolve(); });
  }
};

async function renderPanel(userId: string | null = 'u1') {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<SyndicatePoolsPanel userId={userId} />);
  });
  await flush();
  return tree;
}

async function openPool(tree: TestRenderer.ReactTestRenderer) {
  await act(async () => {
    pressableByLabel(tree, 'pools.viewPoolA11y').props.onPress();
  });
  await flush();
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.confirmationRequests.length = 0;
  setAccountScope('u1');
  appStorage.clearAll();
  installWireRouter();
});

afterEach(() => {
  request.mockReset();
});

describe('SyndicatePoolsPanel contribution durability', () => {
  it('(a) a lost response after commit retries under the identical key — committed exactly once', async () => {
    resetWire(openPoolWire());
    wire.loseNextResponses = 1;
    const tree = await renderPanel();
    await openPool(tree);

    // Type the amount and commit.
    await act(async () => {
      textInput(tree).props.onChangeText('250');
    });
    await act(async () => {
      pressableByLabel(tree, 'pools.actions.joinPool').props.onPress();
    });
    await flush();
    await flush();

    // The commitment landed server-side; only the reply was lost.
    expect(wire.posts).toHaveLength(1);
    expect(wire.posts[0].amountGbp).toBe(250);
    const key = wire.posts[0].idempotencyKey;

    // The unknown outcome is stated as one — never a success, never a plain
    // failure — the amount survives, and the check-result action appears.
    expect(mocks.show).toHaveBeenCalledWith('pools.contribute.checkBody', 'info');
    expect(mocks.show).not.toHaveBeenCalledWith('pools.contribute.recorded', 'success');
    expect(textInput(tree).props.value).toBe('250');
    expect(allText(tree)).toContain('pools.contribute.checkResult');

    // Retry through the check-result action: the SAME key replays.
    await act(async () => {
      pressableByLabel(tree, 'pools.contribute.checkA11y').props.onPress();
    });
    await flush();
    await flush();

    expect(wire.posts).toHaveLength(2);
    expect(wire.posts[1].idempotencyKey).toBe(key);
    // Committed exactly once — the replay answered, it did not debit again.
    expect((wire.pool as { totalContributionsGbp: number }).totalContributionsGbp).toBe(250);
    // A confirmed commit is the only thing that clears the typed amount.
    expect(textInput(tree).props.value).toBe('');
    expect(mocks.show).toHaveBeenCalledWith('pools.contribute.recorded', 'success');
    tree.unmount();
  });

  it('(b) a kill mid-contribute relaunches into a restored amount and a same-key resolve', async () => {
    resetWire(openPoolWire());
    wire.loseNextResponses = 1;
    const first = await renderPanel();
    await openPool(first);
    await act(async () => {
      textInput(first).props.onChangeText('180');
    });
    await act(async () => {
      pressableByLabel(first, 'pools.actions.joinPool').props.onPress();
    });
    await flush();
    await flush();
    expect(wire.posts).toHaveLength(1);
    const key = wire.posts[0].idempotencyKey;

    // The app is killed and relaunched: a fresh tree, the same storage.
    first.unmount();
    let release!: (value: unknown) => void;
    wire.holdNext = new Promise((resolve) => { release = resolve; });
    const tree = await renderPanel();
    await openPool(tree);
    await flush();

    // The cold start restored the typed amount and is resolving the
    // persisted intent — the input shows it while the replay is in flight.
    expect(textInput(tree).props.value).toBe('180');
    expect(allText(tree)).toContain('pools.contribute.confirming');

    // The held resolve lands as the server's replay of the SAME key.
    await act(async () => {
      release({ ok: true, syndicate: structuredClone(wire.pool), funded: false });
    });
    await flush();
    await flush();

    expect(wire.posts).toHaveLength(2);
    expect(wire.posts[1].idempotencyKey).toBe(key);
    expect((wire.pool as { totalContributionsGbp: number }).totalContributionsGbp).toBe(180);
    expect(mocks.show).toHaveBeenCalledWith('pools.contribute.recorded', 'success');
    tree.unmount();
  });

  it('(c) an execute retry after a committed execute surfaces success — the 409 resolves to the pool’s real state', async () => {
    resetWire(fundedPoolWire());
    wire.loseNextExecutes = 1;
    const tree = await renderPanel();
    await openPool(tree);

    // The organizer confirms the pooled buy; the POST commits and the reply
    // is lost, so the first confirm rejects — the sheet keeps its retry.
    await act(async () => {
      pressableByLabel(tree, 'pools.actions.executePooledBuy').props.onPress();
    });
    expect(mocks.confirmationRequests).toHaveLength(1);
    await expect(
      act(async () => {
        await mocks.confirmationRequests[0].onConfirm();
      }),
    ).rejects.toThrow();
    expect((wire.pool as { status: string }).status).toBe('executed');

    // The sheet's retry: the pool is no longer open, so the route answers
    // 409 SYNDICATE_NOT_OPEN. The handler must re-read the pool, see it
    // executed, and resolve as success — never a failure of a money-move
    // that happened.
    await act(async () => {
      await mocks.confirmationRequests[0].onConfirm();
    });
    expect(mocks.show).toHaveBeenCalledWith('pools.execute.done', 'success');
    expect(mocks.show).not.toHaveBeenCalledWith(
      'Pool is executed — it cannot be executed',
      'error',
    );
    tree.unmount();
  });
});
