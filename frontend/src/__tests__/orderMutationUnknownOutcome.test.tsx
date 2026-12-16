/**
 * Order-lifecycle mutation outcomes — the unknown-outcome discipline (§37.7)
 * on the four money-adjacent order mutations:
 *
 *   1. cancel (POST /orders/:orderId/cancel) — status-guarded, so a replay of
 *      a committed cancel 409s; the read-back, not a toast, states the truth.
 *   2. confirm-receipt / deliver (POST /orders/:orderId/deliver) — releases
 *      escrowed money; idempotent server-side (alreadyCompleted no-op).
 *   3. dispatch-extension respond — locks the order FOR UPDATE and reads the
 *      extension only while 'pending', so a replay 404s rather than
 *      duplicating the response.
 *   4. return-case transitions (hooks/useReturnCaseActions) — some gates move
 *      money (a remedy acceptance queues a refund execution); the routes are
 *      status-guarded, so the case re-read resolves the ambiguity.
 *
 * The contract under test, per mutation:
 *   - UNKNOWN (no status / 408 / >=500 / transport / offline): a pending
 *     interim state — never an error toast (it invites a re-tap and
 *     misreports a possibly-committed mutation as failed) and never a success
 *     (no evidence yet). The mutation's natural read-back — the order detail
 *     refresh / the case re-read — is what converges to the real status.
 *   - Terminal refusal (4xx with the server's own wording): the honest error
 *     path is kept unchanged.
 *   - The cancel 409 special case: a refusal can state the goal is already
 *     reached; the order read confirms it and no error is invented.
 *
 * The error ladder (parseApiError / isMutationOutcomeUnknown) runs against the
 * production code, not a stand-in — the same discipline
 * useConversationCommerce.test.ts applies to the offer money path.
 */

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── commerceApi — the mutations and the reads they converge through ─────────

const getOrderMock = vi.hoisted(() => vi.fn());
const getOrderParcelEventsMock = vi.hoisted(() => vi.fn());
const getOrderAuthenticationMock = vi.hoisted(() => vi.fn());
const getOrderLedgerMock = vi.hoisted(() => vi.fn());
const cancelOrderMock = vi.hoisted(() => vi.fn());
const deliverOrderMock = vi.hoisted(() => vi.fn());
const respondDispatchExtensionMock = vi.hoisted(() => vi.fn());

vi.mock('../services/commerceApi', () => ({
  getOrder: getOrderMock,
  getOrderParcelEvents: getOrderParcelEventsMock,
  getOrderAuthentication: getOrderAuthenticationMock,
  getOrderLedger: getOrderLedgerMock,
  cancelOrder: cancelOrderMock,
  deliverOrder: deliverOrderMock,
  respondDispatchExtension: respondDispatchExtensionMock,
}));

vi.mock('../services/reviewApi', () => ({
  getOrderReview: vi.fn().mockResolvedValue(null),
}));

// ── returnsApi — the return-case transitions ─────────────────────────────────

const respondToReturnCaseMock = vi.hoisted(() => vi.fn());
const acceptReturnRemedyMock = vi.hoisted(() => vi.fn());

vi.mock('../services/returnsApi', () => ({
  acceptReturnRemedy: acceptReturnRemedyMock,
  appealReturnCase: vi.fn(),
  confirmReturnReceipt: vi.fn(),
  provideReturnShipment: vi.fn(),
  proposeReturnRemedy: vi.fn(),
  recordReturnInspection: vi.fn(),
  rejectReturnRemedy: vi.fn(),
  removeReturnCaseEvidence: vi.fn(),
  respondToReturnCase: respondToReturnCaseMock,
  requestReturnCaseEvidence: vi.fn(),
  submitReturnEvidence: vi.fn(),
  withdrawReturnCase: vi.fn(),
}));

// ── Surroundings ─────────────────────────────────────────────────────────────

const invalidateMock = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: invalidateMock }),
}));

vi.mock('@react-navigation/native', () => ({
  useFocusEffect: () => undefined,
  useNavigation: () => ({}),
}));

