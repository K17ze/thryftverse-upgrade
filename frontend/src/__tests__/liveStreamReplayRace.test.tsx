import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * S20-07 — LiveStreamReplayScreen stale-response guard.
 *
 * The primary replay fetch is epoch-guarded: a response from a superseded
 * session must never overwrite state, and a playback retry must refetch the
 * recording URL through the API path (signed URLs expire — remounting the
 * same URL replays the failure forever).
 *
 * Both tests FAIL on the pre-fix screen: the old load applied whichever
 * fetch resolved last regardless of session, and retry only bumped
 * `playbackAttempt` — remounting the same expired URL.
 */

// ── Service boundary ─────────────────────────────────────────────────────
const fetchSessionReplayMock = vi.fn<(id: string) => Promise<unknown>>();
const fetchPastStreamsMock = vi.fn<() => Promise<unknown[]>>();
const fetchSessionLotsMock = vi.fn<(id: string) => Promise<unknown>>();

vi.mock('../services/liveShoppingApi', () => ({
  fetchSessionReplay: (id: string) => fetchSessionReplayMock(id),
  fetchPastStreams: () => fetchPastStreamsMock(),
  fetchSessionLots: (id: string) => fetchSessionLotsMock(id),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (value: number) => `£${value.toFixed(2)}`,
    currencySymbol: '£',
  }),
}));

// The shared setup mock exposes only `default`; the replay screen imports
// the named `Image` for the player's pre-play poster — which the clip
// chapter now renders (the session fixtures carry no thumbnail).
vi.mock('expo-image', () => {
  const React = require('react');
  const Image = React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
    React.createElement('Image', { ref, ...props }));
  return { default: Image, Image };
});

vi.mock('../analytics', () => ({
  track: vi.fn(),
  identifyUser: vi.fn(),
  resetIdentity: vi.fn(),
}));

// ── Navigation — the screen is route-driven; sessionId is mutable so a
//    test can simulate pushing a different replay onto the stack. ──
let routeSessionId = 'session-a';

vi.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: { sessionId: routeSessionId } }),
  useNavigation: () => ({
    goBack: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    navigate: vi.fn(),
  }),
}));

// ── Player boundary — capture the source the stage is actually given, and
//    expose the statusChange listener so a test can fail playback. ──
let lastPlayerSource: { uri: string } | null = null;
let statusListener: ((event: { status?: string; error?: unknown }) => void) | null = null;

vi.mock('expo-video', () => {
  const React = require('react');
  return {
    useVideoPlayer: (source: { uri: string }) => {
      lastPlayerSource = source;
      return {
        muted: false,
        loop: false,
        addListener: (_name: string, cb: (e: { status?: string }) => void) => {
          statusListener = cb;
          return { remove: () => { statusListener = null; } };
        },
      };
    },
    VideoView: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('VideoView', { ref, ...props })),
  };
});

// ── Chrome mocks — keep the render shallow; the contract under test is
//    which recording URL reaches the player, not the chrome. ──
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

vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props })),
  };
});

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => {
  const React = require('react');
  return {
    CachedImage: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('CachedImage', { ref, ...props })),
  };
});
vi.mock('../components/HorizontalRail', () => {
  const React = require('react');
  return {
    HorizontalRail: (props: { children?: React.ReactNode }) =>
      React.createElement('View', null, props.children),
  };
});
vi.mock('../components/live/SessionCards', () => {
  const React = require('react');
  return {
    ReplaySessionCard: () => null,
    // Observable stand-in: the lot's id, its clip state, and whether it is
    // the chapter on the stage — the contract under test is which lots the
    // section states and which one is pressable, not the card's chrome.
    ReplayLotCard: ({
      lot,
      playing,
      onPress,
    }: {
      lot: { id: string; clipEgressStatus?: string | null; clipUrl?: string | null };
      playing: boolean;
      onPress?: () => void;
    }) =>
      React.createElement(
        'Pressable',
        {
          testID: `lot-card-${lot.id}`,
          disabled: !onPress,
          onPress,
          accessibilityState: { selected: playing },
        },
        `LOT ${lot.id} ${lot.clipEgressStatus ?? 'none'}${playing ? ' playing' : ''}`,
      ),
  };
});
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#000',
      textSecondary: '#111',
      textMuted: '#222',
      scrimTextPrimary: '#fff',
      scrimTextSecondary: '#eee',
      scrimTextTertiary: '#ddd',
      border: '#333',
    },
  }),
}));
import { LiveStreamReplayScreen } from '../screens/LiveStreamReplayScreen';
import type { LiveSessionReplay } from '../services/liveShoppingApi';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const makeReplay = (sessionId: string, recordingUrl: string): LiveSessionReplay => ({
  sessionId,
  title: `Replay ${sessionId}`,
  hostUserId: 'host-1',
  hostUsername: 'host',
  hostAvatarUrl: null,
  hostVerified: false,
  status: 'ended',
  startedAt: '2026-09-20T10:00:00.000Z',
  endedAt: '2026-09-20T11:00:00.000Z',
  thumbnailUrl: null,
  recordingUrl,
  recordingEnabled: true,
  isDemo: false,
});

