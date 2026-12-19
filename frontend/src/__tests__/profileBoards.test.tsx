import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * Boards tab on the profile surfaces — web-parity coverage.
 *
 * The web `u/[username]` profile renders Items·Sold·Reviews plus Looks and
 * Boards when the member has them; mobile carried the collection surface
 * only inside Closet. These tests pin the three seams that make the
 * grammar honest:
 *
 *   - fetchUserPublicMoodboards — the /moodboards?creatorId= wire (public
 *     boards by creator), with offset pagination for the page walk.
 *   - moodboardsToBoardItems — Moodboard → collection-grid card projection
 *     (cover-first collage, itemCount, visibility → isPrivate, ms epoch).
 *   - boardsTabVisible / boardsTabCount — the tab stays rendered while the
 *     query is unsettled or selected, while the viewer is gated (the panel
 *     then names the boundary), and hides once a settled empty page proves
 *     the member has none; the count stays hidden until the loaded length is
 *     the real total — and while the viewer is gated.
 *   - UserProfileListStates — the Boards branch renders the shared grid,
 *     plus skeleton / retryable error / handle-grammar empty states.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('../lib/apiClient', () => ({
  fetchJson: api.fetchJson,
  ApiRequestError: class ApiRequestError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      border: '#DDDDDD',
      borderSubtle: '#E5E5E5',
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      textInverse: '#FFFFFF',
      brand: '#0A66C2',
      successText: '#1A7F37',
      ratingStar: '#D49454',
    },
    isDark: false,
  }),
}));
vi.mock('expo-linear-gradient', () => {
  const React = require('react');
  return {
    LinearGradient: (props: Record<string, unknown>) =>
      React.createElement('LinearGradient', props),
  };
});
vi.mock('../components/CachedImage', () => {
  const React = require('react');
  return {
    CachedImage: (props: Record<string, unknown>) =>
      React.createElement('CachedImage', props),
  };
});
vi.mock('../components/SkeletonLoader', () => {
  const React = require('react');
  return {
    SkeletonLoader: (props: Record<string, unknown>) =>
      React.createElement('SkeletonLoader', props),
  };
});
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() }),
}));

// i18n initialises on import (expo-localization is mocked in setup.ts);
// the real 'profile' and 'collection' namespace resources drive the rendered copy.
import '../i18n/i18n';
import { setI18nLocale } from '../i18n/i18n';
import { fetchMyMoodboardsPage, fetchUserPublicMoodboards, type Moodboard } from '../services/moodboardApi';
import { canCommitProfilePage } from '../hooks/myprofile/profilePageOwnership';
import {
  moodboardsToBoardItems,
  boardsTabVisible,
  boardsTabCount,
  type BoardItem,
} from '../components/profile/boardItems';
import { UserProfileListStates } from '../components/userprofile/UserProfileListStates';

beforeEach(() => { setI18nLocale('en'); });

function makeBoard(overrides: Partial<Moodboard> = {}): Moodboard {
  return {
    id: 'b1',
    title: 'Spring Edit',
    description: '',
    curator: 'sellerone',
    curatorAvatar: '',
    items: [
      { id: 'i1', imageUri: 'https://img/one.jpg' },
      { id: 'i2', imageUri: 'https://img/two.jpg' },
      { id: 'i3', imageUri: 'https://img/three.jpg' },
    ] as Moodboard['items'],
    coverImage: 'https://img/cover.jpg',
    isPublic: true,
    theme: 'theme-linen',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-03-01T12:00:00Z',
    creatorId: 'u_seller',
    viewerRole: null,
    isDemo: false,
    revision: 1,
    deletedAt: null,
    ...overrides,
  };
}

// ── Service wiring — /moodboards?creatorId= ─────────────────────────────────

describe('fetchUserPublicMoodboards', () => {
  beforeEach(() => {
    api.fetchJson.mockReset();
  });

  it('hits the public boards endpoint scoped by creatorId with the default limit', async () => {
    api.fetchJson.mockResolvedValue({ items: [] });
    const boards = await fetchUserPublicMoodboards('seed_u1');
    expect(boards).toEqual([]);
    expect(api.fetchJson).toHaveBeenCalledWith('/moodboards?creatorId=seed_u1&limit=24');
  });

  it('appends offset for the infinite page walk and maps rows to domain boards', async () => {
    api.fetchJson.mockResolvedValue({
      items: [
        {
          id: 'b9',
          title: 'Noir Wall',
          description: 'dark moods',
          curator: 'sellerone',
          curatorAvatar: '',
          items: [{ id: 'i1', listingId: 'l1', imageUri: 'https://img/a.jpg', title: 'A', price: 5, position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 }, addedAt: '2025-01-01T00:00:00Z', revision: 1 }],
          coverImage: 'https://img/c.jpg',
          isPublic: true,
          theme: 'theme-noir',
          createdAt: '2025-01-01T00:00:00Z',
          updatedAt: '2025-02-01T00:00:00Z',
          creatorId: 'seed_u1',
          viewerRole: null,
          revision: 2,
          deletedAt: null,
        },
      ],
    });
    const boards = await fetchUserPublicMoodboards('seed_u1', 24, 48);
    expect(api.fetchJson).toHaveBeenCalledWith('/moodboards?creatorId=seed_u1&limit=24&offset=48');
    expect(boards).toHaveLength(1);
    expect(boards[0].id).toBe('b9');
    expect(boards[0].isPublic).toBe(true);
    expect(boards[0].items).toHaveLength(1);
    expect(boards[0].isDemo).toBe(false);
  });

  it('propagates errors — no silent fallback', async () => {
    api.fetchJson.mockRejectedValue(new Error('network down'));
    await expect(fetchUserPublicMoodboards('seed_u1')).rejects.toThrow('network down');
  });
});

