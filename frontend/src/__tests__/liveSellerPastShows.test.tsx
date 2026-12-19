import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * Wave 74 — persisted post-stream summaries + show history.
 *
 * Contracts under test:
 *   1. LiveSellerSummaryPhase renders the persisted record's facts
 *      fail-closed: the tracked peak replaces the end-time viewer line
 *      (one viewer line, the stronger fact), lots-shown renders only when
 *      evidenced, the clips line only when clips were requested AND at
 *      least one is ready (a just-ended show whose clips still render
 *      shows no line rather than "0/3"), and a null stat never becomes a
 *      fabricated zero.
 *   2. The re-opened (identity) path carries the show's title + end date
 *      in the header and drops the 'Stream ended' state-label repeat.
 *   3. LivePastShowsSheet reads the host-scoped history on mount and
 *      states loading / empty / error + retry honestly — never a fake
 *      empty.
 *   4. Screen wiring: the just-ended summary is upgraded by the persisted
 *      record (and falls back to the ephemeral end-event numbers when the
 *      read fails — the honest fallback); the setup header action opens
 *      the history sheet; a row re-opens that show's summary in view mode
 *      and Done returns to the console.
 *
 * Same mock-harness grammar as sellerLiveUxHardening.test.tsx: the hook
 * boundary is stubbed, i18n returns keys verbatim (assertions pin copy
 * keys, not English strings), and the chrome components are minimal
 * real-element mocks.
 */

// ── Service boundary ─────────────────────────────────────────────────────
const fetchSummariesMock = vi.fn<
  (opts?: { sessionId?: string; limit?: number }) => Promise<unknown[]>
>();

vi.mock('../services/liveBroadcastApi', () => ({
  fetchHostSessionSummaries: (opts?: { sessionId?: string; limit?: number }) =>
    fetchSummariesMock(opts),
}));

// ── Hooks boundary — the screen's state hooks are stubbed so the tests
// drive phases directly. ──
let fakeBroadcast: Record<string, unknown> = {};

vi.mock('../hooks/livestream', () => ({
  useSellerListings: () => ({
    listings: [],
    listingsLoading: false,
    listingsError: null,
    selectedListings: [],
    selectedIds: [] as string[],
    toggleListing: () => {},
    loadListings: () => {},
  }),
  useSellerBroadcast: () => fakeBroadcast,
  useSellerLotControls: () => ({
    currentLot: null,
    nextLot: null,
    remainingLots: 0,
    lotActionPending: false,
    settlePending: false,
    handleOpenLot: () => {},
    handleCloseLot: () => {},
    handleCancelLot: () => {},
    handleNextLot: () => {},
    handleSettleLot: () => {},
  }),
}));

// The setup phase is replaced by a functional stub that renders the
// past-shows action — the screen wiring under test is action → sheet →
// select → view-mode summary; the real setup phase's chrome (camera
// preview, listing picker) is not this suite's subject.
vi.mock('../components/livestream/LiveSellerSetupPhase', () => {
  const R = require('react');
  return {
    LiveSellerSetupPhase: (props: { onViewPastShows?: () => void }) =>
      R.createElement(
        'Pressable',
        {
          testID: 'setup-past-shows-action',
          onPress: props.onViewPastShows,
          accessibilityRole: 'button',
          accessibilityLabel: 'past.title',
        },
        'past.title',
      ),
  };
});

vi.mock('../components/livestream/LiveSellerLivePhase', () => ({ LiveSellerLivePhase: () => null }));
vi.mock('../components/livestream/LiveSellerLotPanel', () => ({ LiveSellerLotPanel: () => null }));
vi.mock('../components/livestream/LiveSellerQueueSheet', () => ({ LiveSellerQueueSheet: () => null }));
vi.mock('../components/ConfirmationSheet', () => ({ ConfirmationSheet: () => null }));

vi.mock('../hooks/useSignupWall', () => ({
  useSignupWall: () => ({ requireAuth: () => true }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {}, medium: () => {}, heavy: () => {},
    success: () => {}, error: () => {}, warning: () => {}, selection: () => {},
    tap: () => {},
  }),
}));
const toastShow = vi.fn();
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: toastShow }),
}));

