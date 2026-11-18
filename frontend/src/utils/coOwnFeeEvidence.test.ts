import { describe, expect, it } from 'vitest';
import { formatCoOwnFeeDisclosure, getCoOwnFeeReviewBlock, resolveCoOwnFeeEvidence } from './coOwnFeeEvidence';

describe('resolveCoOwnFeeEvidence', () => {
  it('preserves a server supplied zero as a known fee rate', () => {
    expect(resolveCoOwnFeeEvidence(0)).toEqual({ available: true, rate: 0, calculationRate: 0 });
  });

  it('preserves the backend schedule when present', () => {
    expect(resolveCoOwnFeeEvidence(0.01)).toEqual({ available: true, rate: 0.01, calculationRate: 0.01 });
  });

  it.each([null, undefined, Number.NaN, -0.01])('fails closed for invalid or missing evidence (%s)', (value) => {
    expect(resolveCoOwnFeeEvidence(value)).toEqual({ available: false, rate: null, calculationRate: 0 });
  });
});

describe('Co-Own fee review gate', () => {
  it('blocks review before reservation when fee evidence is unavailable', () => {
    const fee = resolveCoOwnFeeEvidence(undefined);
    expect(getCoOwnFeeReviewBlock(fee.rate)).toBe('Trading fee unavailable — refresh the asset before reviewing');
  });

  it('allows review for valid zero and backend supplied rates', () => {
    expect(getCoOwnFeeReviewBlock(resolveCoOwnFeeEvidence(0).rate)).toBeNull();
    expect(getCoOwnFeeReviewBlock(resolveCoOwnFeeEvidence(0.01).rate)).toBeNull();
  });
});

describe('Co-Own fee disclosure', () => {
  it('renders missing evidence as unavailable', () => {
    expect(formatCoOwnFeeDisclosure(undefined)).toBe('Unavailable');
    expect(formatCoOwnFeeDisclosure(null)).toBe('Unavailable');
  });

  it('preserves a real zero and known contract rate', () => {
    expect(formatCoOwnFeeDisclosure(0)).toBe('0.00%');
    expect(formatCoOwnFeeDisclosure(0.01)).toBe('1.00%');
    expect(formatCoOwnFeeDisclosure(0.005)).toBe('0.50%');
  });
});