describe('fetchMyMoodboardsPage', () => {
  beforeEach(() => api.fetchJson.mockReset());

  it('uses the owner endpoint and preserves the server offset cursor', async () => {
    api.fetchJson.mockResolvedValue({ items: [], hasMore: true, nextOffset: 24 });
    const page = await fetchMyMoodboardsPage(24, 0);
    expect(api.fetchJson).toHaveBeenCalledWith('/me/moodboards?limit=24');
    expect(page).toEqual({ items: [], nextOffset: 24 });
  });

  it('requests the supplied offset and ends on the server terminal page', async () => {
    api.fetchJson.mockResolvedValue({ items: [], hasMore: false, nextOffset: null });
    const page = await fetchMyMoodboardsPage(24, 24);
    expect(api.fetchJson).toHaveBeenCalledWith('/me/moodboards?limit=24&offset=24');
    expect(page.nextOffset).toBeNull();
  });

  it('honors a terminal marker even when the last page is exactly full', async () => {
    const board = { id: 'b1', title: 'Board', description: '', curator: 'me', curatorAvatar: '', items: [], coverImage: '', isPublic: false, theme: 'theme-linen', createdAt: '', updatedAt: '', creatorId: 'me', viewerRole: null, revision: 1, deletedAt: null };
    api.fetchJson.mockResolvedValue({ items: Array.from({ length: 24 }, (_, i) => ({ ...board, id: `b${i}` })), hasMore: false, nextOffset: null });
    const page = await fetchMyMoodboardsPage(24, 24);
    expect(page.items).toHaveLength(24);
    expect(page.nextOffset).toBeNull();
  });

  it('rejects a repeated owner-board cursor', async () => {
    api.fetchJson.mockResolvedValue({ items: [], hasMore: true, nextOffset: 24 });
    await expect(fetchMyMoodboardsPage(24, 24)).rejects.toThrow('non-advancing nextOffset');
  });
});

describe('owner-scoped profile page commits', () => {
  it('ignores a request from the previous signed-in owner after an account switch', () => {
    const oldRequest = { owner: 'owner-a', id: 1 };
    const newRequest = { owner: 'owner-b', id: 2 };
    expect(canCommitProfilePage('owner-a', oldRequest, 'owner-b', newRequest)).toBe(false);
    expect(canCommitProfilePage('owner-b', newRequest, 'owner-b', newRequest)).toBe(true);
  });
});

// ── Moodboard → BoardItem projection ────────────────────────────────────────

describe('moodboardsToBoardItems', () => {
  it('prefers the composed cover then item imagery, deduped, max four', () => {
    const board = makeBoard({
      items: [
        { id: 'i1', imageUri: 'https://img/cover.jpg' }, // dup of coverImage
        { id: 'i2', imageUri: 'https://img/two.jpg' },
        { id: 'i3', imageUri: 'https://img/three.jpg' },
        { id: 'i4', imageUri: 'https://img/four.jpg' },
        { id: 'i5', imageUri: 'https://img/five.jpg' },
      ] as Moodboard['items'],
    });
    const [item] = moodboardsToBoardItems([board]);
    expect(item.covers).toEqual([
      'https://img/cover.jpg',
      'https://img/two.jpg',
      'https://img/three.jpg',
      'https://img/four.jpg',
    ]);
  });

  it('maps itemCount, visibility → isPrivate, and updatedAt epoch', () => {
    const [item] = moodboardsToBoardItems([makeBoard({ isPublic: false })]);
    expect(item.itemCount).toBe(3);
    expect(item.isPrivate).toBe(true);
    expect(item.updatedAt).toBe(Date.parse('2025-03-01T12:00:00Z'));
  });

  it('drops trashed boards and tolerates missing covers', () => {
    const trashed = makeBoard({ id: 'gone', deletedAt: '2025-04-01T00:00:00Z' });
    const bare = makeBoard({ id: 'bare', coverImage: '', items: [] });
    const items = moodboardsToBoardItems([trashed, bare]);
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('bare');
    expect(items[0].covers).toEqual([]);
    expect(items[0].itemCount).toBe(0);
  });
});

// ── Tab visibility grammar (web usePublicProfileWorkflow parity) ────────────

