/**
 * T1 / R6 — live browse pagination behaviour on the directory surface.
 *
 * The contract under test (wire-level coverage of the same contract lives
 * in liveBidAttemptRecovery.test.ts):
 *
 *   1. LiveShoppingHomeScreen appends keyset pages deduplicated by session
 *      id — an ordering shift between requests can overlap pages and must
 *      never duplicate a row.
 *   2. The returned cursor is issued verbatim on the next request.
 *   3. A category selection restarts pagination as a fresh first page —
 *      a cursor minted inside the unfiltered ordering is never replayed
 *      into a filtered domain.
 *   4. A failed append keeps the loaded items AND the cursor position —
 *      the footer surfaces retry and the same cursor is re-issued.
 *
 * The screen renders through the shared FlashList harness, which mounts
 * every item the app asked for — dedup is observable as rendered-row
 * counts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── apiClient boundary ───────────────────────────────────────────────────
const fetchJsonMock = vi.hoisted(() => vi.fn());
const fetchWithAuthMock = vi.hoisted(() => vi.fn());
const ApiRequestErrorMock = vi.hoisted(
  () =>
    class ApiRequestError extends Error {
      status?: number;
      constructor(message: string, status?: number) {
        super(message);
        this.name = 'ApiRequestError';
        this.status = status;
      }
    },
);
vi.mock('../lib/apiClient', () => ({
  fetchJson: fetchJsonMock,
  fetchWithAuth: fetchWithAuthMock,
  ApiRequestError: ApiRequestErrorMock,
  parseApiError: (error: unknown, fallback = 'Request failed') => ({
    message: error instanceof Error ? error.message : fallback,
    code: null,
    status: (error as { status?: number }).status,
    isNetworkError: (error as { status?: number }).status === undefined,
  }),
}));
vi.mock('../platform/realtime', () => ({ getRealtimeClient: () => null }));

// ── Screen boundary — identical in spirit to pkg09CommerceSurfaces ───────
const mockColors = {
  background: '#ffffff',
  surface: '#f5f5f5',
  surfaceAlt: '#f0f0f0',
  textPrimary: '#000000',
  textSecondary: '#666666',
  textMuted: '#999999',
  textInverse: '#ffffff',
  scrimTextPrimary: '#ffffff',
  border: '#e0e0e0',
  borderSubtle: '#f0f0f0',
  brand: '#0066cc',
  brandSubtle: '#e6f0ff',
  success: '#00aa44',
  successText: '#007a33',
  dangerText: '#cc0000',
  overlay: 'rgba(0,0,0,0.5)',
};
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: mockColors, isDark: false }),
}));
vi.mock('../i18n/useAppTranslation', () => {
  // Stable `t` — the screen memoizes loaders on it.
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useRoute: () => ({ params: {} }),
  useFocusEffect: () => {},
  useScrollToTop: () => {},
}));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: unknown) => unknown) =>
    selector({ currentUser: { id: 'viewer-1', role: 'buyer' } }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {}, medium: () => {}, heavy: () => {},
    selection: () => {}, success: () => {}, error: () => {}, warning: () => {},
  }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (v: number) => `£${v.toFixed(2)}`,
    currencySymbol: '£',
  }),
}));
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props }, props.children as React.ReactNode)),
  };
});
vi.mock('../components/HorizontalRail', () => {
  const React = require('react');
  return {
    HorizontalRail: (props: { children?: React.ReactNode }) =>
      React.createElement('View', null, props.children),
  };
});
vi.mock('../components/OfflineBanner', () => ({ OfflineBanner: () => null }));
vi.mock('../components/commerce/detail', () => {
  const React = require('react');
  return {
    CommerceDetailUnavailableInline: (props: { title?: string; onRetry?: () => void }) =>
      React.createElement('View', null,
        React.createElement('Text', null, props.title),
        props.onRetry
          ? React.createElement('Pressable', { testID: 'inline-retry', onPress: props.onRetry })
          : null),
  };
});
vi.mock('../components/flagship', () => {
  const React = require('react');
  return {
    FlagshipScreen: (props: { children?: React.ReactNode; header?: React.ReactNode }) =>
      React.createElement('View', null, props.header, props.children),
    FlagshipHeader: () => null,
    FlagshipState: (props: { title?: string; actionLabel?: string; onAction?: () => void }) =>
      React.createElement('View', null,
        React.createElement('Text', null, props.title),
        props.actionLabel
          ? React.createElement('Pressable', { accessibilityLabel: props.actionLabel, onPress: props.onAction })
          : null),
    SkeletonBlock: () => null,
    SkeletonTextLine: () => null,
  };
});
vi.mock('../components/live/SessionCards', () => {
  const React = require('react');
  return {
    LiveSessionCard: ({ session }: { session: { id: string } }) =>
      React.createElement('Text', null, `LIVE-CARD ${session.id}`),
    UpcomingSessionRow: ({ session }: { session: { id: string } }) =>
      React.createElement('Text', null, `UPCOMING ${session.id}`),
    ReplaySessionCard: ({ session }: { session: { id: string } }) =>
      React.createElement('Text', null, `REPLAY ${session.id}`),
    LIVE_CARD_WIDTH: 280,
    UPCOMING_THUMB_SIZE: 56,
  };
});
vi.mock('../services/liveBroadcastApi', () => ({
  loadLocalReminderIds: () => Promise.resolve(new Set<string>()),
  remindBroadcastSession: vi.fn(() => Promise.resolve()),
  unremindBroadcastSession: vi.fn(() => Promise.resolve()),
  persistLocalReminder: vi.fn(() => Promise.resolve()),
  LiveRemindersUnavailableError: class LiveRemindersUnavailableError extends Error {},
}));

// NOTE: '@shopify/flash-list' is intentionally NOT mocked — the vitest
// alias resolves it to the shared harness, which renders every item the
// screen asks for (dedup becomes observable as rendered rows).

const fetchLiveSessionsMock = vi.fn();
vi.mock('../services/liveShoppingApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/liveShoppingApi')>();
  return {
    ...actual,
    fetchLiveSessions: (...args: unknown[]) => fetchLiveSessionsMock(...args),
  };
});
import LiveShoppingHomeScreen from '../screens/LiveShoppingHomeScreen';
import type { LiveSession } from '../services/liveShoppingApi';

// ── Fixtures ─────────────────────────────────────────────────────────────
const upcomingSession = (id: string, over: Partial<LiveSession> = {}): LiveSession => ({
  id,
  sellerId: 'host-1',
  sellerName: 'host',
  sellerAvatar: '',
  sellerVerified: false,
  title: `Show ${id}`,
  thumbnail: '',
  category: 'All',
  viewerCount: 0,
  likeCount: 0,
  status: 'upcoming',
  scheduledAt: '2026-10-17T18:00:00.000Z',
  watchers: 0,
  isFollowing: false,
  isDemo: false,
  ...over,
});

async function mount(el: React.ReactElement) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(el);
  });
  return renderer;
}

function allText(renderer: TestRenderer.ReactTestRenderer): string[] {
  const out: string[] = [];
  const walk = (node: TestRenderer.ReactTestInstance | string) => {
    if (typeof node === 'string') {
      out.push(node);
      return;
    }
    for (const child of node.children) {
      if (typeof child === 'string') out.push(child);
      else walk(child as TestRenderer.ReactTestInstance);
    }
  };
  walk(renderer.root);
  return out;
}

const countText = (renderer: TestRenderer.ReactTestRenderer, s: string) =>
  allText(renderer).filter((t) => t === s).length;

// Host elements created through the FlashList harness carry the literal
// string 'FlashList' as their type — ElementType's declared union doesn't
// include it, so the runtime identity check needs the cast.
const isHost = (node: TestRenderer.ReactTestInstance, name: string) =>
  (node.type as unknown) === name;

const findDirectoryList = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root
    .findAll((n) => isHost(n, 'FlashList'))
    .find((n) => typeof n.props.onEndReached === 'function');

beforeEach(() => {
  fetchJsonMock.mockReset();
  fetchWithAuthMock.mockReset();
  fetchLiveSessionsMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

// ════════════════════════════════════════════════════════════════════════
// R6 — the directory appends keyset pages, dedupes, and survives failure
// ════════════════════════════════════════════════════════════════════════

describe('LiveShoppingHomeScreen — keyset pagination', () => {
  it('appends the next page using the returned cursor — deduped by session id', async () => {
    fetchLiveSessionsMock
      .mockResolvedValueOnce({
        sessions: [upcomingSession('u1'), upcomingSession('u2')],
        featured: null,
        cursor: 'cur-2',
      })
      .mockResolvedValueOnce({
        // Page two overlaps u2 — the ordering shifted under the client.
        sessions: [upcomingSession('u2'), upcomingSession('u3'), upcomingSession('u4')],
        featured: null,
        cursor: 'cur-3',
      });

    const renderer = await mount(<LiveShoppingHomeScreen />);
    expect(countText(renderer, 'UPCOMING u1')).toBe(1);
    expect(countText(renderer, 'UPCOMING u2')).toBe(1);

    const list = findDirectoryList(renderer);
    expect(list).toBeTruthy();
    await act(async () => {
      list!.props.onEndReached();
    });

    // The server returned the overlap; the directory renders u2 exactly once.
    expect(fetchLiveSessionsMock).toHaveBeenLastCalledWith({
      cursor: 'cur-2',
      category: undefined,
      limit: 50,
    });
    expect(countText(renderer, 'UPCOMING u2')).toBe(1);
    expect(countText(renderer, 'UPCOMING u3')).toBe(1);
    expect(countText(renderer, 'UPCOMING u4')).toBe(1);
  });

  it('a failed append keeps the loaded items and the cursor position', async () => {
    fetchLiveSessionsMock
      .mockResolvedValueOnce({
        sessions: [upcomingSession('u1')],
        featured: null,
        cursor: 'cur-2',
      })
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({
        sessions: [upcomingSession('u2')],
        featured: null,
        cursor: null,
      });

    const renderer = await mount(<LiveShoppingHomeScreen />);
    const list = findDirectoryList(renderer);
    await act(async () => {
      list!.props.onEndReached();
    });

    // Loaded content survives the failed page; the shared end-of-window row
    // surfaces the retry (its copy comes from the screen's copy namespace,
    // and `t` here is the identity mock).
    expect(countText(renderer, 'UPCOMING u1')).toBe(1);
    const retry = renderer.root
      .findAll((n) => isHost(n, 'Pressable'))
      .find((n) => n.props.accessibilityLabel === 'pagination.retryMore');
    expect(retry).toBeTruthy();

    // Scrolling past a page that already failed must not re-issue it. On a
    // network blip that is a request loop running behind a list the user is
    // still reading, and it never succeeds until the user acts.
    const callsAfterFailure = fetchLiveSessionsMock.mock.calls.length;
    await act(async () => {
      findDirectoryList(renderer)!.props.onEndReached();
    });
    expect(fetchLiveSessionsMock).toHaveBeenCalledTimes(callsAfterFailure);

    // The footer's retry is the deliberate path back, and it re-issues the
    // cursor the window held.
    await act(async () => {
      retry!.props.onPress();
    });
    expect(fetchLiveSessionsMock).toHaveBeenLastCalledWith({
      cursor: 'cur-2',
      category: undefined,
      limit: 50,
    });
    expect(countText(renderer, 'UPCOMING u2')).toBe(1);
  });

  it('a category selection restarts pagination server-side — no cursor carried over', async () => {
    fetchLiveSessionsMock
      .mockResolvedValueOnce({
        sessions: [upcomingSession('u1', { category: 'Sneakers' }), upcomingSession('u2', { category: 'Watches' })],
        featured: null,
        cursor: 'cur-2',
      })
      .mockResolvedValueOnce({
        sessions: [upcomingSession('u3', { category: 'Sneakers' })],
        featured: null,
        cursor: null,
      });

    const renderer = await mount(<LiveShoppingHomeScreen />);

    const sneakersTab = renderer.root
      .findAll((n) => isHost(n, 'Pressable'))
      .find((n) => n.props.accessibilityLabel === 'Sneakers category');
    expect(sneakersTab).toBeTruthy();

    await act(async () => {
      sneakersTab!.props.onPress();
    });

    // The filtered request is a fresh first page — the old keyset cursor
    // (position inside the unfiltered ordering) is never replayed into a
    // different filter domain.
    expect(fetchLiveSessionsMock).toHaveBeenLastCalledWith({
      category: 'Sneakers',
      limit: 50,
    });
  });
});
