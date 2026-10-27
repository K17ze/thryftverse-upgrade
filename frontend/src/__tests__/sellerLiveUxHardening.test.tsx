import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * H-2 — Seller UX hardening (wave-33 audit P1s).
 *
 * Three contracts under test:
 *   1. End-stream confirm — the header "End" and the lot panel's all-done
 *      "End stream" both open the shared ConfirmationSheet owned by
 *      LiveStreamSellerScreen; `handleEndStream` fires only from the
 *      sheet's confirm action, never on the first tap.
 *   2. Host chat composer — LiveSellerLivePhase renders the shared
 *      LiveChatComposer on the 'canvas' surface and its send goes through
 *      the same useLiveChatComposer → sendStreamChatMessage path the
 *      viewer uses (POST /streaming/sessions/:id/chat; the backend marks
 *      host messages isSeller so viewers see the seller mark).
 *   3. "Go live" discoverability — LiveShoppingHomeScreen shows the
 *      header action only when the signed-in role can actually create a
 *      session (backend 403s non-seller/admin), and it navigates to the
 *      seller console.
 */

// ── Service boundary ─────────────────────────────────────────────────────
const sendStreamChatMessageMock = vi.fn<
  (id: string, msg: string) => Promise<{ success: boolean; message: LiveStreamChatMessage | null }>
>();
const fetchLiveSessionsMock = vi.fn<() => Promise<{ sessions: unknown[] }>>();

vi.mock('../services/liveShoppingApi', () => ({
  sendStreamChatMessage: (id: string, msg: string) => sendStreamChatMessageMock(id, msg),
  fetchLiveStreamMutedViewers: () => Promise.resolve({ ok: true, muted: [] }),
  moderateLiveStreamViewer: () => Promise.resolve({ ok: true }),
  fetchLiveSessions: () => fetchLiveSessionsMock(),
}));

vi.mock('../components/live/liveBroadcastApi', () => ({
  remindBroadcastSession: () => Promise.resolve(),
  unremindBroadcastSession: () => Promise.resolve(),
  persistLocalReminder: () => Promise.resolve(),
  LiveRemindersUnavailableError: class extends Error {},
}));

// ── Hooks boundary — the seller screen's state hooks are stubbed so the
//    test drives phases directly; the composer's leaf deps are mocked so
//    the REAL useLiveChatComposer send path is exercised below. ──
const handleEndStreamMock = vi.fn();
const hostSendStub = vi.fn();

let fakeBroadcast: Record<string, unknown> = {};
let fakeLotControls: Record<string, unknown> = {};

vi.mock('../hooks/livestream', () => ({
  useSellerListings: () => ({
    listings: [],
    listingsLoading: false,
    listingsError: null,
    selectedListings: [],
    selectedIds: new Set<string>(),
    toggleListing: () => {},
    loadListings: () => {},
  }),
  useSellerBroadcast: () => fakeBroadcast,
  useSellerLotControls: () => fakeLotControls,
  useLiveChatComposer: () => ({
    chatInput: 'hi',
    setChatInput: () => {},
    handleSendChat: hostSendStub,
  }),
}));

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

// ── i18n — keys returned verbatim so assertions pin the copy keys, not
//    the English strings. `t` must be a STABLE reference — the real
//    i18next t is stable, and screens memoise callbacks on it (a fresh t
//    per render re-fires effects forever). ──
const stableT = (key: string) => key;
// The catalogue exports are named here even though this suite never reads them:
// the seller lot panel renders a checkout window through the shared time formatter
// (utils/dateFormat → utils/readerLocale → src/i18n/i18n.ts), and that module
// builds its locale resources from EN_TRANSLATIONS and the locale patches at
// import time. An incomplete mock makes the whole suite fail to load.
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

// ── Navigation / store — role is mutable per test. ──
const navigateMock = vi.fn();
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: vi.fn(), navigate: navigateMock }),
  useRoute: () => ({ params: {} }),
}));

