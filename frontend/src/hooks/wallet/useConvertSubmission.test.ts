/**
 * useConvertSubmission — durable unknown-outcome recovery (T6 / R9).
 *
 * Covers the protocol the ref-only implementation could not express:
 *   - the idempotency key + command fingerprint persist in AsyncStorage and
 *     survive a remount (process death),
 *   - a lost response reconciles through the key-lookup endpoint to either
 *     the committed receipt or an honest "safe to retry" — never a
 *     fabricated failure/success,
 *   - a changed command under an unresolved key is refused explicitly:
 *     committed → the old conversion's receipt; still unknown → blocked;
 *     absent → a fresh key, never the spent one.
 *
 * The reconciliation loop is mocked to single-shot semantics (one lookup
 * per call) — the loop itself is covered by the
 * useUnknownOutcomeReconciliation contract; these tests exercise this
 * hook's wiring: lookup mapping, outcome transitions and key lifecycle.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  show: vi.fn(),
  convertIzeToFiat: vi.fn(),
  lookupConversionByIdempotencyKey: vi.fn(),
  reconcile: vi.fn(),
}));

vi.mock('../../services/walletApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/walletApi')>();
  return {
    ...actual,
    convertIzeToFiat: mocks.convertIzeToFiat,
    lookupConversionByIdempotencyKey: mocks.lookupConversionByIdempotencyKey,
  };
});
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
vi.mock('../useUnknownOutcomeReconciliation', () => ({
  useUnknownOutcomeReconciliation: () => ({
    reconcile: mocks.reconcile,
    isReconciling: false }),
}));

import { setAccountScope } from '../../lib/accountScope';
import { ApiRequestError } from '../../lib/apiClient';
import { useOfflineQueue } from '../../lib/offlineQueue';
import {
  computeConvertCommandFingerprint,
  loadConvertSubmission } from '../../services/convertSubmissionSession';
import {
  useConvertSubmission,
  type UseConvertSubmissionOptions } from './useConvertSubmission';

// ── House renderHook (mirrors hooks/useInfiniteList.test.ts) ──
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

const USER = 'user_convert_test';
const COMMAND = { userId: USER, izeAmount: 10, fiatCurrency: 'GBP' };
const FINGERPRINT = computeConvertCommandFingerprint(COMMAND);

const COMMITTED_CONVERSION = {
  izeAmount: 10,
  principalAmount: 10,
  feeAmount: 0.2,
  feeBps: 200,
  netFiatAmount: 9.8,
  fiatCurrency: 'GBP',
  rateUsed: 1,
  observedAt: '2026-10-16T10:00:00.000Z',
};

function makeProps(overrides: Partial<UseConvertSubmissionOptions> = {}): UseConvertSubmissionOptions {
  return {
    userId: USER,
    izeValue: COMMAND.izeAmount,
    currencyCode: 'GBP',
    refreshBalance: vi.fn(),
    exceedsBalance: false,
    isWalletOperational: true,
    quote: { ...COMMITTED_CONVERSION },
    isFetchingQuote: false,
    quoteError: false,
    biometricGate: { authenticate: vi.fn(async () => true) } as never,
    ...overrides,
  };
}

function installInMemoryStorage() {
  const store = new Map<string, string>();
  vi.mocked(AsyncStorage.getItem).mockImplementation(
    async (key: string) => store.get(key) ?? null);
  vi.mocked(AsyncStorage.setItem).mockImplementation(
    async (key: string, value: string) => { store.set(key, value); });
  vi.mocked(AsyncStorage.removeItem).mockImplementation(
    async (key: string) => { store.delete(key); });
  return store;
}

/** Drive the happy-path interaction: review → confirm (biometric mocked
 *  through) → execute. Returns once handleExecute has been invoked. */
async function confirmAndExecute(result: { current: ReturnType<typeof useConvertSubmission> }) {
  await act(async () => {
    result.current.handleReview();
  });
  await act(async () => {
    await result.current.handleConfirm();
    // handleExecute is fired-and-forgotten inside handleConfirm — flush it.
    await Promise.resolve();
  });
}

/** Single-shot reconcile: one lookup per call, dispatching to the same
 *  callbacks/outcome vocabulary the real polling loop produces. */
