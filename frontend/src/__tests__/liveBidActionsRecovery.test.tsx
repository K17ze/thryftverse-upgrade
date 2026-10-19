/**
 * T1 / R2 — useLiveBidActions: the attempt identity is allocated and
 * persisted BEFORE the POST, and every recovery path — mount effect,
 * "Check result", remount — converges on that identity rather than the
 * lot currently on screen.
 *
 * liveBidAttemptStore runs for real (in-memory MMKV) so "remount" is a
 * genuine unmount + remount against durable state; the liveShoppingApi
 * boundary is mocked so the wire identity can be asserted.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── Service boundary — the wire is asserted, not executed ────────────────
const placeStreamBidMock = vi.hoisted(() => vi.fn());
const checkBidStatusMock = vi.hoisted(() => vi.fn());
const lookupBidOutcomeMock = vi.hoisted(() => vi.fn());
vi.mock('../services/liveShoppingApi', () => ({
  placeStreamBid: (...args: unknown[]) => placeStreamBidMock(...args),
  checkBidStatus: (...args: unknown[]) => checkBidStatusMock(...args),
  lookupBidOutcome: (...args: unknown[]) => lookupBidOutcomeMock(...args),
  buyNowDuringStream: vi.fn(),
  settleLot: vi.fn(),
}));

// ── Hook leaf dependencies ───────────────────────────────────────────────
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
  useFocusEffect: () => {},
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {}, medium: () => {}, heavy: () => {},
    selection: () => {}, success: () => {}, error: () => {}, warning: () => {},
  }),
}));
const showToastMock = vi.hoisted(() => vi.fn());
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: showToastMock }),
}));
vi.mock('../hooks/useSignupWall', () => ({
  useSignupWall: () => ({ requireAuth: () => true }),
}));
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});
vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: unknown) => unknown) =>
    selector({ currentUser: { id: 'u-1' }, isAuthenticated: true }),
}));
// The setup-level analytics mock only exports store-facing methods — the
// hook calls `track` for bid telemetry.
vi.mock('../analytics', () => ({ track: vi.fn() }));

import { useLiveBidActions } from '../hooks/livestream/useLiveBidActions';
import {
  clearAllLiveBidAttempts,
  getLiveBidAttempt,
  saveLiveBidAttempt,
  type LiveBidAttempt,
} from '../services/liveBidAttemptStore';
import type { LiveLot } from '../services/liveShoppingApi';

// ── Probe — exposes the hook's return + lets the test rotate the lot ─────
type Api = ReturnType<typeof useLiveBidActions>;

const liveLot = (lotId: string): LiveLot => ({
  id: `listing-${lotId}`,
  listingId: `listing-${lotId}`,
  lotId,
  title: `Lot ${lotId}`,
  imageUri: '',
  startingPrice: 10,
  currentPrice: 10,
  bidCount: 0,
  status: 'active',
});

function Probe({
  sessionId,
  initialLot,
  api,
  lotCtl,
}: {
  sessionId: string;
  initialLot: LiveLot | null;
  api: { current: Api | null };
  lotCtl?: { current: ((lot: LiveLot | null) => void) | null };
}) {
  const [currentLot, setCurrentLot] = useState<LiveLot | null>(initialLot);
  if (lotCtl) lotCtl.current = setCurrentLot;
  api.current = useLiveBidActions({
    sessionId,
    currentLot,
    setCurrentLot,
    closeBidSheet: () => {},
  });
  return null;
}

const mountProbe = async (
  api: { current: Api | null },
  opts: { lot?: LiveLot | null; sessionId?: string; lotCtl?: { current: ((l: LiveLot | null) => void) | null } } = {},
) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <Probe
        sessionId={opts.sessionId ?? 'sess-1'}
        initialLot={opts.lot ?? liveLot('lot-1')}
        api={api}
        lotCtl={opts.lotCtl}
      />,
    );
  });
  return renderer;
};

const attemptRecord = (over: Partial<LiveBidAttempt> = {}): LiveBidAttempt => ({
  clientBidId: 'bid-1',
  userId: 'u-1',
  sessionId: 'sess-1',
  lotId: 'lot-1',
  amount: 42,
  state: 'unknown',
  failureCode: null,
  requestStartedAt: new Date(Date.now() - 60_000).toISOString(),
  lastCheckedAt: null,
  dismissed: false,
  ...over,
});

beforeEach(() => {
  clearAllLiveBidAttempts();
  placeStreamBidMock.mockReset();
  checkBidStatusMock.mockReset();
  lookupBidOutcomeMock.mockReset();
  showToastMock.mockReset();
});

describe('handleBid — the attempt identity precedes the POST', () => {
  it('persists { userId, sessionId, lotId, amount, clientBidId } before the wire call', async () => {
    // Read the durable store from INSIDE the POST — the record must already
    // exist (state 'sending') when the request goes out, otherwise a lost
    // response is unrecoverable.
    let observedAtPostTime: LiveBidAttempt | null = null;
    placeStreamBidMock.mockImplementation(
      (_s: string, _l: string, _a: number, clientBidId: string) => {
        observedAtPostTime = getLiveBidAttempt(clientBidId);
        return Promise.resolve({ success: true, lot: null, bid: null, clientBidId });
      },
    );

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42);
    });

    expect(observedAtPostTime).toMatchObject({
      userId: 'u-1',
      sessionId: 'sess-1',
      lotId: 'lot-1',
      amount: 42,
      state: 'sending',
    });
    // The same key rode the wire — the server dedupes on it.
    expect(placeStreamBidMock).toHaveBeenCalledWith(
      'sess-1',
      'lot-1',
      42,
      (observedAtPostTime as unknown as LiveBidAttempt).clientBidId,
    );
  });

  it('marks the attempt unknown on a lost response — never resolved, never dropped', async () => {
    placeStreamBidMock.mockRejectedValue(new Error('response lost'));

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42);
    });

    expect(api.current!.bidOutcome).toBe('unknown');
    const stored = getLiveBidAttempt(placeStreamBidMock.mock.calls[0][3] as string);
    expect(stored?.state).toBe('unknown');
    expect(stored?.lotId).toBe('lot-1');
  });
});

describe('remount recovery — the persisted attempt is the identity', () => {
  it('a lost bid resurfaces on remount and resolves via the read-only lookup', async () => {
    // Simulate "the app died with the response lost": the durable record
    // is all that survives.
    saveLiveBidAttempt(attemptRecord());
    lookupBidOutcomeMock.mockResolvedValue({ status: 'accepted', lot: liveLot('lot-1') });

    const api: { current: Api | null } = { current: null };
    await mountProbe(api, { lot: liveLot('lot-9') }); // lot rolled over meanwhile

    // Recovery used the ATTEMPT's lot — not the lot now on screen.
    expect(lookupBidOutcomeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess-1',
        lotId: 'lot-1',
        amount: 42,
        clientBidId: 'bid-1',
      }),
    );
    expect(api.current!.bidOutcome).toBe('accepted');
    expect(getLiveBidAttempt('bid-1')?.state).toBe('accepted');
  });

  it('an unresolved attempt stays honestly unknown with the check-result path intact', async () => {
    saveLiveBidAttempt(attemptRecord());
    lookupBidOutcomeMock.mockResolvedValue({ status: 'unknown', lot: null });

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);

    expect(api.current!.bidOutcome).toBe('unknown');
    // The record remains recoverable — never fabricated into an outcome.
    expect(getLiveBidAttempt('bid-1')?.state).toBe('unknown');
  });

  it('a dismissed attempt is not resurfaced on remount', async () => {
    saveLiveBidAttempt(attemptRecord({ dismissed: true }));

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);

    expect(lookupBidOutcomeMock).not.toHaveBeenCalled();
    expect(api.current!.bidOutcome).toBe('idle');
  });
});

describe('check result — recovery ignores the displayed lot', () => {
  it('re-issues the SAME key on the attempt lot after the pin rotates', async () => {
    placeStreamBidMock.mockRejectedValue(new Error('response lost'));
    checkBidStatusMock.mockResolvedValue({ status: 'accepted', lot: liveLot('lot-1') });
    const lotCtl: { current: ((l: LiveLot | null) => void) | null } = { current: null };

    const api: { current: Api | null } = { current: null };
    await mountProbe(api, { lotCtl });

    // The bid was placed on lot-1 and its response was lost.
    await act(async () => {
      await api.current!.handleBid(42);
    });
    const clientBidId = placeStreamBidMock.mock.calls[0][3] as string;

    // The host has since pinned lot-9 — the displayed lot rotated.
    await act(async () => {
      lotCtl.current!(liveLot('lot-9'));
    });

    await act(async () => {
      await api.current!.handleCheckBidStatus();
    });

    // Recovery re-issues the attempt identity: same key, ORIGINAL lot.
    // The server can reject a mismatched replay instead of silently
    // bidding lot-9.
    expect(checkBidStatusMock).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      lotId: 'lot-1',
      amount: 42,
      clientBidId,
    });
  });
});