// ── i18n — keys returned verbatim so assertions pin the copy keys. `t`
// is a STABLE reference (the real i18next t is stable). The catalogue
// exports are named here because utils/dateFormat → utils/readerLocale →
// src/i18n/i18n.ts builds its locale resources from them at import time
// (same note as sellerLiveUxHardening.test.tsx). ──
const stableT = (key: string) => key;
vi.mock('../i18n', () => ({
  t: (key: string) => key,
  EN_TRANSLATIONS: {},
  ES_TRANSLATION_PATCH: {},
  FR_TRANSLATION_PATCH: {},
  DE_TRANSLATION_PATCH: {},
  maintainedOverridesFor: () => ({}),
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: stableT }),
}));

// ── Navigation / store ──
const navigateMock = vi.fn();
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: vi.fn(), navigate: navigateMock }),
  useRoute: () => ({ params: {} }),
}));

vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: unknown) => unknown) =>
    selector({ currentUser: { id: 'host-1', role: 'seller' } }),
}));

// ── Theme ──
const themeColors = {
  textPrimary: '#000', textSecondary: '#444', textMuted: '#888',
  textInverse: '#fff', border: '#ddd', borderSubtle: '#eee', brand: '#06c',
  successText: '#080', warningText: '#a60', dangerText: '#c00',
  danger: '#c00', surface: '#fff', surfaceElevated: '#fff', surfaceAlt: '#f5f5f5',
  overlay: 'rgba(0,0,0,0.4)', background: '#fff',
  scrimTextPrimary: '#fff', scrimTextSecondary: '#eee', scrimTextTertiary: '#ddd',
};
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: themeColors, isDark: false }),
}));

// ── Chrome mocks — minimal real-element stand-ins. FlagshipHeader renders
// title + subtitle + rightAction; FlagshipMetricLine renders label and
// value as distinct Text nodes so the tests can pin them. ──
vi.mock('../components/flagship', () => {
  const R = require('react');
  return {
    FlagshipScreen: (props: { children?: React.ReactNode; header?: React.ReactNode }) =>
      R.createElement('View', null, props.header, props.children),
    FlagshipHeader: (props: { title?: string; subtitle?: string; rightAction?: React.ReactNode }) =>
      R.createElement(
        'View',
        null,
        R.createElement('Text', null, props.title),
        props.subtitle != null ? R.createElement('Text', null, props.subtitle) : null,
        props.rightAction ?? null,
      ),
    FlagshipMetricLine: (props: { label?: string; value?: string }) =>
      R.createElement(
        'View',
        null,
        R.createElement('Text', null, props.label),
        R.createElement('Text', null, props.value),
      ),
    FlagshipState: (props: { title?: string }) =>
      R.createElement('View', null, R.createElement('Text', null, props.title)),
    SkeletonBlock: () => null,
    SkeletonTextLine: () => null,
  };
});
vi.mock('../components/AnimatedPressable', () => {
  const R = require('react');
  return {
    AnimatedPressable: R.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      R.createElement('Pressable', { ref, ...props }, props.children as React.ReactNode)),
  };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/live/BroadcastPreview', () => ({
  BroadcastPreview: () => null,
  LiveKitVideoSurface: () => null,
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    currencySymbol: '£',
    formatFromFiat: (v: number) => `£${v.toFixed(2)}`,
  }),
}));

import { LiveSellerSummaryPhase } from '../components/livestream/LiveSellerSummaryPhase';
import { LivePastShowsSheet } from '../components/livestream/LivePastShowsSheet';
import { LiveStreamSellerScreen } from '../screens/LiveStreamSellerScreen';
import { formatShortDate } from '../utils/dateFormat';
import type { HostSessionSummary } from '../services/liveBroadcastApi';

// ── Factories ───────────────────────────────────────────────────────────
function makeSummary(overrides: Partial<HostSessionSummary> = {}): HostSessionSummary {
  return {
    sessionId: 'sess-1',
    title: 'My first show',
    endedAt: '2026-12-19T20:00:00.000Z',
    viewerCountAtEnd: 17,
    peakViewers: 42,
    lotsShown: 5,
    lotsSold: 3,
    gmvMinor: 42000,
    clipsRequested: 3,
    clipsEnded: 2,
    clipsFailed: 1,
    ...overrides,
  };
}

const hasText = (renderer: TestRenderer.ReactTestRenderer, text: string) =>
  renderer.root.findAll((n) => n.type === ('Text' as never) && n.props?.children === text).length > 0;