function singleShotReconcile() {
  return async (options: {
    lookup: () => Promise<{ status: string; value?: unknown }>;
    onAcknowledged?: (value: unknown) => void;
    onSafeToRetry?: () => void;
    onUnresolved?: () => void;
    shouldContinue: () => boolean;
  }) => {
    const r = await options.lookup();
    if (r.status === 'acknowledged') {
      options.onAcknowledged?.(r.value);
      return { outcome: 'acknowledged', value: r.value };
    }
    if (r.status === 'safe_to_retry') {
      options.onSafeToRetry?.();
      return { outcome: 'safe_to_retry' };
    }
    options.onUnresolved?.();
    return { outcome: 'unresolved' };
  };
}

beforeEach(() => {
  setAccountScope(USER);
  vi.clearAllMocks();
  installInMemoryStorage();
  useOfflineQueue.setState({ queue: [], deadLetterQueue: [], isProcessing: false });
  mocks.reconcile.mockImplementation(singleShotReconcile());
});

describe('useConvertSubmission — committed path', () => {
  it('a confirmed conversion stamps the persisted record resolved', async () => {
    mocks.convertIzeToFiat.mockResolvedValue({
      ok: true,
      userId: USER,
      wallet: {},
      conversion: COMMITTED_CONVERSION });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await confirmAndExecute(result);

    await waitFor(() => expect(result.current.step).toBe('receipt'));
    expect(result.current.result?.netRedemption).toBe(9.8);
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('resolved');
  });
});

describe('useConvertSubmission — lost response recovery', () => {
  it('a lost response reconciles by key-lookup to the committed receipt — never a fabricated failure', async () => {
    mocks.convertIzeToFiat.mockRejectedValue(new Error('Network request failed'));
    mocks.lookupConversionByIdempotencyKey.mockResolvedValue({
      status: 'acknowledged',
      value: COMMITTED_CONVERSION });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await confirmAndExecute(result);

    await waitFor(() => expect(result.current.step).toBe('receipt'));
    // The receipt is the looked-up conversion, and the record resolved.
    expect(result.current.result?.fiatAmount).toBe(9.8);
    expect(result.current.unknownOutcome).toBe(false);
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('resolved');
  });

  it('a lookup 404 after a lost response stays unresolved because the original transaction may still commit', async () => {
    mocks.convertIzeToFiat.mockRejectedValue(new Error('Network request failed'));
    // The API client maps a lookup 404 to processing: its transaction-local
    // idempotency row is invisible until the original POST commits.
    mocks.lookupConversionByIdempotencyKey.mockResolvedValue({ status: 'processing' });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await confirmAndExecute(result);

    await waitFor(() => expect(result.current.step).toBe('error'));
    expect(result.current.errorMessage).toContain('could not confirm');
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('unresolved');
    expect(result.current.unknownOutcome).toBe(true);
  });

  it('a still-unresolved lookup keeps the record and reports an honest unknown state', async () => {
    mocks.convertIzeToFiat.mockRejectedValue(new Error('Network request failed'));
    mocks.lookupConversionByIdempotencyKey.mockResolvedValue({ status: 'processing' });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await confirmAndExecute(result);

    await waitFor(() => expect(result.current.step).toBe('error'));
    expect(result.current.errorMessage).toContain('could not confirm');
    // The key is NOT spent — the record stays unresolved so a retry (or a
    // remount) reconciles it instead of minting a parallel conversion.
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('unresolved');
    expect(result.current.unknownOutcome).toBe(true);
  });
});

