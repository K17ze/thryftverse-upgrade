/**
 * useWithdrawSubmission — the receipt's fee line is server truth.
 *
 * The withdraw confirm step makes no fee claim of its own (the client-side
 * `formatFromFiat(0, 'GBP')` constant is gone — a money confirmation must
 * never carry a fee the client invented). The fee the receipt states comes
 * from the payout-request response's stated `fee` field, and only when the
 * response stated one: an absent field (an idempotent replay, which cannot
 * state what the original charged) renders no fee line, never a guessed
 * zero. These tests pin that wiring end to end through the hook.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  show: vi.fn(),
  navigate: vi.fn(),
  createPayoutRequest: vi.fn(),
  getIzeFxQuote: vi.fn(),
  lookupPayoutByIdempotencyKey: vi.fn(),
  reconcile: vi.fn(),
  track: vi.fn(),
}));

vi.mock('../../services/walletApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/walletApi')>();
  return {
    ...actual,
    createPayoutRequest: mocks.createPayoutRequest,
    getIzeFxQuote: mocks.getIzeFxQuote,
    lookupPayoutByIdempotencyKey: mocks.lookupPayoutByIdempotencyKey,
  };
});
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mocks.navigate, goBack: vi.fn(), canGoBack: () => true }),
}));
vi.mock('../useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));
vi.mock('../useHaptic', () => ({
  useHaptic: () => ({
    medium: vi.fn(),
    light: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    patterns: { save: vi.fn() } }),
}));
vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({ show: mocks.show }),
}));
vi.mock('../../analytics', () => ({
  track: mocks.track,
}));
vi.mock('../useUnknownOutcomeReconciliation', () => ({
  useUnknownOutcomeReconciliation: () => ({
    reconcile: mocks.reconcile,
    isReconciling: false }),
}));

import {
  useWithdrawSubmission,
  type UseWithdrawSubmissionOptions } from './useWithdrawSubmission';
import type { PayoutAccountPayload } from '../../services/walletApi';
import { DEFAULT_FX_RATES } from '../../utils/currency';

// ── House renderHook (mirrors hooks/wallet/useConvertSubmission.test.ts) ──
function renderHook<TResult, TProps>(
  render: (props: TProps) => TResult,
) {
  const result = { current: undefined as unknown as TResult };

  function TestComponent({ hookProps }: { hookProps: TProps }) {
    result.current = render(hookProps);
    return null;
  }

  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(
      React.createElement(TestComponent, { hookProps: {} as TProps }));
  });

  return {
    result,
    rerender: (newProps: TProps) => {
      act(() => {
        testRenderer.update(
          React.createElement(TestComponent, { hookProps: newProps }));
      });
    },
    unmount: () => {
      act(() => {
        testRenderer.unmount();
      });
    },
  };
}

async function waitFor(
  callback: () => void | Promise<void>,
  options?: { timeout?: number; interval?: number },
): Promise<void> {
  const timeout = options?.timeout ?? 4000;
  const interval = options?.interval ?? 30;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      await callback();
      return;
    } catch {
      await act(async () => {
        await new Promise((r) => setTimeout(r, interval));
      });
    }
  }
  await callback();
}

const USER = 'user_withdraw_fee_test';

const PAYOUT_ACCOUNT: PayoutAccountPayload = {
  id: 7,
  userId: USER,
  gatewayId: 'acct_123',
  providerAccountRef: 'acct_123',
  countryCode: 'GB',
  currency: 'GBP',
  status: 'active',
  metadata: {},
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function makeProps(overrides: Partial<UseWithdrawSubmissionOptions> = {}): UseWithdrawSubmissionOptions {
  return {
    userId: USER,
    numericAmount: 25,
    numericAmountDisplay: 25,
    exceedsBalance: false,
    isConnectingPayout: false,
    payoutAccount: PAYOUT_ACCOUNT,
    currencyCode: 'GBP',
    fxRates: DEFAULT_FX_RATES,
    setAvailableBalance: vi.fn(),
    setAmount: vi.fn(),
    ensurePayoutAccount: vi.fn(async () => ({
      account: PAYOUT_ACCOUNT,
      capabilities: null,
    })),
    loadWithdrawals: vi.fn(async () => {}),
    reloadBalance: vi.fn(),
    ...overrides,
  };
}

const PAYOUT_REQUEST = {
  id: 'po_1',
  userId: USER,
  payoutAccountId: 7,
  amountGbp: 25,
  amountCurrency: 'GBP',
  money: null,
  status: 'requested' as const,
  providerPayoutRef: null,
  failureReason: null,
  metadata: {},
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useWithdrawSubmission — the receipt fee is server-stated', () => {
  it('a stated fee reaches the receipt exactly as the server stated it', async () => {
    mocks.createPayoutRequest.mockResolvedValue({
      ok: true,
      payoutRequest: PAYOUT_REQUEST,
      fee: { amountGbp: 0, currency: 'GBP' },
      balance: { sellerPayableBeforeRequestGbp: 50, sellerPayableAfterRequestGbp: 25 },
    });
    const { result, rerender } = renderHook((p: UseWithdrawSubmissionOptions) => useWithdrawSubmission(p));
    rerender(makeProps());

    await act(async () => {
      await result.current.handleWithdraw();
    });

    await waitFor(() => expect(result.current.step).toBe('success'));
    expect(result.current.successData?.feeGbp).toBe(0);
    expect(result.current.successData?.amountGbp).toBe(25);
  });

  it('a non-zero stated fee passes through — the wiring is not a zero pin', async () => {
    mocks.createPayoutRequest.mockResolvedValue({
      ok: true,
      payoutRequest: PAYOUT_REQUEST,
      fee: { amountGbp: 1.25, currency: 'GBP' },
      balance: { sellerPayableBeforeRequestGbp: 50, sellerPayableAfterRequestGbp: 23.75 },
    });
    const { result, rerender } = renderHook((p: UseWithdrawSubmissionOptions) => useWithdrawSubmission(p));
    rerender(makeProps());

    await act(async () => {
      await result.current.handleWithdraw();
    });

    await waitFor(() => expect(result.current.step).toBe('success'));
    expect(result.current.successData?.feeGbp).toBe(1.25);
  });

  it('a response that states no fee yields no fee claim — never a client-invented zero', async () => {
    // The idempotent-replay shape: the request replays, the fee is not
    // persisted on the row, so the response omits the statement.
    mocks.createPayoutRequest.mockResolvedValue({
      ok: true,
      idempotent: true,
      payoutRequest: PAYOUT_REQUEST,
    });
    const { result, rerender } = renderHook((p: UseWithdrawSubmissionOptions) => useWithdrawSubmission(p));
    rerender(makeProps());

    await act(async () => {
      await result.current.handleWithdraw();
    });

    await waitFor(() => expect(result.current.step).toBe('success'));
    expect(result.current.successData?.feeGbp).toBeNull();
  });

  it('a reconciled unknown outcome states no fee — the lookup carries no fee statement', async () => {
    // A bare Error carries no status — parseApiError classifies it as a
    // network error, which isMutationOutcomeUnknown reads as unknown.
    mocks.createPayoutRequest.mockRejectedValue(new Error('Network request failed'));
    mocks.lookupPayoutByIdempotencyKey.mockResolvedValue({
      status: 'acknowledged',
      value: PAYOUT_REQUEST,
    });
    mocks.reconcile.mockImplementation(async (options: {
      lookup: () => Promise<{ status: string; value?: unknown }>;
      onAcknowledged?: (value: unknown) => void;
      shouldContinue: () => boolean;
    }) => {
      const r = await options.lookup();
      if (r.status === 'acknowledged') {
        options.onAcknowledged?.(r.value);
        return { outcome: 'acknowledged', value: r.value };
      }
      return { outcome: 'unresolved' };
    });

    const { result, rerender } = renderHook((p: UseWithdrawSubmissionOptions) => useWithdrawSubmission(p));
    rerender(makeProps());

    await act(async () => {
      await result.current.handleWithdraw();
    });

    await waitFor(() => expect(result.current.step).toBe('success'));
    expect(result.current.successData?.feeGbp).toBeNull();
  });
});

describe('useWithdrawSubmission — a safe_to_retry answer never spends the key', () => {
  // Regression lock for the double-withdrawal race. The corrected payout
  // lookup never reports safe_to_retry (absence races the POST's FOR
  // UPDATE stall — see lookupPayoutByIdempotencyKey), but if any lookup
  // ever reports it anyway, the hook must NOT declare "no withdrawal was
  // created" and clear the key: the stalled payout transaction can still
  // commit, and the retry it invited would mint a second payout the
  // (user_id, idempotency_key) unique index cannot dedupe — a different
  // key is a different claim. These tests fail against the old handler,
  // which cleared the key and said "No withdrawal was created."
  it('keeps the idempotency key so a retry replays the same attempt', async () => {
    mocks.createPayoutRequest
      // First submission: the response is lost after the wire dispatch.
      .mockRejectedValueOnce(new Error('Network request failed'))
      // Retry with the retained key: the server answers (replay or fresh).
      .mockResolvedValueOnce({
        ok: true,
        payoutRequest: PAYOUT_REQUEST,
        fee: { amountGbp: 0, currency: 'GBP' },
      });
    mocks.reconcile.mockImplementation(async (options: {
      onSafeToRetry?: () => void;
      shouldContinue: () => boolean;
    }) => {
      // Simulates a legacy/regressed lookup answering safe_to_retry.
      options.onSafeToRetry?.();
      return { outcome: 'safe_to_retry' };
    });

    const { result, rerender } = renderHook((p: UseWithdrawSubmissionOptions) => useWithdrawSubmission(p));
    rerender(makeProps());

    await act(async () => {
      await result.current.handleWithdraw();
    });

    await waitFor(() => expect(result.current.step).toBe('form'));
    // The destructive claim is gone; the honest unknown statement stands.
    expect(mocks.show).not.toHaveBeenCalledWith(
      'No withdrawal was created. Please try again.',
      'info',
    );
    expect(mocks.show).toHaveBeenCalledWith(
      'We could not confirm your withdrawal. Check your history before retrying.',
      'info',
    );

    // Same amount, second attempt: the retained key must be reused, so a
    // late-committing first payout replays instead of doubling.
    await act(async () => {
      await result.current.handleWithdraw();
    });
    await waitFor(() => expect(result.current.step).toBe('success'));

    expect(mocks.createPayoutRequest).toHaveBeenCalledTimes(2);
    const firstKey = mocks.createPayoutRequest.mock.calls[0][1].idempotencyKey;
    const secondKey = mocks.createPayoutRequest.mock.calls[1][1].idempotencyKey;
    expect(typeof firstKey).toBe('string');
    expect(secondKey).toBe(firstKey);
  });
});