// The sheet's meta line joins date · sold · money into one string — the
// assertion pins the copy key inside it, not an exact node.
const hasTextContaining = (renderer: TestRenderer.ReactTestRenderer, fragment: string) =>
  renderer.root.findAll(
    (n) =>
      n.type === ('Text' as never)
      && typeof n.props?.children === 'string'
      && (n.props.children as string).includes(fragment),
  ).length > 0;

const findByLabel = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  renderer.root.findAll((n) =>
    n.type === ('Pressable' as never) && n.props?.accessibilityLabel === label);

async function mount(element: React.ReactElement) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(element);
  });
  return renderer;
}

beforeEach(() => {
  fetchSummariesMock.mockReset();
  navigateMock.mockReset();
  toastShow.mockReset();
});

// ── 1. Summary phase — record-backed, fail-closed ──────────────────────
describe('LiveSellerSummaryPhase record backing', () => {
  it('the tracked peak replaces the end-time viewer line — one viewer line, the stronger fact', async () => {
    const renderer = await mount(
      <LiveSellerSummaryPhase
        viewerCount={17}
        lotsSold={3}
        totalSalesMinor={42000}
        peakViewers={42}
        lotsShown={5}
        clips={{ requested: 3, ended: 2 }}
        onDone={() => {}}
        onBack={() => {}}
      />,
    );

    expect(hasText(renderer, 'summary.peakViewers')).toBe(true);
    expect(hasText(renderer, '42')).toBe(true);
    // The end-time count does not sit beside the peak — no label-everything
    // restatement of the same fact.
    expect(hasText(renderer, 'summary.viewers')).toBe(false);
    expect(hasText(renderer, 'summary.lotsShown')).toBe(true);
    expect(hasText(renderer, 'summary.lotsSold')).toBe(true);
    expect(hasText(renderer, '3')).toBe(true);
    expect(hasText(renderer, 'summary.totalSales')).toBe(true);
    expect(hasText(renderer, '£420.00')).toBe(true);
    expect(hasText(renderer, 'summary.clipsReady')).toBe(true);
    expect(hasText(renderer, '2/3')).toBe(true);
    // Just-ended path: the state label stays (no identity).
    expect(hasText(renderer, 'summary.title')).toBe(true);
  });

  it('fail-closed: a null peak renders no peak line; clips still recording render no clips line', async () => {
    const renderer = await mount(
      <LiveSellerSummaryPhase
        viewerCount={17}
        lotsSold={null}
        totalSalesMinor={null}
        peakViewers={null}
        lotsShown={null}
        clips={{ requested: 3, ended: 0 }}
        onDone={() => {}}
        onBack={() => {}}
      />,
    );

    // No peak evidence → the end-time line stands in its place.
    expect(hasText(renderer, 'summary.viewers')).toBe(true);
    expect(hasText(renderer, 'summary.peakViewers')).toBe(false);
    // No evidenced stats → no rows, never a fabricated zero.
    expect(hasText(renderer, 'summary.lotsShown')).toBe(false);
    expect(hasText(renderer, 'summary.lotsSold')).toBe(false);
    expect(hasText(renderer, 'summary.totalSales')).toBe(false);
    // Clips requested but none ready yet (still rendering) → no line,
    // not "0/3".
    expect(hasText(renderer, 'summary.clipsReady')).toBe(false);
  });

  it('the re-opened path carries the show identity in the header and drops the state-label repeat', async () => {
    const summary = makeSummary();
    const renderer = await mount(
      <LiveSellerSummaryPhase
        viewerCount={summary.viewerCountAtEnd}
        lotsSold={summary.lotsSold}
        totalSalesMinor={summary.gmvMinor}
        peakViewers={summary.peakViewers}
        lotsShown={summary.lotsShown}
        clips={{ requested: summary.clipsRequested, ended: summary.clipsEnded }}
        identity={{ title: summary.title, endedAt: summary.endedAt }}
        onDone={() => {}}
        onBack={() => {}}
      />,
    );

    // Header: the show's title + when it ended — not 'Stream ended' twice.
    expect(hasText(renderer, summary.title)).toBe(true);
    expect(hasText(renderer, formatShortDate(summary.endedAt))).toBe(true);
    // The body's state-label repeat is gone — the ledger leads.
    expect(hasText(renderer, 'summary.title')).toBe(false);
    expect(hasText(renderer, 'summary.peakViewers')).toBe(true);
  });
});

