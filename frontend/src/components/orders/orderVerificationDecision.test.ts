import { describe, expect, it } from 'vitest';
import { orderVerificationDecisionAvailability } from './orderVerificationDecision';
import type { OrderVerificationRecord } from '../../services/commerceApi';

const NOW = Date.parse('2026-11-01T12:00:00Z');

function record(overrides: Partial<OrderVerificationRecord> = {}): OrderVerificationRecord {
  return {
    recordId: 'ver_1',
    path: 'remote_check',
    status: 'verdict_recorded',
    method: 'remote_expert',
    verdict: 'differs_acceptable',
    verdictNotes: null,
    authenticityResult: 'authentic',
    buyerDecisionDueAt: '2026-11-02T12:00:00Z',
    buyerDecision: null,
    buyerDecidedAt: null,
    certificateId: null,
    dispatchReleasedAt: null,
    ...overrides,
  };
}

describe('orderVerificationDecisionAvailability', () => {
  it('offers the decision for an open differs_* window and states the hours left', () => {
    const result = orderVerificationDecisionAvailability(record(), NOW);

    expect(result.reason).toBe('open');
    expect(result.available).toBe(true);
    expect(result.title).toContain('differs slightly');
    expect(result.detail).toContain('24h');
  });

  it('distinguishes a drastic difference in the headline', () => {
    const result = orderVerificationDecisionAvailability(
      record({ verdict: 'differs_drastically' }),
      NOW
    );

    expect(result.available).toBe(true);
    expect(result.title).toContain('differs substantially');
  });

  it('closes the actions once the deadline has passed', () => {
    const result = orderVerificationDecisionAvailability(
      record({ buyerDecisionDueAt: '2026-11-01T11:59:00Z' }),
      NOW
    );

    expect(result.reason).toBe('window_closed');
    expect(result.available).toBe(false);
    expect(result.detail).toContain('automatic');
  });

  it('never offers a decision on a matches verdict', () => {
    const result = orderVerificationDecisionAvailability(record({ verdict: 'matches' }), NOW);

    expect(result.reason).toBe('not_differs');
    expect(result.available).toBe(false);
    expect(result.title).toBeNull();
  });

  it('reports an already recorded decision and what it was', () => {
    const accepted = orderVerificationDecisionAvailability(
      record({ buyerDecision: 'accepted', buyerDecidedAt: '2026-11-01T10:00:00Z' }),
      NOW
    );
    const refunded = orderVerificationDecisionAvailability(
      record({ buyerDecision: 'refund_requested', buyerDecidedAt: '2026-11-01T10:00:00Z' }),
      NOW
    );

    expect(accepted.reason).toBe('already_decided');
    expect(accepted.available).toBe(false);
    expect(accepted.detail).toContain('accepted');
    expect(refunded.detail).toContain('refund');
  });

  it('stays decidable when the server sent no deadline', () => {
    // Inventing a deadline would be a false clock; the server still accepts the
    // decision until it closes the window itself.
    const result = orderVerificationDecisionAvailability(
      record({ buyerDecisionDueAt: null }),
      NOW
    );

    expect(result.reason).toBe('open');
    expect(result.available).toBe(true);
    expect(result.dueAt).toBeNull();
  });

  it('returns no_record for an order without a verification record', () => {
    const result = orderVerificationDecisionAvailability(null, NOW);

    expect(result.reason).toBe('no_record');
    expect(result.available).toBe(false);
    expect(result.title).toBeNull();
  });

  it('carries the inspector note into the detail when one exists', () => {
    const result = orderVerificationDecisionAvailability(
      record({ verdictNotes: 'Sole scuffed at the heel.' }),
      NOW
    );

    expect(result.detail).toContain('Sole scuffed at the heel.');
  });
});
