/**
 * GAP-TRADE-CONFIRM-OUTCOME-CLASSIFICATION-THREE-ENDINGS-01
 *
 * Committing a co-own order can end three different ways, and the screen had two branches:
 *
 *   1. The command was queued — it never left the device and the client will replay it with the
 *      same idempotency key. Nothing is unknown yet, and nothing has been declined.
 *   2. The answer was lost — the transport dropped, a 5xx arrived without an answer, or the server
 *      said this key is still committing. An order may already be live, so it must be reconciled
 *      against the server's own record before anything is claimed about it.
 *   3. The command was declined — a refusal is answered with its own reason and retried changed.
 *
 * `parsedError.isNetworkError` reports the transport, not the outcome, so a 502 that followed a
 * committed order was reported as a failure with the gateway's own prose and never reconciled, and a
 * queued order was looked up (finding nothing) and told "Order was not placed". Both are §11
 * violations on a money surface.
 *
 * The transport is mocked here; `parseApiError` and `isMutationOutcomeUnknown` are the real ones,
 * because the whole point of the fix is that this screen asks the boundary instead of guessing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const harness = vi.hoisted(() => {
  return {
    place: vi.fn(),
    lookup: vi.fn(),
    cancelReservation: vi.fn(),
    show: vi.fn(),
    navigate: vi.fn(),
    isOffline: false,
  };
});

// Nothing about the error boundary is mocked here. `parseApiError` decides from
// `error instanceof ApiRequestError`, so a stand-in class would parse as a plain Error with no
// status, and the screen would take the unknown branch for every fixture — a test that passes for
// the wrong reason.
import { ApiRequestError } from '../lib/apiClient';

vi.mock('../services/marketApi', () => ({
  placeCoOwnOrder: (...args: unknown[]) => harness.place(...args),
  lookupCoOwnOrderByIdempotencyKey: (...args: unknown[]) => harness.lookup(...args),
  cancelCoOwnOrderReservation: (...args: unknown[]) => harness.cancelReservation(...args),
  fetchCoOwnAssetById: vi.fn(async () => null),
}));

vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: harness.show }) }));
vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: harness.isOffline, isConnected: !harness.isOffline, connectionType: 'wifi' }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ heavy: vi.fn(), medium: vi.fn(), light: vi.fn(), success: vi.fn() }) }));
vi.mock('../hooks/useBiometricGate', () => ({ useBiometricGate: () => ({ isAvailable: false, authenticate: vi.fn(async () => true), error: null }) }));
vi.mock('../hooks/useBreakpoint', () => ({ useBreakpoint: () => ({ isVeryCompact: false, isCompact: false, width: 390 }) }));
vi.mock('../platform/screenCapture', () => ({ useScreenCaptureProtection: () => {} }));
vi.mock('../platform/server', () => ({ useInvalidateCoOwnAsset: () => vi.fn() }));
vi.mock('../analytics/track', () => ({ track: vi.fn() }));
vi.mock('../store/useStore', () => ({ useStore: (select: (state: unknown) => unknown) => select({ currentUser: { id: 'reader' } }) }));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#ffffff', surface: '#f5f5f5', surfaceAlt: '#eeeeee', card: '#ffffff',
      textPrimary: '#000000', textSecondary: '#555555', textMuted: '#888888', textInverse: '#ffffff',
      border: '#dddddd', borderSubtle: '#eeeeee', brand: '#111111', brandSubtle: '#eeeeee',
      coownUp: '#1c7c4a', coownDown: '#a32020',
      success: '#1c7c4a', successSubtle: '#e8f4ee', warning: '#8a5a00',
      warningSubtle: '#fff6e5', warningBorder: '#e6c48a', warningText: '#8a5a00',
      danger: '#a32020', dangerSubtle: '#fbeaea', info: '#1c5f7c', infoSubtle: '#eaf3f7',
    },
    spacing: { sm: 8, md: 12, lg: 16, xl: 24 },
  }),
}));

vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children }: { children?: React.ReactNode }) => React.createElement('View', null, children),
  FlagshipHeader: () => React.createElement('View', null),
}));
vi.mock('../components/coown', () => ({
  CoOwnTradeReceipt: () => React.createElement('View', null),
  CoOwnStickyActionDock: ({ children }: { children?: React.ReactNode }) => React.createElement('View', null, children),
  CoOwnRiskDisclosure: () => React.createElement('View', null),
}));
vi.mock('../components/ui/AppButton', () => ({ AppButton: () => React.createElement('View', null) }));
vi.mock('../components/ui/HoldToSubmitButton', () => ({
  HoldToSubmitButton: (props: Record<string, unknown>) => React.createElement('HoldToSubmit', props),
}));

import TradeConfirmScreen from '../screens/TradeConfirmScreen';

const ASSET_ID = 'asset_01';

function renderConfirmation(): TestRenderer.ReactTestRenderer {
  const expiresAt = new Date(Date.now() + 120000).toISOString();
  const navigation = { navigate: harness.navigate, goBack: vi.fn() };
  const route = {
    params: {
      assetId: ASSET_ID, assetTitle: 'Archive Row', side: 'buy', quantity: 5, totalValue: 30, fee: 0.3,
      netValue: 30.3, orderMode: 'market', ticketOrderType: 'protected_instant', backendOrderType: 'protected_market',
      limitPriceGbp: 11, protectionPriceGbp: 11, averageFillPriceGbp: 10, worstPriceGbp: 11,
      estimatedFilledUnits: 3, estimatedRemainingUnits: 2, reservationId: 'res_01',
      reservationExpiresAt: expiresAt, previewValidUntil: expiresAt, maxReserved1ze: 41.267, feeRate: 0.01,
      ticketDuration: 'GFD',
    },
  };
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      React.createElement(TradeConfirmScreen, {
        navigation: navigation as never,
        route: route as never,
      }),
    );
  });
  return renderer;
}

async function submit(renderer: TestRenderer.ReactTestRenderer): Promise<void> {
  const [control] = renderer.root.findAll((node) => String(node.type) === 'HoldToSubmit');
  await act(async () => {
    await (control.props.onSubmit as () => Promise<void>)();
  });
}

function shownText(): string {
  return harness.show.mock.calls.map((call) => String(call[0] ?? '')).join('\n');
}

beforeEach(() => {
  harness.place.mockReset();
  harness.lookup.mockReset();
  harness.cancelReservation.mockReset();
  harness.show.mockReset();
  harness.navigate.mockReset();
  harness.isOffline = false;
});

describe('what the trade confirm screen does when an order attempt does not answer', () => {
  it('reconciles a 5xx instead of reporting the gateway as the order result', async () => {
    // The order transaction may already have committed; the answer is what was lost. Before the fix
    // this branch showed the gateway's own sentence and never asked the server what happened.
    harness.place.mockRejectedValueOnce(new ApiRequestError('Bad gateway', 502));
    // The repaired co-own lookup answers 'processing' for an invisible order — the order POST
    // commits its command and its order in one transaction behind the asset lock, so absence is
    // never proof. A screen that still received 'safe_to_retry' must refuse to claim the order
    // was not placed (a fresh-key retry could commit a second order beside a still-committing
    // one) and state the unknown instead.
    harness.lookup.mockResolvedValueOnce({ status: 'safe_to_retry' });

    const renderer = renderConfirmation();
    await submit(renderer);

    expect(harness.lookup, 'a 5xx at the money boundary is not reconciled').toHaveBeenCalledTimes(1);
    // The key is the screen's own per-attempt value; what matters is that the same key the order was
    // sent with is the key the lookup asks about.
    expect(harness.lookup).toHaveBeenCalledWith(ASSET_ID, expect.any(String));
    expect(shownText()).not.toContain('Bad gateway');
    expect(shownText()).toContain('Result not confirmed');
    expect(shownText()).not.toContain('Order was not placed');
    expect(harness.navigate).toHaveBeenCalledWith('CoOwnOrderHistory', {
      idempotencyKey: expect.any(String),
      assetId: ASSET_ID,
    });
    act(() => renderer.unmount());
  });

  it('reconciles a 409 that says the same command is still committing', async () => {
    // "Not yet" is not "no". Answering it as a refusal spends the key and invites a second order
    // beside a transaction that is still landing.
    harness.place.mockRejectedValueOnce(
      new ApiRequestError('IDEMPOTENCY_IN_PROGRESS: this command is still committing', 409),
    );
    harness.lookup.mockResolvedValueOnce({
      status: 'acknowledged',
      order: { id: 771, status: 'open' },
    });

    const renderer = renderConfirmation();
    await submit(renderer);

    expect(harness.lookup, 'an in-progress 409 is answered as a refusal').toHaveBeenCalledTimes(1);
    expect(shownText()).not.toContain('IDEMPOTENCY_IN_PROGRESS');
    // The server's own record is mirrored, and the reader is taken to it.
    expect(shownText()).toContain('Resting order placed');
    expect(harness.navigate).toHaveBeenCalledWith('CoOwnOrderHistory', { orderId: '771', assetId: ASSET_ID });
    act(() => renderer.unmount());
  });

  it('names a queued order as saved for submission and asks the server nothing', async () => {
    // Nothing left the device, so a lookup would find no record and read as "not placed" — a claim
    // about an order the queue has not sent yet. The key and the reservation are kept.
    const queuedMessage = 'You are offline. This action was saved and will be submitted automatically when you reconnect.';
    harness.place.mockRejectedValueOnce(
      new ApiRequestError(queuedMessage, undefined, { code: 'OFFLINE_WRITE_QUEUED', status: 'queued' }),
    );
    harness.isOffline = true;

    const renderer = renderConfirmation();
    await submit(renderer);

    expect(harness.lookup, 'a queued write has nothing to look up yet').not.toHaveBeenCalled();
    expect(shownText()).toContain('will be submitted automatically');
    expect(shownText()).not.toContain('Order was not placed');
    expect(harness.show.mock.calls[0]?.[1]).toBe('info');
    act(() => renderer.unmount());
  });

  it('answers a declined command with its own reason and asks for no reconciliation', async () => {
    harness.place.mockRejectedValueOnce(new ApiRequestError('Not enough units are reserved', 400));

    const renderer = renderConfirmation();
    await submit(renderer);

    expect(harness.lookup, 'a refusal is reconciled as if its outcome were unknown').not.toHaveBeenCalled();
    expect(shownText()).toContain('Not enough units are reserved');
    expect(harness.show.mock.calls[0]?.[1]).toBe('error');
    act(() => renderer.unmount());
  });

  it('says the result is unconfirmed, not that the engine is down, when the lookup cannot answer', async () => {
    // The lookup failing tells the screen nothing about the order. The honest move is to state that
    // the result is unconfirmed and hand the reader the ledger where it will appear.
    harness.place.mockRejectedValueOnce(new ApiRequestError('Network request failed', undefined));
    harness.lookup.mockRejectedValueOnce(new Error('lookup unavailable'));

    const renderer = renderConfirmation();
    await submit(renderer);

    expect(harness.lookup).toHaveBeenCalledTimes(1);
    expect(shownText()).toContain('Result not confirmed');
    expect(shownText()).not.toContain('Trading engine unavailable');
    expect(harness.show.mock.calls[0]?.[1]).toBe('info');
    expect(harness.navigate).toHaveBeenCalledWith('CoOwnOrderHistory', {
      idempotencyKey: expect.any(String),
      assetId: ASSET_ID,
    });
    act(() => renderer.unmount());
  });
});