// ── 2. Past-shows sheet — honest states ─────────────────────────────────
describe('LivePastShowsSheet', () => {
  it('reads the host-scoped history on mount and renders rows that select a show', async () => {
    const summary = makeSummary({ gmvMinor: 0 });
    fetchSummariesMock.mockResolvedValue([summary]);

    // A capture box, not a `let` — TS narrows captured locals across the
    // callback boundary to their initializer's type.
    const selection: { value: HostSessionSummary | null } = { value: null };
    const renderer = await mount(
      <LivePastShowsSheet onDismiss={() => {}} onSelect={(s) => { selection.value = s; }} />,
    );

    expect(fetchSummariesMock).toHaveBeenCalledWith({ limit: 30 });
    expect(hasText(renderer, summary.title)).toBe(true);
    // The money line appears only when the show moved something — a £0
    // show reads date + sold, not a fabricated "£0.00".
    expect(hasTextContaining(renderer, 'past.soldCount')).toBe(true);
    expect(hasTextContaining(renderer, '£0.00')).toBe(false);
    const rows = findByLabel(renderer, 'past.rowA11y');
    expect(rows).toHaveLength(1);
    await act(async () => {
      rows[0].props.onPress();
    });
    expect(selection.value?.sessionId).toBe(summary.sessionId);
  });

  it('an empty history is a quiet two-line message, not a fake empty', async () => {
    fetchSummariesMock.mockResolvedValue([]);
    const renderer = await mount(
      <LivePastShowsSheet onDismiss={() => {}} onSelect={() => {}} />,
    );

    expect(hasText(renderer, 'past.emptyTitle')).toBe(true);
    expect(hasText(renderer, 'past.emptySubtitle')).toBe(true);
    expect(findByLabel(renderer, 'past.rowA11y')).toHaveLength(0);
  });

  it('a failed read states the error with retry — never an empty list pretending success', async () => {
    fetchSummariesMock.mockRejectedValueOnce(new Error('network'));
    const summary = makeSummary();
    fetchSummariesMock.mockResolvedValueOnce([summary]);

    const renderer = await mount(
      <LivePastShowsSheet onDismiss={() => {}} onSelect={() => {}} />,
    );

    expect(hasText(renderer, 'past.loadFailedTitle')).toBe(true);
    expect(hasText(renderer, 'past.emptyTitle')).toBe(false);
    const retry = findByLabel(renderer, 'setup.retry');
    expect(retry).toHaveLength(1);
    await act(async () => {
      retry[0].props.onPress();
    });
    // The retry re-reads and the real rows land.
    expect(fetchSummariesMock).toHaveBeenCalledTimes(2);
    expect(hasText(renderer, summary.title)).toBe(true);
    expect(hasText(renderer, 'past.loadFailedTitle')).toBe(false);
  });
});

// ── 3. Screen wiring ────────────────────────────────────────────────────
function setSetupPhase() {
  fakeBroadcast = {
    phase: 'setup',
    session: null,
    sessionId: null,
    viewerCount: 0,
    lotsSold: 0,
    totalSalesMinor: 0,
    handleGoLive: () => {},
    goingLive: false,
    handleScheduleShow: () => Promise.resolve(true),
    scheduling: false,
    setupError: null,
    setSetupError: () => {},
  };
}

function setSummaryPhase(overrides: Record<string, unknown> = {}) {
  fakeBroadcast = {
    phase: 'summary',
    session: { roomId: 'sess-end', title: 'Show', status: 'ended' },
    sessionId: 'sess-end',
    viewerCount: 17,
    lotsSold: 2,
    totalSalesMinor: 20000,
    handleGoLive: () => {},
    goingLive: false,
    handleScheduleShow: () => Promise.resolve(true),
    scheduling: false,
    setupError: null,
    setSetupError: () => {},
    ...overrides,
  };
}