describe('useConvertSubmission — remount / process-death recovery', () => {
  it('a persisted unresolved key reconciles on mount to the committed receipt', async () => {
    // Seed the record a previous "process" left behind.
    const storage = installInMemoryStorage();
    storage.set(
      `@thryftverse_convert_submission:${USER}`,
      JSON.stringify({ key: 'convert_deadproc_mount', commandFingerprint: FINGERPRINT, status: 'unresolved' }));
    mocks.lookupConversionByIdempotencyKey.mockResolvedValue({
      status: 'acknowledged',
      value: COMMITTED_CONVERSION });

    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());

    await waitFor(() => expect(result.current.step).toBe('receipt'));
    expect(mocks.lookupConversionByIdempotencyKey).toHaveBeenCalledWith(USER, 'convert_deadproc_mount');
    expect(mocks.convertIzeToFiat).not.toHaveBeenCalled();
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('resolved');
  });

  it('the persisted key survives remount — a same-command retry reuses it, never mints a parallel one', async () => {
    const storage = installInMemoryStorage();
    storage.set(
      `@thryftverse_convert_submission:${USER}`,
      JSON.stringify({ key: 'convert_deadproc_retry', commandFingerprint: FINGERPRINT, status: 'unresolved' }));
    // Mount-recovery cannot prove either way → record stays unresolved.
    mocks.lookupConversionByIdempotencyKey
      .mockResolvedValue({ status: 'processing' });
    mocks.convertIzeToFiat.mockResolvedValue({
      ok: true,
      userId: USER,
      wallet: {},
      conversion: COMMITTED_CONVERSION });

    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await waitFor(() => {
      expect(mocks.lookupConversionByIdempotencyKey).toHaveBeenCalledWith(USER, 'convert_deadproc_retry');
    });

    await confirmAndExecute(result);
    await waitFor(() => expect(result.current.step).toBe('receipt'));
    // The retried POST carried the SAME persisted key — the server dedupes
    // it into the original command, so no second conversion can exist.
    expect(mocks.convertIzeToFiat).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: 'convert_deadproc_retry' }));
  });
});

describe('useConvertSubmission — changed command under an unresolved key', () => {
  const OTHER_FINGERPRINT = computeConvertCommandFingerprint({ userId: USER, izeAmount: 25, fiatCurrency: 'GBP' });

  function seedUnresolvedDifferentCommand(key: string) {
    const storage = installInMemoryStorage();
    storage.set(
      `@thryftverse_convert_submission:${USER}`,
      JSON.stringify({ key, commandFingerprint: OTHER_FINGERPRINT, status: 'unresolved' }));
  }

  it('a committed prior attempt shows its receipt and the changed command never submits — no second conversion', async () => {
    seedUnresolvedDifferentCommand('convert_changed_committed');
    mocks.lookupConversionByIdempotencyKey
      // Mount recovery cannot prove it yet → record stays unresolved so the
      // execute path must reconcile it before submitting the changed command.
      .mockResolvedValueOnce({ status: 'processing' })
      .mockResolvedValue({ status: 'acknowledged', value: COMMITTED_CONVERSION });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await waitFor(() => {
      expect(mocks.lookupConversionByIdempotencyKey).toHaveBeenCalledWith(USER, 'convert_changed_committed');
    });

    await confirmAndExecute(result);
    await waitFor(() => expect(result.current.step).toBe('receipt'));
    // The receipt is the earlier conversion's — and the changed command was
    // never POSTed, so no second conversion can exist.
    expect(mocks.convertIzeToFiat).not.toHaveBeenCalled();
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('resolved');
  });

  it('a still-unknown prior attempt refuses the changed command explicitly', async () => {
    seedUnresolvedDifferentCommand('convert_changed_unknown');
    mocks.lookupConversionByIdempotencyKey.mockResolvedValue({ status: 'processing' });
    mocks.convertIzeToFiat.mockResolvedValue({
      ok: true, userId: USER, wallet: {}, conversion: COMMITTED_CONVERSION });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await waitFor(() => {
      expect(mocks.lookupConversionByIdempotencyKey).toHaveBeenCalled();
    });

    await confirmAndExecute(result);
    await waitFor(() => expect(result.current.step).toBe('error'));
    expect(result.current.errorMessage).toContain('still confirming your previous conversion');
    // The refusal is absolute — the changed command was never sent under
    // the unresolved key or a fresh one.
    expect(mocks.convertIzeToFiat).not.toHaveBeenCalled();
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('unresolved');
    expect(record?.key).toBe('convert_changed_unknown');
  });

  it('a lookup 404 cannot prove absence or rotate the key for a changed command', async () => {
    seedUnresolvedDifferentCommand('convert_changed_absent');
    // Both mount and execute-time lookup map a missing, not-yet-committed
    // idempotency row to processing. A changed amount must remain blocked.
    mocks.lookupConversionByIdempotencyKey.mockResolvedValue({ status: 'processing' });
    mocks.convertIzeToFiat.mockResolvedValue({
      ok: true, userId: USER, wallet: {}, conversion: COMMITTED_CONVERSION });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await waitFor(() => {
      expect(mocks.lookupConversionByIdempotencyKey).toHaveBeenCalled();
    });

    await confirmAndExecute(result);
    await waitFor(() => expect(result.current.step).toBe('error'));
    expect(result.current.errorMessage).toContain('still confirming your previous conversion');
    expect(mocks.convertIzeToFiat).not.toHaveBeenCalled();
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('unresolved');
    expect(record?.key).toBe('convert_changed_absent');
  });
});