let currentRole: string | undefined = 'seller';
vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: unknown) => unknown) =>
    selector({ currentUser: { id: 'host-1', role: currentRole } }),
}));

// ── Theme — token-named palette covering both surfaces. ──
const themeColors = {
  textPrimary: '#000', textSecondary: '#444', textMuted: '#888',
  textInverse: '#fff', border: '#ddd', borderSubtle: '#eee', brand: '#06c',
  successText: '#080', warningText: '#a60', dangerText: '#c00',
  danger: '#c00', surface: '#fff', surfaceElevated: '#fff',
  overlay: 'rgba(0,0,0,0.4)', background: '#fff',
  scrimTextPrimary: '#fff', scrimTextSecondary: '#eee', scrimTextTertiary: '#ddd',
};
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: themeColors, isDark: false }),
}));

// ── Chrome mocks — the contract under test is wiring, not chrome. ──
vi.mock('../components/flagship', () => {
  const React = require('react');
  return {
    FlagshipScreen: (props: { children?: React.ReactNode; header?: React.ReactNode; stickyFooter?: React.ReactNode }) =>
      React.createElement('View', null, props.header, props.children, props.stickyFooter),
    FlagshipHeader: (props: { title?: string; rightAction?: React.ReactNode }) =>
      React.createElement('View', null,
        React.createElement('Text', null, props.title),
        props.rightAction ?? null),
    FlagshipState: (props: { title?: string }) =>
      React.createElement('View', null, React.createElement('Text', null, props.title)),
    SkeletonBlock: () => null,
    SkeletonTextLine: () => null,
  };
});
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props }, props.children)),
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
vi.mock('../components/live/BroadcastPreview', () => ({
  BroadcastPreview: () => null,
  LiveKitVideoSurface: () => null,
}));
vi.mock('../components/live/LiveBadge', () => ({ LiveBadge: () => null }));
vi.mock('../components/BottomSheet', () => {
  const React = require('react');
  return {
    // The sheet body renders inline when visible — the gate under test is
    // the wiring, not the sheet's motion/gesture engine.
    BottomSheet: (props: { visible?: boolean; children?: React.ReactNode }) =>
      props.visible ? React.createElement('View', null, props.children) : null,
  };
});
vi.mock('../components/ui/AppButton', () => {
  const React = require('react');
  return {
    AppButton: (props: { title?: string; onPress?: () => void; accessibilityLabel?: string }) =>
      React.createElement('Pressable', {
        onPress: props.onPress,
        accessibilityLabel: props.accessibilityLabel ?? props.title,
        accessibilityRole: 'button',
      }, props.title),
  };
});
vi.mock('../components/OfflineBanner', () => ({ OfflineBanner: () => null }));
vi.mock('../components/HorizontalRail', () => {
  const React = require('react');
  return {
    HorizontalRail: (props: { children?: React.ReactNode }) =>
      React.createElement('View', null, props.children),
  };
});
vi.mock('../components/commerce/detail', () => ({
  CommerceDetailUnavailableInline: () => null,
}));
vi.mock('../components/live/SessionCards', () => ({
  LiveSessionCard: () => null,
  UpcomingSessionRow: () => null,
  ReplaySessionCard: () => null,
  LIVE_CARD_WIDTH: 200,
  UPCOMING_THUMB_SIZE: 40,
}));
vi.mock('../components/livestream/LiveSellerSetupPhase', () => ({
  LiveSellerSetupPhase: () => null,
}));
vi.mock('../components/livestream/LiveSellerSummaryPhase', () => ({
  LiveSellerSummaryPhase: () => null,
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (v: number) => `£${v.toFixed(2)}` }),
}));

import { LiveStreamSellerScreen } from '../screens/LiveStreamSellerScreen';
import LiveShoppingHomeScreen from '../screens/LiveShoppingHomeScreen';
import { LiveChatComposer } from '../components/livestream/LiveChatComposer';
import { useLiveChatComposer } from '../hooks/livestream/useLiveChatComposer';
import type { LiveLotAggregate, LiveStreamChatMessage } from '../services/liveShoppingApi';