const refreshListingsMock = vi.hoisted(() => vi.fn());
vi.mock('../context/BackendDataContext', () => ({
  useBackendData: () => ({ refreshListings: refreshListingsMock }),
}));

const connectivityMock = vi.hoisted(() => ({ isOffline: false }));
vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => connectivityMock,
}));

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (k: string) => k }),
}));

const showMock = vi.hoisted(() => vi.fn());
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: showMock }),
}));

vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (state: unknown) => unknown) =>
    selector({ loadSupportTicketsForOrderFromApi: vi.fn() });
  return { useStore };
});

vi.mock('../platform/realtime/useRealtimeEvent', () => ({
  useRealtimeEvent: () => undefined,
}));

// The real error ladder — the refusal-vs-unknown classification runs against
// production code. Only its Sentry boundary is stubbed, the same way
// useConversationCommerce.test.ts does.
vi.mock('../lib/sentry', () => ({
  Sentry: { addBreadcrumb: vi.fn(), captureException: vi.fn() },
}));

import { useOrderDetail } from '../hooks/useOrderDetail';
import { useOrderDetailActions } from '../hooks/orderdetail/useOrderDetailActions';
import { useReturnCaseActions } from '../hooks/useReturnCaseActions';
import { useReturnCaseActionSheet } from '../hooks/useReturnCaseActionSheet';
import { ApiRequestError } from '../lib/apiClient';
import type { CommerceOrder } from '../services/commerceApi';

// ── Fixtures ─────────────────────────────────────────────────────────────────

function orderRow(overrides: Record<string, unknown> = {}): CommerceOrder {
  return {
    id: 'order-1',
    buyerId: 'buyer-1',
    sellerId: 'seller-1',
    listingId: 'listing-1',
    status: 'created',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    verificationRequested: false,
    ...overrides,
  } as CommerceOrder;
}

/** A dropped response — the request exists on the wire, the answer does not. */
function networkDrop(path: string) {
  return new ApiRequestError(`Network request failed for ${path}: connection reset`);
}

/** A platform answer for a request that may already have been applied. */
function serverError(status: number, message: string) {
  return new ApiRequestError(`Request failed (${status})`, status, { ok: false, error: message });
}

/** The route answered and refused — its own wording is the message. */
function refusal(status: number, message: string) {
  return new ApiRequestError(`Request failed (${status})`, status, { ok: false, error: message });
}

function seedReads(order: CommerceOrder) {
  getOrderMock.mockResolvedValue(order);
  getOrderParcelEventsMock.mockResolvedValue([]);
  getOrderAuthenticationMock.mockResolvedValue(null);
  getOrderLedgerMock.mockResolvedValue([]);
}

function toastCalls(type: string) {
  return showMock.mock.calls.filter((call) => call[1] === type);
}

// ── useOrderDetail harness ───────────────────────────────────────────────────

function renderOrderDetail(orderId = 'order-1') {
  let current!: ReturnType<typeof useOrderDetail>;
  function Harness() {
    current = useOrderDetail(orderId);
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness />); });
  return {
    get current() { return current; },
    unmount: () => act(() => { renderer.unmount(); }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  connectivityMock.isOffline = false;
  seedReads(orderRow());
});

// ── 1. cancel ────────────────────────────────────────────────────────────────

