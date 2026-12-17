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
const buyNowDuringStreamMock = vi.hoisted(() => vi.fn());
const settleLotMock = vi.hoisted(() => vi.fn());
vi.mock('../services/liveShoppingApi', () => ({
  placeStreamBid: (...args: unknown[]) => placeStreamBidMock(...args),
  checkBidStatus: (...args: unknown[]) => checkBidStatusMock(...args),
  lookupBidOutcome: (...args: unknown[]) => lookupBidOutcomeMock(...args),
  buyNowDuringStream: (...args: unknown[]) => buyNowDuringStreamMock(...args),
  settleLot: (...args: unknown[]) => settleLotMock(...args),
}));

// ── Hook leaf dependencies ───────────────────────────────────────────────
const navigateMock = vi.hoisted(() => vi.fn());
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: navigateMock, goBack: vi.fn() }),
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
import { ApiRequestError } from '../lib/apiClient';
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
  maxBid: null,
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
  buyNowDuringStreamMock.mockReset();
  settleLotMock.mockReset();
  showToastMock.mockReset();
  navigateMock.mockReset();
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
    // The same key rode the wire — the server dedupes on it. A plain bid
    // carries no ceiling: the fifth argument is absent, not a fabricated
    // zero (the wire's ceiling field is omitted entirely).
    expect(placeStreamBidMock).toHaveBeenCalledWith(
      'sess-1',
      'lot-1',
      42,
      (observedAtPostTime as unknown as LiveBidAttempt).clientBidId,
      undefined,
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
      // The attempt's persisted ceiling rides the recovery identity —
      // null on a plain attempt, the armed max on a ceiling attempt.
      maxBid: null,
    });
  });
});

// ── Buy-now unknown outcome (§37.7 discipline on the money mutation) ─────
// A lost buy-now response is ambiguous — the purchase may have committed.
// The contract: a warning-state pin with the "Check result" path, never an
// error toast (the old couldNotPurchase lie) and never a success; the
// retry resolves through the engine's idempotent replay on the SAME lot.
describe('buy-now unknown outcome', () => {
  it('a lost buy-now response pins the unknown outcome — no error toast, no success', async () => {
    buyNowDuringStreamMock.mockRejectedValue(new Error('socket hangup'));

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBuyNow();
    });

    // The pin carries the mutation and the lot it was created for.
    expect(api.current!.purchaseCheck).toEqual({ action: 'buy_now', lotId: 'lot-1' });
    expect(api.current!.purchaseCheckPending).toBe(false);
    // Neither direction fabricated: no failure claim, no completion claim.
    expect(showToastMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('the retry resolves the committed order through the same-lot replay', async () => {
    buyNowDuringStreamMock
      .mockRejectedValueOnce(new Error('socket hangup'))
      .mockResolvedValueOnce({
        success: true,
        lot: { status: 'sold', orderId: 'ord-9' },
        orderId: 'ord-9',
        reservationId: 'rsv-1',
      });

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBuyNow();
    });
    expect(api.current!.purchaseCheck).toEqual({ action: 'buy_now', lotId: 'lot-1' });

    await act(async () => {
      await api.current!.handleCheckPurchaseStatus();
    });

    // The retry hit the SAME endpoint with the SAME lot identity — the
    // engine's replay (winner_id + order_id anchored on the lot) resolves
    // the committed order instead of creating a second one.
    expect(buyNowDuringStreamMock).toHaveBeenCalledTimes(2);
    expect(buyNowDuringStreamMock.mock.calls[1]).toEqual(['sess-1', 'lot-1']);
    expect(navigateMock).toHaveBeenCalledWith('Checkout', { orderId: 'ord-9', reservationId: 'rsv-1' });
    // Resolved — the notice clears and the lot keeps the order link.
    expect(api.current!.purchaseCheck).toBeNull();
    expect(api.current!.purchaseCheckPending).toBe(false);
  });

  it('a deterministic server refusal keeps its honest error and pins nothing', async () => {
    // The service returns the parsed 409 reason for terminal refusals —
    // only the ambiguous (network-class) window becomes unknown.
    buyNowDuringStreamMock.mockResolvedValue({
      success: false,
      lot: null,
      orderId: null,
      reservationId: null,
      error: 'This lot has already been sold',
    });

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBuyNow();
    });

    expect(showToastMock).toHaveBeenCalledWith('This lot has already been sold', 'error');
    expect(api.current!.purchaseCheck).toBeNull();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('a further transport failure on the check keeps the notice — the outcome stays unknown', async () => {
    buyNowDuringStreamMock
      .mockRejectedValueOnce(new Error('socket hangup'))
      .mockRejectedValueOnce(new Error('still down'));

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBuyNow();
    });

    await act(async () => {
      await api.current!.handleCheckPurchaseStatus();
    });

    // Still unknown — the check remains offered; nothing is fabricated.
    expect(api.current!.purchaseCheck).toEqual({ action: 'buy_now', lotId: 'lot-1' });
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it('dismissing the notice clears it without fabricating an outcome', async () => {
    buyNowDuringStreamMock.mockRejectedValue(new Error('socket hangup'));

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBuyNow();
    });

    await act(async () => {
      api.current!.dismissPurchaseCheck();
    });

    expect(api.current!.purchaseCheck).toBeNull();
    expect(showToastMock).not.toHaveBeenCalled();
  });
});

