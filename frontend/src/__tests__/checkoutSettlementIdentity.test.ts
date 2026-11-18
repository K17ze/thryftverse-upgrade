import { describe, expect, it } from 'vitest';
import { checkoutSettlementOrderId } from '../utils/checkoutFlow';

describe('checkout settlement order identity', () => {
  it('uses the current order for a newly created checkout', () => {
    expect(checkoutSettlementOrderId('order-created', undefined)).toBe('order-created');
  });

  it('retains the route-bound order when a checkout resumes after interruption', () => {
    expect(checkoutSettlementOrderId(null, 'order-resumed')).toBe('order-resumed');
  });

  it('prefers the current order when both identities are present', () => {
    expect(checkoutSettlementOrderId('order-current', 'order-route')).toBe('order-current');
  });

  it('returns no identifier when neither order is known', () => {
    expect(checkoutSettlementOrderId(undefined, undefined)).toBe('');
  });
});