describe('handleCancel — unknown outcome (§37.7)', () => {
  it('a dropped response is pending, never an error and never a success', async () => {
    cancelOrderMock.mockRejectedValue(networkDrop('/orders/order-1/cancel'));
    const detail = renderOrderDetail();
    const readsBefore = getOrderMock.mock.calls.length;

    await act(async () => { await detail.current.handleCancel(); });
    // The unknown path's refresh is fire-and-forget — let its read land.
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    expect(toastCalls('error')).toHaveLength(0);
    expect(toastCalls('success')).toHaveLength(0);
    expect(toastCalls('info')).toHaveLength(1);
    expect(showMock).toHaveBeenCalledWith('detail.toastCancelChecking', 'info');
    // The read-back is the resolution: the order is re-read so the poll and
    // the screen converge on the server's real status.
    expect(getOrderMock.mock.calls.length).toBeGreaterThan(readsBefore);
    detail.unmount();
  });

  it('a 5xx is pending, never an error — the platform spoke for a request that may have applied', async () => {
    cancelOrderMock.mockRejectedValue(serverError(502, 'Bad gateway'));
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleCancel(); });

    expect(toastCalls('error')).toHaveLength(0);
    expect(showMock).toHaveBeenCalledWith('detail.toastCancelChecking', 'info');
    detail.unmount();
  });

  it('an offline device classifies the queued write as pending, not failed', async () => {
    connectivityMock.isOffline = true;
    cancelOrderMock.mockRejectedValue(
      new ApiRequestError('You are offline.', undefined, { code: 'OFFLINE_WRITE_QUEUED' }),
    );
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleCancel(); });

    expect(toastCalls('error')).toHaveLength(0);
    expect(showMock).toHaveBeenCalledWith('detail.toastCancelChecking', 'info');
    detail.unmount();
  });
});

describe('handleCancel — terminal refusals keep their honest error paths', () => {
  it('a 409 whose premise the read refutes keeps the server’s wording', async () => {
    cancelOrderMock.mockRejectedValue(
      refusal(409, 'Paid orders must use the refund or return workflow'),
    );
    seedReads(orderRow({ status: 'paid' }));
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleCancel(); });

    expect(toastCalls('error')).toHaveLength(1);
    expect(showMock).toHaveBeenCalledWith(
      'Paid orders must use the refund or return workflow', 'error',
    );
    detail.unmount();
  });

  it('a 403 keeps the server’s wording — the route answered', async () => {
    cancelOrderMock.mockRejectedValue(refusal(403, 'Only the buyer can cancel this order'));
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleCancel(); });

    expect(showMock).toHaveBeenCalledWith('Only the buyer can cancel this order', 'error');
    expect(toastCalls('info')).toHaveLength(0);
    detail.unmount();
  });

  it('a 409 whose read confirms the cancellation states the state, not an error', async () => {
    // The replay shape: the first request committed, its response was lost,
    // and the re-tap met the route's status guard. The order read confirms
    // the goal state — the screen says so; no error is invented.
    cancelOrderMock.mockRejectedValue(
      refusal(409, 'Cannot cancel an order that is already cancelled'),
    );
    seedReads(orderRow({ status: 'cancelled' }));
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleCancel(); });

    expect(toastCalls('error')).toHaveLength(0);
    expect(showMock).toHaveBeenCalledWith('detail.toastCancelled', 'info');
    detail.unmount();
  });
});

describe('handleCancel — the confirmed path is unchanged', () => {
  it('a committed cancel still confirms and converges', async () => {
    cancelOrderMock.mockResolvedValue({ ok: true, orderId: 'order-1', status: 'cancelled' });
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleCancel(); });

    expect(showMock).toHaveBeenCalledWith('detail.toastCancelled', 'info');
    expect(toastCalls('error')).toHaveLength(0);
    detail.unmount();
  });
});

// ── 2. deliver (confirm receipt) — money ─────────────────────────────────────

describe('handleDeliver — unknown outcome (§37.7)', () => {
  it('a dropped response is pending — escrow may have released; never an error, never a success', async () => {
    deliverOrderMock.mockRejectedValue(networkDrop('/orders/order-1/deliver'));
    seedReads(orderRow({ status: 'shipped' }));
    const detail = renderOrderDetail();
    const readsBefore = getOrderMock.mock.calls.length;

    await act(async () => { await detail.current.handleDeliver(); });
    // The unknown path's refresh is fire-and-forget — let its read land.
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    expect(toastCalls('error')).toHaveLength(0);
    expect(toastCalls('success')).toHaveLength(0);
    expect(showMock).toHaveBeenCalledWith('detail.toastDeliveryChecking', 'info');
    // The read-back is the resolution.
    expect(getOrderMock.mock.calls.length).toBeGreaterThan(readsBefore);
    detail.unmount();
  });

  it('a 5xx is pending, never a success claim on released money', async () => {
    deliverOrderMock.mockRejectedValue(serverError(500, 'Internal error'));
    seedReads(orderRow({ status: 'shipped' }));
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleDeliver(); });

    expect(toastCalls('error')).toHaveLength(0);
    expect(toastCalls('success')).toHaveLength(0);
    expect(showMock).toHaveBeenCalledWith('detail.toastDeliveryChecking', 'info');
    detail.unmount();
  });
});

