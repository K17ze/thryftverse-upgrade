/**
 * syndicatePoolsPanelDenials — the pools panel's compliance-denial surfacing
 * (2026-12-18 compliance wave).
 *
 * The backend now enforces the shared co-own trading policy on syndicate
 * money paths: a contribution can be denied 403 KYC_REQUIRED /
 * 423 CO_OWN_RECONCILIATION_HALT / jurisdiction codes, exactly the codes
 * the direct order path returns. This suite pins the panel's side of the
 * contract through the real stack (panel → attempt service → the wire):
 *
 *   - a KYC-family denial surfaces the server's reason WITH the verify
 *     identity action (the code, never the prose, routes it — and the
 *     action's onPress reaches the host's verification navigation);
 *   - a non-resolvable denial (halt 423) surfaces the reason with NO
 *     action — a recovery that cannot fix it would be worse than none;
 *   - a pre-replay forbidden-context 403 stays an unknown outcome (the
 *     check-result affordance), never a definite rejection — the
 *     attempt service's 403 refinement excludes the auth-context codes.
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

/** An open pool raising 4 × £100 = £400 — the viewer (u1) is not a member. */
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
  createdAt: '2026-12-18T11:05:00Z',
  memberCount: 0,
  totalContributionsGbp: 0,
});

let contributionDenial: { status: number; code: string; message: string } | null = null;

function installWireRouter() {
  request.mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';

    if ((path === '/co-own/syndicates' || path.startsWith('/co-own/syndicates?')) && method === 'GET') {
      return { ok: true, items: [openPoolWire()], nextCursor: null };
    }

    const contribution = path.match(/^\/co-own\/syndicates\/([^/?]+)\/contributions$/);
    if (contribution && method === 'POST') {
      if (contributionDenial) {
        // The server's own denial shape: { ok: false, error, code } with
        // the policy's status — exactly what coOwnSyndicates.ts answers.
        throw new ApiRequestError(
          `Request failed (${contributionDenial.status}) for ${path}`,
          contributionDenial.status,
          { code: contributionDenial.code, error: contributionDenial.message },
        );
      }
      return { ok: true, syndicate: openPoolWire(), funded: false };
    }

    const detail = path.match(/^\/co-own\/syndicates\/([^/?]+)$/);
    if (detail && method === 'GET') {
      return { ok: true, syndicate: openPoolWire() };
    }

    throw new ApiRequestError(`Request failed (404) for ${path}`, 404);
  });
}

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

const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => { await Promise.resolve(); });
  }
};

async function renderPanel(onVerifyIdentity?: () => void) {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<SyndicatePoolsPanel userId="u1" onVerifyIdentity={onVerifyIdentity} />);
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

async function contribute(tree: TestRenderer.ReactTestRenderer, amount = '250') {
  await act(async () => {
    textInput(tree).props.onChangeText(amount);
  });
  await act(async () => {
    pressableByLabel(tree, 'pools.actions.joinPool').props.onPress();
  });
  await flush();
  await flush();
}

/** The error-toast call carrying an action, if any. */
function errorToastCall() {
  return mocks.show.mock.calls.find(
    (call) => call[1] === 'error' && call[2]?.action !== undefined,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.confirmationRequests.length = 0;
  contributionDenial = null;
  setAccountScope('u1');
  appStorage.clearAll();
  installWireRouter();
});

afterEach(() => {
  request.mockReset();
});

describe('SyndicatePoolsPanel compliance denials', () => {
  it('(a) a KYC denial surfaces the reason WITH the verify identity action wired to the host', async () => {
    contributionDenial = {
      status: 403,
      code: 'KYC_REQUIRED',
      message: 'Complete identity verification before trading.',
    };
    let verified = 0;
    const tree = await renderPanel(() => { verified += 1; });
    await openPool(tree);
    await contribute(tree);

    // The definite rejection (403 past the replay check) clears the dead
    // intent and states the server's reason — not an unknown outcome.
    expect(mocks.show).toHaveBeenCalledWith(
      'Complete identity verification before trading.',
      'error',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'pools.denials.verifyIdentity' }),
      }),
    );
    expect(mocks.show).not.toHaveBeenCalledWith('pools.contribute.checkBody', 'info');

    // The action reaches the host's verification navigation.
    const call = errorToastCall();
    expect(call).toBeDefined();
    act(() => { call![2].action.onPress(); });
    expect(verified).toBe(1);
    tree.unmount();
  });

  it('(b) a halt denial (423) surfaces the reason with NO action — no recovery can fix a halt', async () => {
    contributionDenial = {
      status: 423,
      code: 'CO_OWN_RECONCILIATION_HALT',
      message: 'Co-Own trading is paused while 1ZE reconciliation is in progress',
    };
    const tree = await renderPanel(() => undefined);
    await openPool(tree);
    await contribute(tree);

    expect(mocks.show).toHaveBeenCalledWith(
      'Co-Own trading is paused while 1ZE reconciliation is in progress',
      'error',
      undefined,
    );
    expect(errorToastCall()).toBeUndefined();
    tree.unmount();
  });

  it('(c) a pre-replay forbidden-context 403 stays an unknown outcome — the check-result affordance, never a definite rejection', async () => {
    contributionDenial = {
      status: 403,
      code: 'FORBIDDEN_USER_CONTEXT',
      message: 'Forbidden: user context mismatch',
    };
    const tree = await renderPanel();
    await openPool(tree);
    await contribute(tree);

    // The attempt service's 403 refinement excludes the auth-context codes:
    // the replay check never ran for this request, so an earlier committed
    // same-key request cannot be ruled out.
    expect(mocks.show).toHaveBeenCalledWith('pools.contribute.checkBody', 'info');
    expect(allText(tree)).toContain('pools.contribute.checkResult');
    expect(errorToastCall()).toBeUndefined();
    tree.unmount();
  });
});