describe('seller screen wiring', () => {
  it('the just-ended summary is upgraded by the persisted record', async () => {
    setSummaryPhase();
    const record = makeSummary({ sessionId: 'sess-end' });
    fetchSummariesMock.mockResolvedValue([record]);

    const renderer = await mount(<LiveStreamSellerScreen />);
    // Let the record read land.
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchSummariesMock).toHaveBeenCalledWith({ sessionId: 'sess-end' });
    // The record's peak stands in for the ephemeral end-time count.
    expect(hasText(renderer, 'summary.peakViewers')).toBe(true);
    expect(hasText(renderer, '42')).toBe(true);
    expect(hasText(renderer, 'summary.viewers')).toBe(false);
    // The record's sold/GMV replace the ephemeral tally.
    expect(hasText(renderer, '£420.00')).toBe(true);
    expect(hasText(renderer, 'summary.lotsShown')).toBe(true);
  });

  it('a second show never inherits the first show\'s record', async () => {
    setSummaryPhase({ sessionId: 'sess-1' });
    const record1 = makeSummary({ sessionId: 'sess-1', peakViewers: 42 });
    fetchSummariesMock.mockResolvedValue([record1]);

    const renderer = await mount(<LiveStreamSellerScreen />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(hasText(renderer, '42')).toBe(true);

    // A second show ends on the same console — no record for it (yet).
    setSummaryPhase({
      sessionId: 'sess-2',
      viewerCount: 5,
      lotsSold: 1,
      totalSalesMinor: 5000,
    });
    fetchSummariesMock.mockResolvedValue([]);
    await act(async () => {
      renderer.update(<LiveStreamSellerScreen />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    // The first show's record must not leak into the second show's
    // summary — the ephemeral numbers for sess-2 stand until its own
    // record lands.
    expect(hasText(renderer, '42')).toBe(false);
    expect(hasText(renderer, 'summary.peakViewers')).toBe(false);
    expect(hasText(renderer, 'summary.viewers')).toBe(true);
    expect(hasText(renderer, '5')).toBe(true);
    expect(hasText(renderer, '£50.00')).toBe(true);
  });

  it('a failed record read keeps the ephemeral end-event numbers — the honest fallback', async () => {
    setSummaryPhase();
    fetchSummariesMock.mockRejectedValue(new Error('network'));

    const renderer = await mount(<LiveStreamSellerScreen />);
    await act(async () => {
      await Promise.resolve();
    });

    // No record → the ephemeral numbers stand; no fabricated peak line.
    expect(hasText(renderer, 'summary.viewers')).toBe(true);
    expect(hasText(renderer, '17')).toBe(true);
    expect(hasText(renderer, 'summary.peakViewers')).toBe(false);
    expect(hasText(renderer, '£200.00')).toBe(true);
  });

  it('Past shows → sheet → row re-opens the show summary in view mode; Done returns to the console', async () => {
    setSetupPhase();
    const summary = makeSummary({ sessionId: 'sess-past' });
    fetchSummariesMock.mockResolvedValue([summary]);

    const renderer = await mount(<LiveStreamSellerScreen />);

    // The setup console carries the past-shows action.
    const action = findByLabel(renderer, 'past.title');
    expect(action).toHaveLength(1);
    await act(async () => {
      action[0].props.onPress();
    });

    // The sheet is open and read the history.
    expect(fetchSummariesMock).toHaveBeenCalledWith({ limit: 30 });
    const rows = findByLabel(renderer, 'past.rowA11y');
    expect(rows).toHaveLength(1);
    await act(async () => {
      rows[0].props.onPress();
    });

    // View mode: the show's identity leads, Done returns to the console.
    expect(hasText(renderer, summary.title)).toBe(true);
    expect(hasText(renderer, formatShortDate(summary.endedAt))).toBe(true);
    expect(hasText(renderer, 'summary.peakViewers')).toBe(true);
    const done = findByLabel(renderer, 'summary.done');
    expect(done).toHaveLength(1);
    await act(async () => {
      done[0].props.onPress();
    });

    // Back on the setup console — the action is there again.
    expect(findByLabel(renderer, 'past.title')).toHaveLength(1);
    expect(hasText(renderer, 'summary.peakViewers')).toBe(false);
  });

  it('dismissing the sheet closes it without leaving the console', async () => {
    setSetupPhase();
    fetchSummariesMock.mockResolvedValue([]);

    const renderer = await mount(<LiveStreamSellerScreen />);
    const action = findByLabel(renderer, 'past.title');
    await act(async () => {
      action[0].props.onPress();
    });
    expect(hasText(renderer, 'past.emptyTitle')).toBe(true);

    const overlay = findByLabel(renderer, 'past.closeA11y');
    expect(overlay).toHaveLength(1);
    await act(async () => {
      overlay[0].props.onPress();
    });
    expect(hasText(renderer, 'past.emptyTitle')).toBe(false);
    expect(findByLabel(renderer, 'past.title')).toHaveLength(1);
  });
});