describe('boards tab visibility grammar', () => {
  const base = { boardCount: 0, isLoading: false, isError: false, hasMore: false, isActiveTab: false };

  it('shows while loading, on error, while more pages remain, or while selected', () => {
    expect(boardsTabVisible({ ...base, isLoading: true })).toBe(true);
    expect(boardsTabVisible({ ...base, isError: true })).toBe(true);
    expect(boardsTabVisible({ ...base, hasMore: true })).toBe(true);
    expect(boardsTabVisible({ ...base, isActiveTab: true })).toBe(true);
  });

  it('shows when the member has boards and hides once settled-empty', () => {
    expect(boardsTabVisible({ ...base, boardCount: 2 })).toBe(true);
    expect(boardsTabVisible(base)).toBe(false);
  });

  it('hides the count until the loaded length is the real total', () => {
    expect(boardsTabCount({ ...base, isLoading: true, boardCount: 3 })).toBeUndefined();
    expect(boardsTabCount({ ...base, isError: true, boardCount: 3 })).toBeUndefined();
    expect(boardsTabCount({ ...base, hasMore: true, boardCount: 24 })).toBeUndefined();
    expect(boardsTabCount({ ...base, boardCount: 3 })).toBe(3);
    expect(boardsTabCount(base)).toBe(0);
  });

  it('keeps the tab for a gated viewer and withholds the count — the panel names the boundary', () => {
    // Web parity (usePublicProfileWorkflow's `!canViewSocial` leg) and this
    // rail's own Looks-tab rule: the gated viewer keeps the tab. The boards
    // query is disabled when gated, so its settled-empty signal alone would
    // drop the tab — and the withheld query's zero must never render as a
    // count ("0 Boards" would be a gated projection's zero as fact).
    expect(boardsTabVisible({ ...base, socialContentGated: true })).toBe(true);
    expect(boardsTabCount({ ...base, socialContentGated: true, boardCount: 0 })).toBeUndefined();
  });

  it('an explicitly ungated signal behaves exactly as before the gate leg existed', () => {
    expect(boardsTabVisible({ ...base, socialContentGated: false })).toBe(false);
    expect(boardsTabCount({ ...base, socialContentGated: false, boardCount: 3 })).toBe(3);
  });
});

// ── ListStates Boards branch — grid + states render ─────────────────────────

const BOARDS: BoardItem[] = [
  { id: 'b1', title: 'Spring Edit', itemCount: 3, covers: ['https://img/cover.jpg'], isPrivate: false },
];

function renderStates(props: Partial<React.ComponentProps<typeof UserProfileListStates>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <UserProfileListStates
        activeTab="Boards"
        shopSegment="forsale"
        isLoading={false}
        hasError={false}
        isEmpty
        onRetry={() => {}}
        targetProfile={{ username: 'sellerone' } as never}
        storefrontSummary={null}
        boards={BOARDS}
        {...props}
      />,
    );
  });
  return renderer;
}

function allText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => String(node.type) === 'Text')
    .flatMap((n) => {
      const children = n.props.children;
      if (typeof children === 'string') return [children];
      if (Array.isArray(children)) {
        const joined = children
          .filter((c): c is string | number => typeof c === 'string' || typeof c === 'number')
          .join('');
        return joined ? [joined] : [];
      }
      return [];
    });
}

function findByA11yLabel(renderer: TestRenderer.ReactTestRenderer, label: string) {
  return renderer.root.findAll(
    (node) =>
      node.props.accessibilityLabel === label &&
      !(node.parent && node.parent.props?.accessibilityLabel === label),
  );
}

describe('UserProfileListStates Boards branch', () => {
  it('renders the shared collection grid with board cards that route presses by id', () => {
    const onPressBoard = vi.fn();
    const renderer = renderStates({ onPressBoard });
    expect(allText(renderer)).toContain('Spring Edit');
    const card = findByA11yLabel(renderer, 'Spring Edit, 3 items');
    expect(card).toHaveLength(1);
    act(() => card[0].props.onPress());
    expect(onPressBoard).toHaveBeenCalledWith('b1');
    act(() => renderer.unmount());
  });

  it('shows the loading state with a busy a11y region', () => {
    const renderer = renderStates({ isLoading: true });
    const busy = renderer.root.findAll(
      (node) => node.props.accessibilityState?.busy === true,
    );
    expect(busy.length).toBeGreaterThan(0);
    expect(allText(renderer)).not.toContain('Spring Edit');
    act(() => renderer.unmount());
  });

  it('shows a retryable error state that fires the query retry', () => {
    const onRetry = vi.fn();
    const renderer = renderStates({ hasError: true, onRetry });
    expect(allText(renderer)).toContain("Couldn't load Boards");
    const retry = findByA11yLabel(renderer, 'Retry loading content');
    expect(retry).toHaveLength(1);
    act(() => retry[0].props.onPress());
    expect(onRetry).toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('names the member by handle in the empty state (Depop grammar)', () => {
    const renderer = renderStates({ boards: [] });
    expect(allText(renderer)).toContain("@sellerone hasn't created any Boards… yet");
    act(() => renderer.unmount());
  });
});
