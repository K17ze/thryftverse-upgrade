import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../lib/apiClient';
import type { ReturnCaseRead } from '../services/returnsApi';
import type { SupportTicket } from '../services/supportApi';
import { submitOrderSupportAttempt, type OrderSupportAttempt } from '../utils/orderSupportSubmission';

const attempt: OrderSupportAttempt = {
  ticket: {
    orderId: 'order-1',
    topicId: 'return',
    topicLabel: 'Request a return',
    details: 'The heel arrived broken.',
    evidenceMediaUrls: ['https://example.test/owned-photo'],
  },
  idempotencyKey: '28d4c3b7-ab31-49ab-ba53-4210528f8e82',
  returnInput: { reason: 'damaged', description: 'The heel arrived broken.' },
};

const returnReference = { id: 'return-1', stepInEligibleAt: '2026-11-25T14:00:00Z' };

function dependencies() {
  return {
    requestReturn: vi.fn().mockResolvedValue({
      returnCaseId: returnReference.id,
      stepInEligibleAt: returnReference.stepInEligibleAt,
    }),
    readReturn: vi.fn().mockResolvedValue(null),
    createTicket: vi.fn().mockResolvedValue('ticket-1'),
    readTickets: vi.fn().mockResolvedValue([]),
  };
}

function observedReturn(status: 'requested' | 'closed' = 'requested', description = 'The heel arrived broken.'): ReturnCaseRead {
  return {
    returnCase: {
      ...returnReference, orderId: attempt.ticket.orderId, status, reason: 'damaged', description,
      buyerId: 'buyer-1', sellerId: 'seller-1', basis: 'statutory', evidence: [],
      returnWindowDeadline: null, returnCarrier: null, returnTrackingNumber: null, returnLabelUrl: null,
      inspectionNotes: null, inspectionCondition: null, proposedRemedy: null, remedyAmountGbp: null,
      requestedAmountGbp: null, resolutionNotes: null, resolvedAt: null,
      appealReason: null, appealedAt: null, operatorId: null, operatorReason: null,
      createdAt: '2026-11-21T14:00:00Z', updatedAt: '2026-11-21T14:00:00Z',
    },
    events: [],
  };
}

function observedTicket(draft: Partial<SupportTicket> = {}): SupportTicket {
  return {
    ...attempt.ticket,
    id: 'ticket-1',
    status: 'open',
    createdAt: '2026-11-21T14:00:00Z',
    updatedAt: '2026-11-21T14:00:00Z',
    ...draft,
  };
}