// ── Factories / harnesses ────────────────────────────────────────────────
function makeLotAggregate(overrides: Partial<LiveLotAggregate> = {}): LiveLotAggregate {
  return {
    id: 'lot-1',
    sessionId: 's1',
    listingId: 'listing-1',
    lotNumber: 1,
    position: 1,
    status: 'open',
    currency: 'GBP',
    startPriceMinor: 5000,
    reservePriceMinor: null,
    minIncrementMinor: 100,
    highBidMinor: 0,
    highBidderId: null,
    winnerId: null,
    orderId: null,
    version: 1,
    opensAt: null,
    closesAt: null,
    closedAt: null,
    extensionCount: 0,
    snapshot: null,
    ...overrides,
  };
}

function setLivePhase(overrides: Partial<Record<string, unknown>> = {}) {
  fakeBroadcast = {
    phase: 'live',
    session: { roomId: 's1', title: 'Show', status: 'live' },
    endingStream: false,
    endError: null,
    handleEndStream: handleEndStreamMock,
    liveKit: { state: 'idle', localVideoTrack: null },
    publishState: 'unavailable',
    publishError: null,
    viewerCount: 3,
    liveSeconds: 61,
    messages: [],
    lots: [],
    currentLotIndex: 0,
    settlementStatus: null,
    setSettlementStatus: () => {},
    ...overrides,
  };
  fakeLotControls = {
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
  };
}

async function renderSellerScreen() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<LiveStreamSellerScreen />);
  });
  return renderer;
}

// findAll matches both the AnimatedPressable composite and its rendered
// 'Pressable' host child — count host nodes only.
const findByLabel = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  renderer.root.findAll((n) =>
    n.type === ('Pressable' as never) && n.props?.accessibilityLabel === label);

const hasText = (renderer: TestRenderer.ReactTestRenderer, text: string) =>
  renderer.root.findAll((n) => n.type === ('Text' as never) && n.props?.children === text).length > 0;

beforeEach(() => {
  handleEndStreamMock.mockReset();
  hostSendStub.mockReset();
  toastShow.mockReset();
  navigateMock.mockReset();
  sendStreamChatMessageMock.mockReset().mockResolvedValue({ success: true, message: null });
  fetchLiveSessionsMock.mockReset().mockResolvedValue({ sessions: [] });
  currentRole = 'seller';
  setLivePhase();
});

// ── 1. End-stream confirmation ───────────────────────────────────────────
describe('End-stream confirm (H-2)', () => {
  it('header "End" opens the confirm sheet — the stream is not ended on the first tap', async () => {
    const renderer = await renderSellerScreen();

    expect(findByLabel(renderer, 'live.endStreamA11y')).toHaveLength(1);
    await act(async () => {
      findByLabel(renderer, 'live.endStreamA11y')[0].props.onPress();
    });

    // The destructive call has NOT fired — the shared sheet is asking.
    expect(handleEndStreamMock).not.toHaveBeenCalled();
    expect(hasText(renderer, 'endStream.confirmTitle')).toBe(true);
    expect(hasText(renderer, 'endStream.confirmBody')).toBe(true);
  });

  it('the sheet confirm action is the only path that ends the stream', async () => {
    const renderer = await renderSellerScreen();
    await act(async () => {
      findByLabel(renderer, 'live.endStreamA11y')[0].props.onPress();
    });
    await act(async () => {
      findByLabel(renderer, 'endStream.confirmAction')[0].props.onPress();
    });

    expect(handleEndStreamMock).toHaveBeenCalledTimes(1);
  });

  it('cancel keeps the broadcast live and closes the sheet', async () => {
    const renderer = await renderSellerScreen();
    await act(async () => {
      findByLabel(renderer, 'live.endStreamA11y')[0].props.onPress();
    });
    await act(async () => {
      findByLabel(renderer, 'endStream.cancelAction')[0].props.onPress();
    });

    expect(handleEndStreamMock).not.toHaveBeenCalled();
    expect(hasText(renderer, 'endStream.confirmTitle')).toBe(false);
  });

  it('the lot panel all-done "End stream" routes through the same sheet', async () => {
    fakeLotControls = { ...fakeLotControls, currentLot: makeLotAggregate({ status: 'sold' }), nextLot: null };
    const renderer = await renderSellerScreen();

    // Header End + the panel's all-done button resolve to different keys —
    // the panel's row carries 'lot.endStream' as both label and text.
    const panelEnd = renderer.root.findAll((n) =>
      n.type === ('Pressable' as never)
      && n.props?.accessibilityLabel === 'lot.endStream'
      && n.findAll((d) => d.type === ('Text' as never) && d.props?.children === 'lot.endStream').length > 0);
    expect(panelEnd).toHaveLength(1);
    await act(async () => {
      panelEnd[0].props.onPress();
    });

    expect(handleEndStreamMock).not.toHaveBeenCalled();
    expect(hasText(renderer, 'endStream.confirmTitle')).toBe(true);
    await act(async () => {
      findByLabel(renderer, 'endStream.confirmAction')[0].props.onPress();
    });
    expect(handleEndStreamMock).toHaveBeenCalledTimes(1);
  });
});