describe('handleDeliver — refusals and the confirmed path', () => {
  it('a 409 keeps the server’s wording', async () => {
    deliverOrderMock.mockRejectedValue(
      refusal(409, 'Cannot confirm delivery from status: created'),
    );
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleDeliver(); });

    expect(showMock).toHaveBeenCalledWith(
      'Cannot confirm delivery from status: created', 'error',
    );
    detail.unmount();
  });

  it('a clean confirmation still confirms', async () => {
    deliverOrderMock.mockResolvedValue({ ok: true, orderId: 'order-1', status: 'completed' });
    seedReads(orderRow({ status: 'shipped' }));
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleDeliver(); });

    expect(showMock).toHaveBeenCalledWith('detail.toastDeliveryConfirmed', 'success');
    expect(toastCalls('error')).toHaveLength(0);
    detail.unmount();
  });

  it('a held confirmation still says the funds are held, not settled', async () => {
    deliverOrderMock.mockResolvedValue({
      ok: true, orderId: 'order-1', status: 'delivered', escrowHeld: true,
      holdReason: 'OPEN_DISPUTE',
    });
    seedReads(orderRow({ status: 'shipped' }));
    const detail = renderOrderDetail();

    await act(async () => { await detail.current.handleDeliver(); });

    expect(showMock).toHaveBeenCalledWith(
      'detail.toastDeliveryConfirmedHeldOpenDispute', 'info',
    );
    detail.unmount();
  });
});

// ── 3. dispatch-extension respond ────────────────────────────────────────────

const EXTENSION = {
  id: 'ext-1',
  orderId: 'order-1',
  days: 3,
  proposedShipBy: '2026-12-20T00:00:00.000Z',
  proposedBy: 'seller-1',
  status: 'pending' as const,
  createdAt: '2026-12-16T10:00:00.000Z',
};

function renderActions(overrides: Partial<Parameters<typeof useOrderDetailActions>[0]> = {}) {
  const refreshOrderMock = vi.fn().mockResolvedValue(orderRow({ status: 'paid' }));
  let current!: ReturnType<typeof useOrderDetailActions>;
  function Harness() {
    current = useOrderDetailActions({
      orderId: 'order-1',
      backendOrder: orderRow({ status: 'paid' }),
      isBuyer: true,
      isKnown: true,
      capabilities: null,
      counterparty: null,
      openTicket: undefined,
      carrierTrackingUrl: null,
      pendingExtension: EXTENSION,
      normalisedStatus: 'paid',
      orderMutation: null,
      mutationLocked: false,
      isMountedRef: { current: true },
      refreshOrder: refreshOrderMock,
      handleCancel: vi.fn(),
      handleDeliver: vi.fn(),
      scrollViewRef: { current: null },
      timelineYRef: { current: 0 },
      openReviewPrompt: vi.fn(),
      setIssueSelectorVisible: vi.fn(),
      setConfirmSheet: vi.fn(),
      ...overrides,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness />); });
  return {
    get current() { return current; },
    refreshOrder: refreshOrderMock,
    unmount: () => act(() => { renderer.unmount(); }),
  };
}

