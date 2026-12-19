import { describe, expect, it } from 'vitest';
import { resolveWithdrawReceiveLabel } from '@/components/wallet/withdraw/withdrawViewModel';

/**
 * The confirm step's "You receive" line is the withdraw surface's one
 * receive claim, and it is derived from fee state — a stated non-zero fee
 * renders the NET, so a non-zero-fee case structurally cannot render the
 * full-amount claim. The old shape this replaces: a hardcoded
 * `WITHDRAWAL_FEE_GBP = 0` client constant rendered as a "Fee £0.00" row
 * beside "You receive = full amount" — two client-side zero-fee assertions
 * that would silently lie the day the server starts charging. The fee the
 * receipt states comes from the server-persisted row (backend migration
 * 411); the confirm step states no fee of its own.
 */
describe('withdraw receive line — derived from fee state, never a client constant', () => {
  const format = (value: number) => `£${value.toFixed(2)}`;

  it('no fee stated (today): the line stands at the full amount', () => {
    expect(resolveWithdrawReceiveLabel('£100.00', 100, null, format)).toBe('£100.00');
  });

  it('a stated zero fee: the claim is true, the copy may stay', () => {
    expect(resolveWithdrawReceiveLabel('£100.00', 100, 0, format)).toBe('£100.00');
  });

  it('a stated non-zero fee renders the net — never the full amount', () => {
    expect(resolveWithdrawReceiveLabel('£100.00', 100, 2.5, format)).toBe('£97.50');
    // The full-amount label is structurally unreachable for a non-zero fee:
    // the derivation returns the net, so no render path can echo the total.
    expect(resolveWithdrawReceiveLabel('£100.00', 100, 0.01, format)).toBe('£99.99');
  });

  it('a fee larger than the amount floors at zero — never a negative receive', () => {
    expect(resolveWithdrawReceiveLabel('£1.00', 1, 5, format)).toBe('£0.00');
  });
});