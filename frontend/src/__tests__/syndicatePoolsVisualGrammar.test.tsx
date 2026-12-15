/**
 * syndicatePoolsVisualGrammar — the 2026-12-15 pools visual rebuild's
 * observable acceptance criteria, pinned as behaviour:
 *
 *  1. Funding progress is the dominant, honest object: the row's facts
 *     line outranks its meta lines, and the pool detail's funding block
 *     carries the hero-rung meter (the discovery row keeps the list rung).
 *  2. A withheld roster (aggregate-only public projection) never renders
 *     as false zeros: the members section marks itself with a lock and
 *     renders no rows, no "no members yet" claim — while the roster view
 *     renders avatar rows and no lock. The two views are visually distinct.
 *  3. First load renders the row silhouette (skeleton), not a floating
 *     spinner, and the list no longer repeats the hub's heading.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../lib/apiClient';
import { setAccountScope } from '../lib/accountScope';
import { appStorage } from '../storage/mmkv';
import { Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import type { MarketCoOwnAsset, Syndicate } from '../services/marketApi';
import { SyndicatePoolsPanel } from '../components/coown/syndicate/SyndicatePoolsPanel';
import { SyndicateRow } from '../components/coown/syndicate/SyndicateRow';
import { PoolMeter } from '../components/coown/syndicate/PoolMeter';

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
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../i18n/useAppTranslation', () => {
  // Module-stable identity: the panel's load effect is keyed on `t`.
  const t = (key: string, params?: Record<string, unknown>) =>
    params
      ? `${key} ${Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).join(' ')}`
      : key;
  return { useAppTranslation: () => ({ t }) };
});
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
// The icon stub keeps the concept name so the withheld-roster lock is
// observable as the glyph it is, not as pixels.
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: { name?: string; concept?: string }) =>
    React.createElement('AppIconStub', { name: props.name, concept: props.concept }),
}));
vi.mock('../utils/media', () => ({ getCategoryFocalPoint: () => 'center' }));
vi.mock('../utils/readerLocale', () => ({ readerLocale: () => 'en-GB' }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../hooks/useConfirmation', () => ({
  useConfirmation: () => ({ ask: vi.fn(), close: vi.fn(), pending: false, node: null }),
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

// ── Wire fixtures ───────────────────────────────────────────────────────

const memberRow = (userId: string, role: 'member' | 'organizer' = 'member') => ({
  id: `m-${userId}`,
  userId,
  username: userId,
  displayName: null,
  avatar: null,
  role,
  contributionGbp: 150,
  joinedAt: '2026-12-14T11:06:00Z',
});

/** Aggregate-only public projection: the members key is ABSENT. */
const withheldWire = () => ({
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
  executions: [],
  createdAt: '2026-12-14T11:05:00Z',
  memberCount: 7,
  totalContributionsGbp: 300,
});

const rosterWire = () => ({
  ...withheldWire(),
  organizerId: 'u1',
  members: [memberRow('u1', 'organizer'), memberRow('u2')],
  memberCount: 2,
  totalContributionsGbp: 300,
});

const assetFixture = {
  id: 'co1',
  title: 'Birkin 30',
  unitPriceGbp: 100,
  imageUrl: null,
  category: 'bags',
} as unknown as MarketCoOwnAsset;

function installWire(pool: Record<string, unknown>) {
  request.mockImplementation(async (path: string) => {
    if (path === '/co-own/syndicates' || path.startsWith('/co-own/syndicates?')) {
      return { ok: true, items: [structuredClone(pool)], nextCursor: null };
    }
    const detail = path.match(/^\/co-own\/syndicates\/([^/?]+)$/);
    if (detail) {
      return { ok: true, syndicate: structuredClone(pool) };
    }
    throw new Error(`Unexpected path ${path}`);
  });
}

// ── Tree helpers ────────────────────────────────────────────────────────

const allText = (tree: TestRenderer.ReactTestRenderer): string =>
  tree.root
    .findAll((node) => String(node.type) === 'Text')
    .flatMap((node) => node.children.filter((child): child is string => typeof child === 'string'))
    .join(' ');

const pressableByLabel = (tree: TestRenderer.ReactTestRenderer, labelPart: string) => {
  const found = tree.root
    .findAll((node) => String(node.type) === 'Pressable')
    .find((node) => String(node.props.accessibilityLabel ?? '').includes(labelPart));
  if (!found) throw new Error(`No Pressable with label containing "${labelPart}"`);
  return found;
};

const flattenStyle = (style: unknown): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.assign(out, value);
  };
  walk(style);
  return out;
};

const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => { await Promise.resolve(); });
  }
};

async function renderPanel() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<SyndicatePoolsPanel userId="u1" />);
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
  setAccountScope('u1');
  appStorage.clearAll();
});

afterEach(() => {
  request.mockReset();
});

// ── 1. Funding progress: dominant and honest ───────────────────────────