async function mount() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<LiveStreamReplayScreen />);
  });
  return renderer;
}

beforeEach(() => {
  fetchSessionReplayMock.mockReset();
  fetchPastStreamsMock.mockReset().mockResolvedValue([]);
  fetchSessionLotsMock.mockReset().mockResolvedValue({ lots: [] });
  lastPlayerSource = null;
  statusListener = null;
  routeSessionId = 'session-a';
});

describe('LiveStreamReplayScreen — S20-07 stale-response guard', () => {
  it('a late response from a superseded session never reaches the player', async () => {
    const replayA = deferred<LiveSessionReplay>();
    const replayB = deferred<LiveSessionReplay>();
    fetchSessionReplayMock.mockImplementation((id: string) =>
      id === 'session-a' ? replayA.promise : replayB.promise);

    const renderer = await mount();
    expect(fetchSessionReplayMock).toHaveBeenCalledWith('session-a');

    // Push a different replay — the new session's fetch starts while A's
    // is still in flight.
    routeSessionId = 'session-b';
    await act(async () => {
      renderer.update(<LiveStreamReplayScreen />);
    });
    expect(fetchSessionReplayMock).toHaveBeenCalledWith('session-b');

    // B resolves first — its recording reaches the player.
    await act(async () => {
      replayB.resolve(makeReplay('session-b', 'https://cdn.example/b.m3u8'));
      await Promise.resolve();
    });
    expect(lastPlayerSource?.uri).toBe('https://cdn.example/b.m3u8');

    // A resolves LATE — stale, must be dropped, never overwriting B.
    await act(async () => {
      replayA.resolve(makeReplay('session-a', 'https://cdn.example/a.mp4'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(lastPlayerSource?.uri).toBe('https://cdn.example/b.m3u8');
  });

  it('playback retry refetches a fresh recording URL instead of remounting the expired one', async () => {
    fetchSessionReplayMock.mockResolvedValue(
      makeReplay('session-a', 'https://cdn.example/expired.mp4'));

    const renderer = await mount();
    expect(lastPlayerSource?.uri).toBe('https://cdn.example/expired.mp4');
    expect(fetchSessionReplayMock).toHaveBeenCalledTimes(1);

    // Signed URL expired → the player reports a playback error.
    await act(async () => {
      statusListener?.({ status: 'error' });
    });

    // The next fetch returns the same session with a FRESH signed URL.
    fetchSessionReplayMock.mockResolvedValue(
      makeReplay('session-a', 'https://cdn.example/fresh.mp4'));

    const retry = renderer.root.findAll(
      (node) => node.props.accessibilityLabel === 'playbackError.retry' && typeof node.props.onPress === 'function',
    );
    expect(retry.length).toBeGreaterThan(0);
    await act(async () => {
      await retry[0].props.onPress();
    });

    expect(fetchSessionReplayMock).toHaveBeenCalledTimes(2);
    expect(lastPlayerSource?.uri).toBe('https://cdn.example/fresh.mp4');
    // The retry re-reads the lots too — a lot clip's URL ages like the
    // session recording's.
    expect(fetchSessionLotsMock).toHaveBeenCalledTimes(2);
  });
});

// ── Lots from this stream — the per-lot clip egress surfacing ─────────────

/** Collect every rendered string — the i18n boundary returns keys. */
function collectedText(node: unknown): string[] {
  if (node == null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(collectedText);
  const entry = node as { children?: unknown };
  return collectedText(entry.children);
}

const makeLot = (overrides: Record<string, unknown> = {}) => ({
  id: 'lot-1',
  sessionId: 'session-a',
  listingId: 'listing-1',
  lotNumber: 1,
  position: 0,
  status: 'sold',
  currency: 'GBP',
  startPriceMinor: 10_000,
  reservePriceMinor: null,
  minIncrementMinor: 100,
  buyNowPriceMinor: null,
  highBidMinor: 4_200,
  highBidderId: null,
  winnerId: null,
  orderId: null,
  version: 1,
  opensAt: '2026-09-20T10:05:00.000Z',
  closesAt: '2026-09-20T10:06:00.000Z',
  closedAt: '2026-09-20T10:06:00.000Z',
  extensionCount: 0,
  snapshot: {
    lotId: 'lot-1',
    listingId: 'listing-1',
    sellerId: 'host-1',
    title: 'Vintage chore jacket',
    description: null,
    condition: null,
    category: null,
    brand: null,
    size: null,
    priceGbp: 100,
    imageUrl: 'https://img.example/lot-1.jpg',
    images: [],
  },
  clipEgressStatus: 'ended',
  clipUrl: 'https://cdn.example/clips/lot-1.mp4',
  ...overrides,
});

describe('LiveStreamReplayScreen — lots from this stream', () => {
  it('lists the session lots with their clip states — only a confirmed clip is pressable', async () => {
    fetchSessionReplayMock.mockResolvedValue(
      makeReplay('session-a', 'https://cdn.example/a.mp4'),
    );
    fetchSessionLotsMock.mockResolvedValue({
      lots: [
        makeLot(),
        makeLot({ id: 'lot-2', lotNumber: 2, status: 'open', clipEgressStatus: 'recording', clipUrl: null }),
        makeLot({ id: 'lot-3', lotNumber: 3, status: 'passed', clipEgressStatus: 'failed', clipUrl: null }),
        makeLot({ id: 'lot-4', lotNumber: 4, status: 'scheduled', clipEgressStatus: 'none', clipUrl: null }),
      ],
    });

    const renderer = await mount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    // The section is on the replay surface.
    expect(collectedText(renderer.toJSON())).toContain('lots.title');
    expect(fetchSessionLotsMock).toHaveBeenCalledWith('session-a');

    // Four lot cards; only the webhook-confirmed clip is pressable — the
    // pending, failed and no-egress lots state their condition, never a
    // dead player.
    const cards = renderer.root.findAll(
      (node) => String(node.props.testID ?? '').startsWith('lot-card-'),
    );
    expect(cards.length).toBe(4);
    const pressable = cards.filter(
      (card) => typeof card.props.onPress === 'function' && !card.props.disabled,
    );
    expect(pressable.length).toBe(1);
    expect(pressable[0].props.testID).toBe('lot-card-lot-1');
    // The clip states are stated on the cards.
    const text = collectedText(renderer.toJSON());
    expect(text.some((line) => line.includes('LOT lot-2 recording'))).toBe(true);
    expect(text.some((line) => line.includes('LOT lot-3 failed'))).toBe(true);
    expect(text.some((line) => line.includes('LOT lot-4 none'))).toBe(true);
  });

  it('tapping a confirmed-clip lot plays its clip on the stage; back returns to the full show', async () => {
    fetchSessionReplayMock.mockResolvedValue(
      makeReplay('session-a', 'https://cdn.example/a.mp4'),
    );
    fetchSessionLotsMock.mockResolvedValue({ lots: [makeLot()] });

    const renderer = await mount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    // The full show is on the stage first.
    expect(lastPlayerSource?.uri).toBe('https://cdn.example/a.mp4');

    const card = renderer.root.findAll(
      (node) => node.props.testID === 'lot-card-lot-1',
    )[0];
    await act(async () => {
      await card.props.onPress();
    });

    // The stage switched to the lot's confirmed clip — the same player
    // grammar as the full show, never a second stacked surface.
    expect(lastPlayerSource?.uri).toBe('https://cdn.example/clips/lot-1.mp4');
    // The card reads as the selected chapter.
    const selectedCard = renderer.root.findAll(
      (node) => node.props.testID === 'lot-card-lot-1' && node.props.accessibilityState?.selected === true,
    );
    expect(selectedCard.length).toBe(1);
    // The chapter escape is on screen (host element — findAll also visits
    // the composite node carrying the same props).
    const back = renderer.root.findAll(
      (node) =>
        String(node.type) === 'Pressable' &&
        node.props.accessibilityLabel === 'lots.backToFullShow',
    );
    expect(back.length).toBe(1);

    await act(async () => {
      await back[0].props.onPress();
    });
    expect(lastPlayerSource?.uri).toBe('https://cdn.example/a.mp4');
  });

  it('a failed lots read omits the section without erroring the replay', async () => {
    fetchSessionReplayMock.mockResolvedValue(
      makeReplay('session-a', 'https://cdn.example/a.mp4'),
    );
    fetchSessionLotsMock.mockRejectedValue(new Error('401'));

    const renderer = await mount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    // The replay itself is the primary content — the secondary section
    // omits itself on failure (same rule as the more-replays rail).
    expect(lastPlayerSource?.uri).toBe('https://cdn.example/a.mp4');
    const cards = renderer.root.findAll(
      (node) => String(node.props.testID ?? '').startsWith('lot-card-'),
    );
    expect(cards.length).toBe(0);
    expect(collectedText(renderer.toJSON())).not.toContain('lots.title');
  });
});