describe('useConvertSubmission — same-key in-progress response', () => {
  it('IDEMPOTENCY_IN_PROGRESS remains ambiguous and keeps the original attempt unresolved', async () => {
    mocks.convertIzeToFiat.mockRejectedValue(
      new ApiRequestError('IDEMPOTENCY_IN_PROGRESS: still processing', 409, {
        error: 'IDEMPOTENCY_IN_PROGRESS',
        message: 'A conversion with this idempotency key is still in progress. Retry to fetch the result.',
      }));
    mocks.lookupConversionByIdempotencyKey.mockResolvedValue({ status: 'processing' });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await confirmAndExecute(result);

    await waitFor(() => expect(result.current.step).toBe('error'));
    expect(result.current.errorMessage).toContain('could not confirm');
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('unresolved');
    expect(mocks.lookupConversionByIdempotencyKey).toHaveBeenCalledWith(USER, record?.key);
  });
});

describe('useConvertSubmission — deterministic and queued failures', () => {
  it('a deterministic rejection resolves the fresh record and shows the parsed error', async () => {
    mocks.convertIzeToFiat.mockRejectedValue(
      new ApiRequestError('Request failed (422)', 422, { error: 'Insufficient spendable 1ze balance for conversion' }));
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await confirmAndExecute(result);

    await waitFor(() => expect(result.current.step).toBe('error'));
    expect(result.current.errorMessage).toContain('Insufficient spendable 1ze balance');
    expect(mocks.lookupConversionByIdempotencyKey).not.toHaveBeenCalled();
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('resolved');
  });

  it('an offline-queued write is not declared safe-to-retry while its replay is still pending', async () => {
    // The apiClient queues a dropped write for automatic replay carrying
    // the SAME idempotency key — a 404 from the lookup cannot mean "retry
    // freely" while that replay is still pending.
    mocks.convertIzeToFiat.mockRejectedValue(
      new ApiRequestError('saved offline', undefined, {
        code: 'OFFLINE_WRITE_QUEUED', queuedId: 'q1', status: 'queued' }));
    mocks.lookupConversionByIdempotencyKey.mockImplementation(async () => {
      // While the lookup runs, the dropped write is still sitting in the
      // offline queue with its original key.
      const submittedKey = mocks.convertIzeToFiat.mock.calls[0][0].idempotencyKey;
      useOfflineQueue.getState().pushToQueue('http://localhost/api/v1/wallet/convert-1ze-to-fiat', {
        method: 'POST',
        body: JSON.stringify({ userId: USER, izeAmount: COMMAND.izeAmount, idempotencyKey: submittedKey }) });
      return { status: 'processing' };
    });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await confirmAndExecute(result);

    await waitFor(() => expect(result.current.step).toBe('error'));
    // The record stays unresolved — a "try again" here could mint a fresh
    // key whose commit races the queued replay. Check-history copy instead.
    const record = await loadConvertSubmission(USER);
    expect(record?.status).toBe('unresolved');
    expect(result.current.unknownOutcome).toBe(true);
  });
});

describe('useConvertSubmission — resolved record rotation across mounts', () => {
  it('a resolved record is not resumed — the next session mints a fresh key', async () => {
    const storage = installInMemoryStorage();
    storage.set(
      `@thryftverse_convert_submission:${USER}`,
      JSON.stringify({ key: 'convert_done', commandFingerprint: FINGERPRINT, status: 'resolved' }));
    mocks.convertIzeToFiat.mockResolvedValue({
      ok: true, userId: USER, wallet: {}, conversion: COMMITTED_CONVERSION });
    const { result, rerender } = renderHook((p: UseConvertSubmissionOptions) => useConvertSubmission(p));
    rerender(makeProps());
    await confirmAndExecute(result);

    await waitFor(() => expect(result.current.step).toBe('receipt'));
    const submittedKey = mocks.convertIzeToFiat.mock.calls[0][0].idempotencyKey;
    expect(submittedKey).not.toBe('convert_done');
  });
});