describe('funding progress dominance', () => {
  it('the row leads with the funding facts at body size, above the muted target meta', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <SyndicateRow
          syndicate={withheldWire() as unknown as Syndicate}
          asset={assetFixture}
          viewerId={null}
          formatGbp={(v) => `£${v}`}
          onPress={() => undefined}
        />,
      );
    });
    const facts = tree.root
      .findAll((n) => String(n.type) === 'Text')
      .find((n) => n.children.some((c) => String(c).startsWith('pools.row.facts')));
    const subtitle = tree.root
      .findAll((n) => String(n.type) === 'Text')
      .find((n) => n.children.some((c) => String(c).startsWith('pools.row.subtitle')));
    expect(facts).toBeDefined();
    expect(subtitle).toBeDefined();
    const factsStyle = flattenStyle(facts!.props.style);
    const subtitleStyle = flattenStyle(subtitle!.props.style);
    // The funding fact outranks the target meta — the hierarchy that makes
    // the row read as a pool instead of a generic list item.
    expect(factsStyle.fontSize).toBe(TypographyV2.body.size);
    expect(factsStyle.fontVariant).toContain('tabular-nums');
    expect(Number(factsStyle.fontSize)).toBeGreaterThan(Number(subtitleStyle.fontSize));
    tree.unmount();
  });

  it('the meter carries two registered rungs — list strip and hero block — and reports honest progress', () => {
    const render = (pct: number, variant?: 'list' | 'hero') => {
      let tree!: TestRenderer.ReactTestRenderer;
      act(() => {
        tree = TestRenderer.create(<PoolMeter pct={pct} variant={variant} />);
      });
      const track = tree.root
        .findAll((n) => n.props.accessibilityRole === 'progressbar')[0];
      const height = flattenStyle(track.props.style).height;
      const value = track.props.accessibilityValue as { now: number };
      tree.unmount();
      return { height, value };
    };
    const list = render(40);
    const hero = render(40, 'hero');
    expect(list.height).toBe(Space.xxsXs);
    expect(hero.height).toBe(Space.xsSm);
    expect(hero.height).toBeGreaterThan(Number(list.height));
    // Clamped and honest: the a11y value never exceeds what the math says.
    expect(render(250).value.now).toBe(100);
    expect(render(-20).value.now).toBe(0);
  });

  it('the pool detail funds with the hero meter', async () => {
    installWire(withheldWire());
    const tree = await renderPanel();
    await openPool(tree);
    const meters = tree.root.findAll((n) => n.type === PoolMeter);
    expect(meters.length).toBeGreaterThan(0);
    expect(meters.every((m) => m.props.variant === 'hero')).toBe(true);
    tree.unmount();
  });
});

// ── 2. Members: withheld roster vs roster are distinct, never false zero

describe('members privacy projection grammar', () => {
  it('a withheld roster marks the section with a lock and renders no rows or empty claim', async () => {
    installWire(withheldWire());
    const tree = await renderPanel();
    await openPool(tree);
    const locks = tree.root
      .findAll((n) => (n.type as unknown as string) === 'AppIconStub')
      .filter((n) => n.props.concept === 'lock');
    expect(locks).toHaveLength(1);
    const text = allText(tree);
    // The truthful aggregate count is present; no member rows, and never
    // the "No members yet" claim that a withheld roster is not.
    expect(text).toContain('membersLabel count=7 cap=8');
    expect(text).not.toContain('pools.members.empty');
    expect(text).not.toContain('pools.members.shareOfPool');
    tree.unmount();
  });

  it('the roster view renders member rows and no lock', async () => {
    installWire(rosterWire());
    const tree = await renderPanel();
    await openPool(tree);
    const locks = tree.root
      .findAll((n) => (n.type as unknown as string) === 'AppIconStub')
      .filter((n) => n.props.concept === 'lock');
    expect(locks).toHaveLength(0);
    expect(allText(tree)).toContain('pools.members.shareOfPool');
    tree.unmount();
  });
});

// ── 3. List state surfaces ──────────────────────────────────────────────

describe('pool list composition', () => {
  it('first load renders the row skeleton, not a floating spinner', async () => {
    // A fetch that never answers holds the panel in its loading state.
    request.mockImplementation(() => new Promise(() => undefined));
    const tree = await renderPanel();
    const spinners = tree.root.findAll((n) => String(n.type) === 'ActivityIndicator');
    expect(spinners).toHaveLength(0);
    // Host nodes only: the mock surface's View is a forwardRef composite,
    // so a findAll on props would match the composite and its host twin.
    const progress = tree.root.findAll(
      (n) => String(n.type) === 'View' && n.props.accessibilityRole === 'progressbar',
    );
    expect(progress).toHaveLength(1);
    tree.unmount();
  });

  it('the list does not repeat the hub heading — no kicker, title or blurb above the pools', async () => {
    installWire(withheldWire());
    const tree = await renderPanel();
    const text = allText(tree);
    expect(text).not.toContain('pools.kicker');
    expect(text).not.toContain('pools.subtitle');
    // The pool row itself is present, pressable through to its detail.
    const row = tree.root
      .findAll((n) => String(n.type) === 'Pressable')
      .find((n) => String(n.props.accessibilityLabel ?? '').includes('pools.viewPoolA11y'));
    expect(row).toBeDefined();
    tree.unmount();
  });
});