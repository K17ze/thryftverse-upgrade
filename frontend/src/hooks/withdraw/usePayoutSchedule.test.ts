/**
 * usePayoutSchedule — the payout schedule section's honesty contract.
 *
 * The section on the seller money surface shows the schedule the account
 * read states (the 094 columns on GET /users/:id/payout-accounts), the
 * next payout the backend computed, and the minimum the sweep enforces —
 * and switches to on_demand through the existing PUT. These tests pin the
 * three flows the research backlog asked for:
 *
 *   1. The schedule DISPLAYS from the server value — the hook exposes what
 *      the read stated; it never defaults a frequency, and an account read
 *      without the schedule columns states nothing (the section then
 *      renders nothing rather than a guessed "on demand").
 *   2. The switch-to-on-demand flow puts the payout account id the route
 *      requires on the wire and omits the day/minimum the server defaults —
 *      and the section then states the PUT's own response values.
 *   3. Error retention: a failed switch keeps the last-good schedule on
 *      screen with a named inline error (4cb4ad5b's grammar), and the
 *      action stays retryable — the write is idempotent, so retrying is
 *      safe.
 *
 * The view models the section renders through are pinned beside them: an
 * unknown frequency is humanized, never dropped; the minimum figure renders
 * only when the server stated one above zero; the next-payout date is the
 * server's value or no line at all.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listPayoutAccounts: vi.fn(),
  updatePayoutSchedule: vi.fn(),
}));

vi.mock('../../services/walletApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/walletApi')>();
  return {
    ...actual,
    listPayoutAccounts: mocks.listPayoutAccounts,
    updatePayoutSchedule: mocks.updatePayoutSchedule,
  };
});

import { usePayoutSchedule } from './usePayoutSchedule';
import type { PayoutAccountPayload } from '../../services/walletApi';
import {
  formatPayoutNextPayoutDate,
  resolvePayoutMinimumLine,
  resolvePayoutScheduleLabel,
} from '../../components/wallet/walletViewModels';
import { setI18nLocale } from '../../i18n/i18n';

// ── House renderHook (mirrors useWithdrawSubmission.test.ts) ──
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

const USER = 'user_payout_schedule_test';

const SCHEDULED_ACCOUNT: PayoutAccountPayload = {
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
  payoutSchedule: 'weekly',
  payoutDayOfWeek: 1,
  payoutMinimumGbp: 10,
  nextScheduledPayoutAt: '2026-12-21T09:00:00.000Z',
};

function accountWith(overrides: Partial<PayoutAccountPayload>): PayoutAccountPayload {
  return { ...SCHEDULED_ACCOUNT, ...overrides };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('usePayoutSchedule — the schedule displays from the server value', () => {
  it('exposes the account read\'s stated schedule, next payout and minimum', async () => {
    mocks.listPayoutAccounts.mockResolvedValue([SCHEDULED_ACCOUNT]);
    const { result } = renderHook(() => usePayoutSchedule({ userId: USER }));

    await waitFor(() => expect(result.current.loadState).toBe('loaded'));
    expect(result.current.account?.payoutSchedule).toBe('weekly');
    expect(result.current.account?.nextScheduledPayoutAt).toBe('2026-12-21T09:00:00.000Z');
    expect(result.current.account?.payoutMinimumGbp).toBe(10);
    expect(result.current.updateError).toBeNull();
  });

  it('takes the active account when several exist — the same pick the withdraw surface uses', async () => {
    mocks.listPayoutAccounts.mockResolvedValue([
      accountWith({ id: 9, status: 'pending' }),
      SCHEDULED_ACCOUNT,
    ]);
    const { result } = renderHook(() => usePayoutSchedule({ userId: USER }));

    await waitFor(() => expect(result.current.loadState).toBe('loaded'));
    expect(result.current.account?.id).toBe(7);
    expect(result.current.account?.status).toBe('active');
  });

  it('an account read without the schedule columns states no schedule — the section renders nothing, never a default', async () => {
    // The older-backend shape: the pre-094 payload omits the schedule fields.
    const { payoutSchedule: _omit, ...legacyAccount } = SCHEDULED_ACCOUNT;
    mocks.listPayoutAccounts.mockResolvedValue([legacyAccount]);
    const { result } = renderHook(() => usePayoutSchedule({ userId: USER }));

    await waitFor(() => expect(result.current.loadState).toBe('loaded'));
    expect(result.current.account).not.toBeNull();
    expect(result.current.account?.payoutSchedule).toBeUndefined();
  });

  it('a failed first read leaves no account to state — no fabricated schedule', async () => {
    mocks.listPayoutAccounts.mockRejectedValue(new Error('Network request failed'));
    const { result } = renderHook(() => usePayoutSchedule({ userId: USER }));

    await waitFor(() => expect(result.current.loadState).toBe('error'));
    expect(result.current.account).toBeNull();
  });
});

describe('usePayoutSchedule — the switch-to-on-demand flow', () => {
  it('puts the payout account id the route requires on the wire, and omits the day and minimum the server defaults', async () => {
    mocks.listPayoutAccounts.mockResolvedValue([SCHEDULED_ACCOUNT]);
    mocks.updatePayoutSchedule.mockResolvedValue({
      ok: true,
      payoutAccountId: 7,
      schedule: 'on_demand',
      nextScheduledPayoutAt: null,
    });
    const { result } = renderHook(() => usePayoutSchedule({ userId: USER }));
    await waitFor(() => expect(result.current.loadState).toBe('loaded'));

    await act(async () => {
      await result.current.switchToOnDemand();
    });

    expect(mocks.updatePayoutSchedule).toHaveBeenCalledTimes(1);
    expect(mocks.updatePayoutSchedule).toHaveBeenCalledWith(USER, {
      payoutAccountId: 7,
      schedule: 'on_demand',
    });
  });

  it('the section then states the PUT\'s own response — the server-computed values, not a client guess', async () => {
    mocks.listPayoutAccounts.mockResolvedValue([SCHEDULED_ACCOUNT]);
    mocks.updatePayoutSchedule.mockResolvedValue({
      ok: true,
      payoutAccountId: 7,
      schedule: 'on_demand',
      nextScheduledPayoutAt: null,
    });
    const { result } = renderHook(() => usePayoutSchedule({ userId: USER }));
    await waitFor(() => expect(result.current.loadState).toBe('loaded'));

    await act(async () => {
      await result.current.switchToOnDemand();
    });

    expect(result.current.account?.payoutSchedule).toBe('on_demand');
    expect(result.current.account?.nextScheduledPayoutAt).toBeNull();
    expect(result.current.updateError).toBeNull();
    expect(result.current.isUpdating).toBe(false);
  });

  it('a failed switch keeps the last-good schedule with a named inline error — the 4cb4ad5b grammar', async () => {
    mocks.listPayoutAccounts.mockResolvedValue([SCHEDULED_ACCOUNT]);
    mocks.updatePayoutSchedule.mockRejectedValue(
      new Error('Payout account not found for this user'),
    );
    const { result } = renderHook(() => usePayoutSchedule({ userId: USER }));
    await waitFor(() => expect(result.current.loadState).toBe('loaded'));

    await act(async () => {
      await result.current.switchToOnDemand();
    });

    // Last-good retained: the schedule never vanishes over one failure.
    expect(result.current.account?.payoutSchedule).toBe('weekly');
    expect(result.current.account?.nextScheduledPayoutAt).toBe('2026-12-21T09:00:00.000Z');
    // The failure is named, not swallowed.
    expect(result.current.updateError).toBe('Payout account not found for this user');
    expect(result.current.isUpdating).toBe(false);
  });

  it('the action stays retryable after a failure — the write is idempotent, so retrying is safe', async () => {
    mocks.listPayoutAccounts.mockResolvedValue([SCHEDULED_ACCOUNT]);
    mocks.updatePayoutSchedule
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValueOnce({
        ok: true,
        payoutAccountId: 7,
        schedule: 'on_demand',
        nextScheduledPayoutAt: null,
      });
    const { result } = renderHook(() => usePayoutSchedule({ userId: USER }));
    await waitFor(() => expect(result.current.loadState).toBe('loaded'));

    await act(async () => {
      await result.current.switchToOnDemand();
    });
    expect(result.current.updateError).toBe('Network request failed');

    // A new attempt supersedes the previous failure and lands.
    await act(async () => {
      await result.current.switchToOnDemand();
    });
    expect(mocks.updatePayoutSchedule).toHaveBeenCalledTimes(2);
    expect(result.current.updateError).toBeNull();
    expect(result.current.account?.payoutSchedule).toBe('on_demand');
  });

  it('with no identity or no account, no write is attempted', async () => {
    const { result } = renderHook(() => usePayoutSchedule({ userId: undefined }));
    await act(async () => {
      await result.current.switchToOnDemand();
    });
    expect(mocks.updatePayoutSchedule).not.toHaveBeenCalled();
    expect(result.current.account).toBeNull();
  });
});

describe('the payout schedule view models', () => {
  beforeAll(async () => {
    // The lines quoted here are English lines; the family's coverage of all
    // thirteen locales is checked in walletStateFamilyWired.test.ts.
    await setI18nLocale('en');
  });

  it.each([
    ['on_demand', 'On demand'],
    ['weekly', 'Weekly'],
    ['biweekly', 'Every two weeks'],
    ['monthly', 'Monthly'],
  ] as const)('states %s as %s', (frequency, label) => {
    expect(resolvePayoutScheduleLabel(frequency)).toBe(label);
  });

  it('a frequency this build does not know is humanized — never dropped, never mislabelled', () => {
    expect(resolvePayoutScheduleLabel('biweekly_v2')).toBe('Biweekly v2');
  });

  it.each([null, undefined, ''])('states no schedule for %s — no line, no default', (frequency) => {
    expect(resolvePayoutScheduleLabel(frequency)).toBeNull();
  });

  it('the minimum figure renders only when the server stated one above zero', () => {
    const format = (amount: number) => `£${amount.toFixed(2)}`;
    expect(resolvePayoutMinimumLine(10, format)).toBe(
      'Sends when your available balance reaches £10.00',
    );
    // 0 is the migration default and the sweep's own fallback for it is a
    // platform figure this client cannot know — "no minimum" would be a lie.
    expect(resolvePayoutMinimumLine(0, format)).toBe(
      'Sends when your available balance meets the minimum',
    );
    expect(resolvePayoutMinimumLine(null, format)).toBe(
      'Sends when your available balance meets the minimum',
    );
    expect(resolvePayoutMinimumLine(undefined, format)).toBe(
      'Sends when your available balance meets the minimum',
    );
  });

  it('the next-payout date is the server value in the reader\'s record form — or no line', () => {
    const label = formatPayoutNextPayoutDate('2026-12-21T09:00:00.000Z');
    expect(label).toBeTruthy();
    expect(label).toContain('2026');
    expect(label).not.toContain('{{');
    expect(formatPayoutNextPayoutDate(null)).toBeNull();
    expect(formatPayoutNextPayoutDate(undefined)).toBeNull();
    expect(formatPayoutNextPayoutDate('')).toBeNull();
    expect(formatPayoutNextPayoutDate('not-a-date')).toBeNull();
  });
});