// ── 2. Host chat composer ────────────────────────────────────────────────
describe('Host chat composer (H-2)', () => {
  it('the live phase renders the shared composer on the canvas surface', async () => {
    const renderer = await renderSellerScreen();
    const input = renderer.root.findByType('TextInput' as never);
    expect(input.props.placeholder).toBe('chat.hostPlaceholder');
    // Canvas surface — the field reads on the screen canvas, not the dark
    // stage overlay.
    expect(input.props.placeholderTextColor).toBe(themeColors.textMuted);
    const sendHit = findByLabel(renderer, 'a11y.sendMessage');
    expect(sendHit).toHaveLength(1);
  });

  it('the composer send hits the same endpoint path the viewer uses', async () => {
    const renderer = await renderSellerScreen();
    await act(async () => {
      findByLabel(renderer, 'a11y.sendMessage')[0].props.onPress();
    });
    // The phase delegates to the useLiveChatComposer send — same hook,
    // same sendStreamChatMessage endpoint, isSeller marked server-side.
    expect(hostSendStub).toHaveBeenCalledTimes(1);
  });

  it('useLiveChatComposer posts via sendStreamChatMessage with the session id', async () => {
    let setInput!: (t: string) => void;
    let send!: () => Promise<void>;
    function Seeder() {
      const c = useLiveChatComposer('s1');
      setInput = c.setChatInput;
      send = c.handleSendChat;
      return null;
    }
    await act(async () => {
      TestRenderer.create(<Seeder />);
    });
    await act(async () => {
      setInput('welcome in');
    });
    await act(async () => {
      await send();
    });

    expect(sendStreamChatMessageMock).toHaveBeenCalledWith('s1', 'welcome in');
  });

  it('a failed send surfaces the error toast instead of silently dropping', async () => {
    sendStreamChatMessageMock.mockResolvedValue({ success: false, message: null });
    let setInput!: (t: string) => void;
    let send!: () => Promise<void>;
    function Seeder() {
      const c = useLiveChatComposer('s1');
      setInput = c.setChatInput;
      send = c.handleSendChat;
      return null;
    }
    await act(async () => {
      TestRenderer.create(<Seeder />);
    });
    await act(async () => {
      setInput('hi');
    });
    await act(async () => {
      await send();
    });

    expect(toastShow).toHaveBeenCalledWith('toast.couldNotSend', 'error');
  });

  /** Mounts the real composer hook and hands back its live state. */
  async function mountComposer(onHeldMessage?: (m: LiveStreamChatMessage) => void) {
    let hook!: { chatInput: string; setChatInput: (t: string) => void; handleSendChat: () => Promise<void> };
    function Seeder() {
      hook = useLiveChatComposer('s1', onHeldMessage);
      return null;
    }
    await act(async () => {
      TestRenderer.create(<Seeder />);
    });
    return {
      type: async (text: string) => {
        await act(async () => {
          hook.setChatInput(text);
        });
      },
      send: async () => {
        await act(async () => {
          await hook.handleSendChat();
        });
      },
      get input() {
        return hook.chatInput;
      },
    };
  }

  it('a message held for review is handed to the owner of the chat list', async () => {
    // The room never receives a held row, so the send response is the only
    // path back to the person who wrote it.
    const held: LiveStreamChatMessage = {
      id: 'msg-held',
      streamId: 's1',
      userId: 'viewer-1',
      userName: 'viewer-1',
      message: 'pay by bank transfer',
      timestamp: '2026-10-24T10:00:00.000Z',
      type: 'message',
      moderationState: 'quarantined',
    };
    sendStreamChatMessageMock.mockResolvedValue({ success: true, message: held });
    const onHeldMessage = vi.fn();
    const composer = await mountComposer(onHeldMessage);

    await composer.type('pay by bank transfer');
    await composer.send();

    expect(onHeldMessage).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'msg-held', moderationState: 'quarantined' }),
    );
    // The row was stored — an error toast here would be the wrong truth.
    expect(toastShow).not.toHaveBeenCalled();
  });

  it('an ordinary send is left to the room subscription', async () => {
    sendStreamChatMessageMock.mockResolvedValue({
      success: true,
      message: {
        id: 'msg-ok', streamId: 's1', userId: 'viewer-1', userName: 'viewer-1',
        message: 'hello', timestamp: '2026-10-24T10:00:00.000Z', type: 'message',
      },
    });
    const onHeldMessage = vi.fn();
    const composer = await mountComposer(onHeldMessage);

    await composer.type('hello');
    await composer.send();

    expect(onHeldMessage).not.toHaveBeenCalled();
    expect(composer.input).toBe('');
  });

  it('a send the backend refused puts the typed text back in the composer', async () => {
    sendStreamChatMessageMock.mockResolvedValue({ success: false, message: null });
    const composer = await mountComposer();

    await composer.type('pay by bank transfer');
    await composer.send();

    expect(composer.input).toBe('pay by bank transfer');
    expect(toastShow).toHaveBeenCalledWith('toast.couldNotSend', 'error');
  });

  it('the scrim surface keeps the dark-stage palette by default', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <LiveChatComposer value="" onChangeText={() => {}} onSend={() => {}} />,
      );
    });
    const input = renderer.root.findByType('TextInput' as never);
    expect(input.props.placeholderTextColor).toBe(themeColors.scrimTextSecondary);
  });
});

// ── 3. "Go live" discoverability ─────────────────────────────────────────
describe('Go live affordance (H-2)', () => {
  async function renderHome() {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<LiveShoppingHomeScreen />);
    });
    return renderer;
  }

  it('a seller sees the header action and it opens the seller console', async () => {
    const renderer = await renderHome();
    const goLive = findByLabel(renderer, 'header.goLiveA11y');
    expect(goLive).toHaveLength(1);
    await act(async () => {
      goLive[0].props.onPress();
    });
    expect(navigateMock).toHaveBeenCalledWith('LiveStreamSeller', { sessionId: undefined });
  });

  it('a non-seller never sees the action — the backend would 403 anyway', async () => {
    currentRole = 'user';
    const renderer = await renderHome();
    expect(findByLabel(renderer, 'header.goLiveA11y')).toHaveLength(0);
  });

  it('admins can go live (backend allows admin alongside seller)', async () => {
    currentRole = 'admin';
    const renderer = await renderHome();
    expect(findByLabel(renderer, 'header.goLiveA11y')).toHaveLength(1);
  });
});