describe('order support return and ticket handoffs', () => {
  it.each(['RETURN_NOT_AVAILABLE', 'RETURN_WINDOW_EXPIRED'])('does not create a ticket after %s', async (code) => {
    const deps = dependencies();
    deps.requestReturn.mockRejectedValue(new ApiRequestError('Not eligible', 409, { code }));
    expect(await submitOrderSupportAttempt(attempt, deps)).toMatchObject({ kind: 'rejected', stage: 'return' });
    expect(deps.createTicket).not.toHaveBeenCalled();
    expect(deps.readReturn).not.toHaveBeenCalled();
  });

  it.each(['RETURN_ALREADY_OPEN', undefined])('recovers the existing case from its exact 409 payload (%s)', async (code) => {
    const deps = dependencies();
    deps.requestReturn.mockRejectedValue(new ApiRequestError('Case exists', 409, {
      code,
      returnCaseId: 'return-existing',
      status: 'requested',
    }));
    expect(await submitOrderSupportAttempt(attempt, deps)).toMatchObject({
      kind: 'return-on-file',
      attempt: { confirmedReturn: { id: 'return-existing' } },
    });
    expect(deps.createTicket).not.toHaveBeenCalled();
  });

  it('keeps a confirmed return visible and retries only the frozen ticket command', async () => {
    const deps = dependencies();
    deps.createTicket.mockRejectedValueOnce(new ApiRequestError('Unavailable', 503));
    const onReturnConfirmed = vi.fn();
    const result = await submitOrderSupportAttempt(attempt, deps, { onReturnConfirmed });
    expect(result).toMatchObject({ kind: 'unconfirmed', stage: 'ticket', attempt: { confirmedReturn: returnReference } });
    expect(onReturnConfirmed).toHaveBeenCalledBefore(deps.createTicket);

    expect(await submitOrderSupportAttempt(result.attempt, deps)).toMatchObject({
      kind: 'complete',
      ticketId: 'ticket-1',
      attempt: { confirmedReturn: returnReference },
    });
    expect(deps.requestReturn).toHaveBeenCalledTimes(1);
    expect(deps.createTicket.mock.calls).toEqual([
      [attempt.ticket, attempt.idempotencyKey],
      [attempt.ticket, attempt.idempotencyKey],
    ]);
  });

  it('reads an owned return after a lost response and advances with its server ID', async () => {
    const deps = dependencies();
    deps.requestReturn.mockRejectedValue(new ApiRequestError('Disconnected'));
    deps.readReturn.mockResolvedValue(observedReturn());
    expect(await submitOrderSupportAttempt(attempt, deps)).toMatchObject({
      kind: 'complete',
      attempt: { confirmedReturn: returnReference },
    });
    expect(deps.readReturn).toHaveBeenCalledWith(attempt.ticket.orderId);
    expect(deps.requestReturn).toHaveBeenCalledTimes(1);
  });

  it('surfaces an unconfirmed return and checks its record before retrying', async () => {
    const deps = dependencies();
    deps.requestReturn.mockRejectedValueOnce(new ApiRequestError('Disconnected'));
    const result = await submitOrderSupportAttempt(attempt, deps);
    expect(result).toMatchObject({ kind: 'unconfirmed', stage: 'return' });
    expect(deps.createTicket).not.toHaveBeenCalled();

    deps.readReturn.mockResolvedValueOnce(observedReturn());
    expect(await submitOrderSupportAttempt(result.attempt, deps, { checkReturnFirst: true })).toMatchObject({
      kind: 'complete',
      attempt: { confirmedReturn: returnReference },
    });
    expect(deps.requestReturn).toHaveBeenCalledTimes(1);
  });

  it('does not mistake a historical closed case for a confirmed new return', async () => {
    const deps = dependencies();
    deps.requestReturn.mockRejectedValue(new ApiRequestError('Disconnected'));
    deps.readReturn.mockResolvedValue(observedReturn('closed'));
    expect(await submitOrderSupportAttempt(attempt, deps)).toMatchObject({ kind: 'unconfirmed', stage: 'return' });
    expect(deps.createTicket).not.toHaveBeenCalled();
  });

  it('links a different occupying return without carrying the new money request into a ticket', async () => {
    const deps = dependencies();
    deps.requestReturn.mockRejectedValue(new ApiRequestError('Disconnected'));
    deps.readReturn.mockResolvedValue(observedReturn('requested', 'A different return description.'));
    expect(await submitOrderSupportAttempt(attempt, deps)).toMatchObject({
      kind: 'return-on-file',
      attempt: { confirmedReturn: returnReference },
    });
    expect(deps.createTicket).not.toHaveBeenCalled();
  });

  it('replays the same return key if the latest case read cannot identify the attempt', async () => {
    const deps = dependencies();
    deps.requestReturn.mockRejectedValueOnce(new ApiRequestError('Disconnected'));
    const result = await submitOrderSupportAttempt(attempt, deps);
    deps.readReturn.mockResolvedValueOnce(observedReturn('closed'));
    expect(await submitOrderSupportAttempt(result.attempt, deps, { checkReturnFirst: true })).toMatchObject({ kind: 'complete' });
    expect(deps.requestReturn.mock.calls).toEqual([
      [attempt.ticket.orderId, attempt.returnInput, attempt.idempotencyKey],
      [attempt.ticket.orderId, attempt.returnInput, attempt.idempotencyKey],
    ]);
  });

  it('recovers a matching ticket when the write response was lost', async () => {
    const deps = dependencies();
    deps.createTicket.mockRejectedValue(new ApiRequestError('Disconnected'));
    deps.readTickets.mockResolvedValue([observedTicket()]);
    expect(await submitOrderSupportAttempt(attempt, deps)).toMatchObject({
      kind: 'complete',
      ticketId: 'ticket-1',
    });
    expect(deps.readTickets).toHaveBeenCalledWith(attempt.ticket.orderId);
  });

  it('keeps a different open ticket separate and returns its real reference', async () => {
    const deps = dependencies();
    deps.createTicket.mockRejectedValue(new ApiRequestError('Open ticket', 409, {
      code: 'RESOLUTION_ALREADY_OPEN',
      ticketId: 'other-ticket',
    }));
    deps.readTickets.mockResolvedValue([observedTicket({ id: 'other-ticket', details: 'An earlier issue.' })]);
    expect(await submitOrderSupportAttempt(attempt, deps)).toMatchObject({
      kind: 'blocked',
      ticketId: 'other-ticket',
      attempt: { confirmedReturn: returnReference },
    });
  });
});