// ── Settle unknown outcome — the same discipline on the settlement call ──
describe('settle unknown outcome', () => {
  it('a lost settle response pins the unknown outcome — the order may exist', async () => {
    settleLotMock.mockRejectedValue(new Error('socket hangup'));

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleCompleteCheckout();
    });

    expect(api.current!.purchaseCheck).toEqual({ action: 'settle', lotId: 'lot-1' });
    expect(showToastMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('a server refusal (409) on settle is a terminal error, not an unknown outcome', async () => {
    settleLotMock.mockRejectedValue(
      new ApiRequestError("Lot cannot be settled from status 'passed'", 409),
    );

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleCompleteCheckout();
    });

    // The server answered — the honest error stands; no unknown state.
    expect(api.current!.purchaseCheck).toBeNull();
    expect(showToastMock).toHaveBeenCalledWith(
      "Lot cannot be settled from status 'passed'",
      'error',
    );
  });

  it('the settle retry resolves the committed order through the lot.order_id replay', async () => {
    settleLotMock
      .mockRejectedValueOnce(new Error('socket hangup'))
      .mockResolvedValueOnce({
        orderId: 'ord-7',
        reservationId: 'rsv-2',
        reservationStatus: 'active',
        reservationExpiresAt: '2026-12-16T12:00:00.000Z',
        status: 'order_created',
      });

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleCompleteCheckout();
    });
    expect(api.current!.purchaseCheck).toEqual({ action: 'settle', lotId: 'lot-1' });

    await act(async () => {
      await api.current!.handleCheckPurchaseStatus();
    });

    expect(settleLotMock).toHaveBeenCalledTimes(2);
    expect(settleLotMock.mock.calls[1]).toEqual(['sess-1', 'lot-1']);
    expect(navigateMock).toHaveBeenCalledWith('Checkout', { orderId: 'ord-7', reservationId: 'rsv-2' });
    expect(api.current!.purchaseCheck).toBeNull();
  });

  it('a terminal refusal on the settle retry clears the notice with the honest error', async () => {
    settleLotMock
      .mockRejectedValueOnce(new Error('socket hangup'))
      .mockRejectedValueOnce(new ApiRequestError('Lot has no winner to settle against', 409));

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleCompleteCheckout();
    });

    await act(async () => {
      await api.current!.handleCheckPurchaseStatus();
    });

    expect(api.current!.purchaseCheck).toBeNull();
    expect(showToastMock).toHaveBeenCalledWith('Lot has no winner to settle against', 'error');
  });
});
