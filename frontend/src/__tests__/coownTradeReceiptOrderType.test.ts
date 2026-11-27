import { describe, expect, it } from 'vitest';
import { getCoOwnReceiptOrderTypeKey } from '../components/coown/CoOwnTradeReceipt';

describe('Co-Own receipt order type vocabulary', () => {
  it.each([
    ['market', 'market'],
    ['limit', 'limit'],
    ['protected_instant', 'protectedMarket'],
    ['protected_market', 'protectedMarket'],
  ] as const)('maps %s to its copy key', (orderType, expectedKey) => {
    expect(getCoOwnReceiptOrderTypeKey(orderType)).toBe(expectedKey);
  });

  // The alias is the point: the legacy ticket name and the backend instruction
  // are one thing to the reader, and one entry in the vocabulary.
  it('resolves the legacy alias and the current instruction to one key', () => {
    expect(getCoOwnReceiptOrderTypeKey('protected_instant'))
      .toBe(getCoOwnReceiptOrderTypeKey('protected_market'));
  });
});