describe('handleRespondExtension — unknown outcome (§37.7)', () => {
  it('a dropped response is pending; the read-back resolves it, not a replay', async () => {
    respondDispatchExtensionMock.mockRejectedValue(
      networkDrop('/orders/order-1/dispatch-extension/respond'),
    );
    const actions = renderActions();
    const refreshOrder = actions.refreshOrder;

    await act(async () => { await actions.current.handleRespondExtension(true); });

    expect(toastCalls('error')).toHaveLength(0);
    expect(toastCalls('success')).toHaveLength(0);
    expect(showMock).toHaveBeenCalledWith('detail.toastExtensionChecking', 'info');
    // The order read is the resolution — the responding state is held until
    // it lands so the banner resolves to the committed deadline or the
    // still-open offer.
    expect(refreshOrder).toHaveBeenCalledWith(false);
    // The response was sent exactly once — no client-side replay.
    expect(respondDispatchExtensionMock).toHaveBeenCalledTimes(1);
    actions.unmount();
  });

  it('a 5xx is pending — the SLA clock may already have moved', async () => {
    respondDispatchExtensionMock.mockRejectedValue(serverError(503, 'Unavailable'));
    const actions = renderActions();

    await act(async () => { await actions.current.handleRespondExtension(false); });

    expect(toastCalls('error')).toHaveLength(0);
    expect(showMock).toHaveBeenCalledWith('detail.toastExtensionChecking', 'info');
    actions.unmount();
  });
});

describe('handleRespondExtension — refusals and the confirmed path', () => {
  it('the stale refusal keeps the server’s wording and no read-back', async () => {
    respondDispatchExtensionMock.mockRejectedValue(
      refusal(409, 'Dispatch extensions cannot be answered once the order is shipped'),
    );
    const actions = renderActions();
    const refreshOrder = actions.refreshOrder;

    await act(async () => { await actions.current.handleRespondExtension(true); });

    expect(showMock).toHaveBeenCalledWith(
      'Dispatch extensions cannot be answered once the order is shipped', 'error',
    );
    expect(refreshOrder).not.toHaveBeenCalled();
    actions.unmount();
  });

  it('an accepted response still confirms and refetches the new deadline', async () => {
    respondDispatchExtensionMock.mockResolvedValue({
      ok: true,
      extension: { ...EXTENSION, status: 'accepted' },
      shipByDate: EXTENSION.proposedShipBy,
    });
    const actions = renderActions();
    const refreshOrder = actions.refreshOrder;

    await act(async () => { await actions.current.handleRespondExtension(true); });

    expect(showMock).toHaveBeenCalledWith('detail.toastExtensionAccepted', 'success');
    expect(refreshOrder).toHaveBeenCalledWith(false);
    actions.unmount();
  });
});

// ── 4. return-case transitions ───────────────────────────────────────────────

const DECISION_ACTION = { type: 'decision' as const, decision: 'approved' as const, reason: 'item_as_described' };

describe('useReturnCaseActions — unknown outcome (§37.7)', () => {
  it('a dropped transition is pending — never a refusal, never a success', async () => {
    respondToReturnCaseMock.mockRejectedValue(
      networkDrop('/return-cases/case-1/decision'),
    );
    const transitions = renderReturnActions();

    let outcome!: Awaited<ReturnType<typeof transitions.current.run>>;
    await act(async () => { outcome = await transitions.current.run('case-1', DECISION_ACTION); });

    expect(outcome.ok).toBe(false);
    expect(outcome.unknown).toBe(true);
    expect(outcome.message).toBe('returnCase.outcome.unknown');
    expect(toastCalls('error')).toHaveLength(0);
    transitions.unmount();
  });

  it('a remedy acceptance — the money gate — is pending on a 5xx', async () => {
    acceptReturnRemedyMock.mockRejectedValue(serverError(502, 'Bad gateway'));
    const transitions = renderReturnActions();

    let outcome!: Awaited<ReturnType<typeof transitions.current.run>>;
    await act(async () => {
      outcome = await transitions.current.run('case-1', { type: 'remedy_accept' });
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.unknown).toBe(true);
    transitions.unmount();
  });
});

describe('useReturnCaseActions — refusals and the confirmed path', () => {
  it('a terminal 409 keeps the server’s own wording', async () => {
    respondToReturnCaseMock.mockRejectedValue(
      refusal(409, "Cannot transition from 'requested' to 'closed'"),
    );
    const transitions = renderReturnActions();

    let outcome!: Awaited<ReturnType<typeof transitions.current.run>>;
    await act(async () => { outcome = await transitions.current.run('case-1', DECISION_ACTION); });

    expect(outcome.ok).toBe(false);
    expect(outcome.unknown).toBe(false);
    expect(outcome.message).toBe("Cannot transition from 'requested' to 'closed'");
    transitions.unmount();
  });

  it('an accepted transition still confirms', async () => {
    respondToReturnCaseMock.mockResolvedValue({ ok: true, returnCaseId: 'case-1', status: 'approved' });
    const transitions = renderReturnActions();

    let outcome!: Awaited<ReturnType<typeof transitions.current.run>>;
    await act(async () => { outcome = await transitions.current.run('case-1', DECISION_ACTION); });

    expect(outcome.ok).toBe(true);
    expect(outcome.message).toBe('returnCase.outcome.decisionApproved');
    transitions.unmount();
  });
});

function renderReturnActions() {
  let current!: ReturnType<typeof useReturnCaseActions>;
  function Harness() {
    current = useReturnCaseActions();
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness />); });
  return {
    get current() { return current; },
    unmount: () => act(() => { renderer.unmount(); }),
  };
}

