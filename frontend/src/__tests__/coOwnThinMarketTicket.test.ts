import { describe, expect, it } from 'vitest';
import { getCoOwnBuyOrderCap, getCoOwnMaxOrderDisplayValue, shouldUseThinMarketConcierge } from '../utils/coOwnTradeTicket';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Co-Own buy quantity cap', () => {
  it('lets an empty-book limit buy use the server policy cap for a resting order', () => {
    expect(getCoOwnBuyOrderCap('limit', 100, 0)).toBe(100);
  });

  it('keeps protected-instant buys capped by executable asks', () => {
    expect(getCoOwnBuyOrderCap('protected_instant', 100, 0)).toBe(0);
    expect(getCoOwnBuyOrderCap('protected_market', 100, 0)).toBe(0);
    expect(getCoOwnBuyOrderCap('protected_instant', 100, 12)).toBe(12);
    expect(getCoOwnBuyOrderCap('protected_instant', 5, 12)).toBe(5);
  });

  it('fails closed on malformed market depth and rejects invalid policy caps', () => {
    expect(getCoOwnBuyOrderCap('protected_instant', 100, Number.NaN)).toBe(0);
    expect(getCoOwnBuyOrderCap('limit', Number.NaN, 0)).toBe(0);
  });

  it('keeps an unknown sell maximum distinct from a confirmed zero', () => {
    expect(getCoOwnMaxOrderDisplayValue(0, false)).toBeNull();
    expect(getCoOwnMaxOrderDisplayValue(0, true)).toBe(0);
    expect(getCoOwnMaxOrderDisplayValue(7, true)).toBe(7);
  });

  it('uses the policy max for the composer max row and labels depth separately', () => {
    const screen = readFileSync(resolve(__dirname, '../screens/TradeScreen.tsx'), 'utf8');
    const composer = readFileSync(resolve(__dirname, '../components/coown/CoOwnTradeComposer.tsx'), 'utf8');
    expect(screen).toContain('getCoOwnBuyOrderCap(ticketOrderType, maxOrderUnits, executableUnits)');
    expect(composer).toContain("isBuy ? 'Executable now' : 'Available to sell'");
    expect(composer).toContain("maxForSide === null ? 'Unavailable' : formatFullCount(maxForSide)");
  });
});

describe('Co-Own thin-market action selection', () => {
  it.each(['buy', 'sell'] as const)(
    'keeps limit %s review reachable with an empty book',
    (side) => {
      expect(shouldUseThinMarketConcierge({
        side,
        orderMode: 'limit',
        isPrimaryOffering: false,
        bidLevelCount: 0,
        askLevelCount: 0,
      })).toBe(false);
    },
  );

  it.each(['buy', 'sell'] as const)(
    'preserves protected-instant concierge behavior for empty %s-side opposite depth',
    (side) => {
      expect(shouldUseThinMarketConcierge({
        side,
        orderMode: 'protected_instant',
        isPrimaryOffering: false,
        bidLevelCount: 0,
        askLevelCount: 0,
      })).toBe(true);
    },
  );

  it.each(['buy', 'sell'] as const)('treats protected_market as the protected-instant %s alias', (side) => {
    expect(shouldUseThinMarketConcierge({
      side,
      orderMode: 'protected_market',
      isPrimaryOffering: false,
      bidLevelCount: 0,
      askLevelCount: 0,
    })).toBe(true);
  });

  it.each([
    { side: 'buy', bidLevelCount: 0, askLevelCount: 2 },
    { side: 'sell', bidLevelCount: 3, askLevelCount: 0 },
  ] as const)('keeps protected-instant review available when opposite depth exists', (input) => {
    expect(shouldUseThinMarketConcierge({
      ...input,
      orderMode: 'protected_instant',
      isPrimaryOffering: false,
    })).toBe(false);
  });

  it('leaves the primary offering path unchanged', () => {
    expect(shouldUseThinMarketConcierge({
      side: 'buy',
      orderMode: 'protected_instant',
      isPrimaryOffering: true,
      bidLevelCount: 0,
      askLevelCount: 0,
    })).toBe(false);
  });
});
