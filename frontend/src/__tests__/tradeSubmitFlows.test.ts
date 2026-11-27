import { describe, expect, it } from 'vitest';
import {
  buildTradeQuote,
  tradeConfirmationHold,
  evaluateTradeSubmit,
  isTradeSubmitEnabled,
  isEligibilityEvidenceCurrent,
} from '../utils/tradeFlow';

const ELIGIBLE = { ok: true };
const BLOCKED = { ok: false, message: 'Complete KYC verification to access Co-Own markets.' };

describe('trade submit flow decisions', () => {
  it('enables submit and executes for valid market buy', () => {
    const quote = buildTradeQuote({
      orderMode: 'market',
      side: 'buy',
      quantityInput: '3',
      limitPriceInput: '',
      marketPrice: 2,
    });

    expect(isTradeSubmitEnabled({ assetFound: true, eligibility: ELIGIBLE, quote })).toBe(true);

    const decision = evaluateTradeSubmit({
      orderMode: 'market',
      side: 'buy',
      quantityInput: '3',
      limitPriceInput: '',
      marketPrice: 2,
      assetFound: true,
      eligibility: ELIGIBLE,
      maxSellUnits: 0,
    });

    expect(decision).toEqual({
      ok: true,
      kind: 'execute',
    });
  });

  it('blocks submit when compliance fails', () => {
    const quote = buildTradeQuote({
      orderMode: 'market',
      side: 'buy',
      quantityInput: '2',
      limitPriceInput: '',
      marketPrice: 1.8,
    });

    expect(isTradeSubmitEnabled({ assetFound: true, eligibility: BLOCKED, quote })).toBe(false);

    const decision = evaluateTradeSubmit({
      orderMode: 'market',
      side: 'buy',
      quantityInput: '2',
      limitPriceInput: '',
      marketPrice: 1.8,
      assetFound: true,
      eligibility: BLOCKED,
      maxSellUnits: 0,
    });

    expect(decision.ok).toBe(false);
    expect(decision.kind).toBe('execute');
    // The server's own eligibility wording is carried through verbatim; no
    // client catalogue sentence pretends to restate it.
    expect(decision.reason).toEqual({ verbatim: BLOCKED.message });
  });

  it('queues non-crossing limit buy orders', () => {
    const decision = evaluateTradeSubmit({
      orderMode: 'limit',
      side: 'buy',
      quantityInput: '5',
      limitPriceInput: '1.90',
      marketPrice: 2,
      assetFound: true,
      eligibility: ELIGIBLE,
      maxSellUnits: 0,
    });

    expect(decision).toEqual({
      ok: true,
      kind: 'queue',
    });
  });

  it('blocks sell when holdings are insufficient', () => {
    const decision = evaluateTradeSubmit({
      orderMode: 'market',
      side: 'sell',
      quantityInput: '9',
      limitPriceInput: '',
      marketPrice: 2,
      assetFound: true,
      eligibility: ELIGIBLE,
      maxSellUnits: 4,
    });

    expect(decision).toEqual({
      ok: false,
      kind: 'execute',
      reason: { key: 'trade.blocked.insufficientUnits' },
    });
  });
});

describe('confirmation hold uses the same token and unit bands as web', () => {
  it('uses the confirmed 1ZE reservation independently of GBP quote totals', () => {
    expect(tradeConfirmationHold({ side: 'buy', reservedIze: 5000, units: 1, totalUnits: 100 }).requireHold).toBe(false);
    expect(tradeConfirmationHold({ side: 'buy', reservedIze: 5000.001, units: 1, totalUnits: 100 }).requireHold).toBe(true);
  });
  it('requires a hold above 5% of supply on either side', () => {
    for (const side of ['buy', 'sell'] as const) {
      expect(tradeConfirmationHold({ side, reservedIze: 0, units: 5, totalUnits: 100 }).requireHold).toBe(false);
      expect(tradeConfirmationHold({ side, reservedIze: 0, units: 6, totalUnits: 100 }).requireHold).toBe(true);
    }
  });
  it('does not treat unavailable supply or a non-finite token amount as a fabricated band', () => {
    expect(tradeConfirmationHold({ side: 'buy', reservedIze: NaN, units: 1, totalUnits: 0 }).requireHold).toBe(false);
  });
});

describe('server eligibility evidence scope and expiry', () => {
  const result = { expiresAt: '2026-11-11T12:00:00.000Z' };
  const now = Date.parse('2026-11-11T11:59:00.000Z');
  const scopeA = {};

  it('accepts current unexpired evidence for the matching account and asset scope', () => {
    expect(isEligibilityEvidenceCurrent(result, scopeA, scopeA, now)).toBe(true);
  });

  it('rejects evidence from another account for the same asset', () => {
    expect(isEligibilityEvidenceCurrent(result, scopeA, {}, now)).toBe(false);
  });

  it('rejects evidence reused after an A to B to A scope transition', () => {
    // Each committed route transition gets a new opaque scope token, so
    // returning to A cannot reuse evidence captured before the detour.
    const priorA = {};
    const currentA = {};
    expect(isEligibilityEvidenceCurrent(result, priorA, currentA, now)).toBe(false);
  });

  it('rejects expired, malformed, or unscoped evidence', () => {
    const scope = {};
    expect(isEligibilityEvidenceCurrent(result, scope, scope, Date.parse(result.expiresAt))).toBe(false);
    expect(isEligibilityEvidenceCurrent({ expiresAt: 'invalid' }, scope, scope, now)).toBe(false);
    expect(isEligibilityEvidenceCurrent(result, null, scope, now)).toBe(false);
  });
});
