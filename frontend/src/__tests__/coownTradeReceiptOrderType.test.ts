import { describe, expect, it } from 'vitest';
import { getCoOwnReceiptOrderTypeLabel } from '../components/coown/CoOwnTradeReceipt';

describe('Co-Own receipt order type copy', () => {
  it.each([
    ['market', 'Market order'],
    ['limit', 'Limit order'],
    ['protected_instant', 'Protected market'],
    ['protected_market', 'Protected market'],
  ] as const)('labels %s distinctly', (orderType, expectedLabel) => {
    expect(getCoOwnReceiptOrderTypeLabel(orderType)).toBe(expectedLabel);
  });
});
