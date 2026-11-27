import { ApiRequestError, parseApiError } from '../lib/apiClient';
import type { getOrderReturnCase, RequestReturnInput, requestReturn, ReturnCase } from '../services/returnsApi';
import type { SupportTicket, SupportTicketDraft } from '../services/supportApi';

export interface ConfirmedOrderReturn {
  id: string;
  stepInEligibleAt?: string | null;
}

export interface OrderSupportAttempt {
  ticket: SupportTicketDraft;
  idempotencyKey: string;
  returnInput?: RequestReturnInput;
  confirmedReturn?: ConfirmedOrderReturn;
}

type SubmissionStage = 'return' | 'ticket';

export type OrderSupportResult =
  | { kind: 'complete'; attempt: OrderSupportAttempt; ticketId: string }
  | { kind: 'return-on-file'; attempt: OrderSupportAttempt }
  | { kind: 'unconfirmed'; attempt: OrderSupportAttempt; stage: SubmissionStage }
  | { kind: 'blocked'; attempt: OrderSupportAttempt; ticketId: string | null }
  | { kind: 'rejected'; attempt: OrderSupportAttempt; stage: SubmissionStage; error: unknown };

interface OrderSupportDependencies {
  requestReturn: typeof requestReturn;
  readReturn: typeof getOrderReturnCase;
  createTicket: (ticket: SupportTicketDraft, idempotencyKey: string) => Promise<string>;
  readTickets: (orderId: string) => Promise<SupportTicket[]>;
}

function detailString(error: unknown, field: string): string | null {
  if (!(error instanceof ApiRequestError) || !error.details || typeof error.details !== 'object') return null;
  const value = (error.details as Record<string, unknown>)[field];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function isUnconfirmed(error: unknown): boolean {
  const { status } = parseApiError(error);
  return status === undefined || status === 408 || status >= 500;
}

function matchesTicket(ticket: SupportTicket, draft: SupportTicketDraft): boolean {
  return ticket.orderId === draft.orderId &&
    ticket.topicId === draft.topicId &&
    ticket.topicLabel === draft.topicLabel &&
    ticket.details === draft.details &&
    JSON.stringify(ticket.evidenceMediaUrls ?? []) === JSON.stringify(draft.evidenceMediaUrls ?? []);
}

function matchesReturn(current: ReturnCase, draft: RequestReturnInput): boolean {
  return current.reason === draft.reason &&
    (current.description ?? '') === (draft.description ?? '') &&
    current.requestedAmountGbp === (draft.requestedAmountGbp ?? null) &&
    JSON.stringify(current.evidence?.map((item) => item.mediaUrl) ?? []) === JSON.stringify(draft.evidenceMediaUrls ?? []);
}

/**
 * The return case and the private support request have separate lifecycles.
 * Keep the server's case reference and the exact ticket command across retries.
 */
export async function submitOrderSupportAttempt(
  initial: OrderSupportAttempt,
  deps: OrderSupportDependencies,
  options: { checkReturnFirst?: boolean; onReturnConfirmed?: (attempt: OrderSupportAttempt) => void } = {},
): Promise<OrderSupportResult> {
  let attempt = initial;
  const { orderId } = attempt.ticket;
  const returnInput = initial.returnInput;

  const confirmReturn = (confirmedReturn: ConfirmedOrderReturn) => {
    attempt = { ...attempt, confirmedReturn };
    options.onReturnConfirmed?.(attempt);
  };

  const checkReturn = async () => {
    const record = await deps.readReturn(orderId);
    if (!record) return 'absent';
    const current = record.returnCase;
    if (current.orderId !== orderId || current.status === 'closed') return 'historical';
    confirmReturn({ id: current.id, stepInEligibleAt: current.stepInEligibleAt });
    return returnInput && matchesReturn(current, returnInput) ? 'confirmed' : 'occupied';
  };

  if (returnInput && !attempt.confirmedReturn) {
    if (options.checkReturnFirst) {
      const result = await checkReturn().catch(() => 'unavailable');
      if (result === 'occupied') return { kind: 'return-on-file', attempt };
      if (result === 'unavailable') {
        return { kind: 'unconfirmed', attempt, stage: 'return' };
      }
    }
    if (!attempt.confirmedReturn) {
      try {
        const result = await deps.requestReturn(orderId, returnInput, attempt.idempotencyKey);
        if (!result.returnCaseId) throw new Error('Missing return case ID');
        confirmReturn({ id: result.returnCaseId, stepInEligibleAt: result.stepInEligibleAt });
      } catch (error) {
        const { status, code } = parseApiError(error);
        const existingId = detailString(error, 'returnCaseId');
        // Older servers returned the case ID and status without an error code.
        if (status === 409 && existingId && (code === 'RETURN_ALREADY_OPEN' ||
          (code === null && detailString(error, 'status') !== null))) {
          confirmReturn({ id: existingId });
          return { kind: 'return-on-file', attempt };
        } else if (isUnconfirmed(error)) {
          const checked = await checkReturn().catch(() => 'unavailable');
          if (checked === 'occupied') return { kind: 'return-on-file', attempt };
          if (checked !== 'confirmed') {
            return { kind: 'unconfirmed', attempt, stage: 'return' };
          }
        } else {
          return { kind: 'rejected', attempt, stage: 'return', error };
        }
      }
    }
  }

  try {
    const ticketId = await deps.createTicket(attempt.ticket, attempt.idempotencyKey);
    if (!ticketId) throw new Error('Missing support ticket ID');
    return { kind: 'complete', attempt, ticketId };
  } catch (error) {
    const alreadyOpen = parseApiError(error).code === 'RESOLUTION_ALREADY_OPEN';
    if (!alreadyOpen && !isUnconfirmed(error)) {
      return { kind: 'rejected', attempt, stage: 'ticket', error };
    }

    const tickets = await deps.readTickets(orderId).catch(() => []);
    const open = tickets.filter((ticket) => ticket.orderId === orderId && ticket.status === 'open');
    const identical = open.find((ticket) => matchesTicket(ticket, attempt.ticket));
    if (identical) return { kind: 'complete', attempt, ticketId: identical.id };

    const existingId = open[0]?.id ?? (alreadyOpen ? detailString(error, 'ticketId') : null);
    if (existingId || alreadyOpen) {
      return { kind: 'blocked', attempt, ticketId: existingId };
    }
    return { kind: 'unconfirmed', attempt, stage: 'ticket' };
  }
}