// ── The sheet's convergence: the case re-read IS the resolution ──────────────

const CASE_READ = {
  returnCase: {
    id: 'case-1',
    orderId: 'order-1',
    status: 'requested',
  },
  events: [],
};

function renderCaseSheet() {
  const loadCaseMock = vi.fn().mockResolvedValue(CASE_READ);
  let current!: ReturnType<typeof useReturnCaseActionSheet<{ id: string }>>;
  function Harness() {
    current = useReturnCaseActionSheet<{ id: string }>({
      caseIdOf: (item) => item.id,
      loadCase: loadCaseMock,
      caseGoneMessage: 'Return case not found',
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness />); });
  return {
    get current() { return current; },
    loadCase: loadCaseMock,
    unmount: () => act(() => { renderer.unmount(); }),
  };
}

describe('useReturnCaseActionSheet — the outcome tones', () => {
  // The hook's state is read through the wrapper's getter (`sheet.current`),
  // never destructured: destructuring evaluates the getter once and snapshots
  // the mount render, so later state reads would answer from a stale render.
  it('an unknown outcome renders the pending tone and re-reads the case to converge', async () => {
    respondToReturnCaseMock.mockRejectedValue(
      networkDrop('/return-cases/case-1/decision'),
    );
    const sheet = renderCaseSheet();

    act(() => { sheet.current.open({ id: 'case-1' }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    await act(async () => { await sheet.current.run(DECISION_ACTION); });

    expect(sheet.current.outcome).toMatchObject({ tone: 'unknown' });
    // The open's read + the unknown outcome's converging re-read.
    expect(sheet.loadCase).toHaveBeenCalledTimes(2);
    sheet.unmount();
  });

  it('a refusal keeps the error tone and spends no re-read', async () => {
    respondToReturnCaseMock.mockRejectedValue(refusal(409, 'Not your move'));
    const sheet = renderCaseSheet();

    act(() => { sheet.current.open({ id: 'case-1' }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    await act(async () => { await sheet.current.run(DECISION_ACTION); });

    expect(sheet.current.outcome).toMatchObject({ tone: 'error' });
    expect(sheet.loadCase).toHaveBeenCalledTimes(1);
    sheet.unmount();
  });

  it('an accepted transition still confirms and re-reads', async () => {
    respondToReturnCaseMock.mockResolvedValue({ ok: true });
    const sheet = renderCaseSheet();

    act(() => { sheet.current.open({ id: 'case-1' }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    await act(async () => { await sheet.current.run(DECISION_ACTION); });

    expect(sheet.current.outcome).toMatchObject({ tone: 'ok' });
    expect(sheet.loadCase).toHaveBeenCalledTimes(2);
    sheet.unmount();
  });
});