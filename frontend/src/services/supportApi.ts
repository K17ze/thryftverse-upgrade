import { fetchJson } from '../lib/apiClient';

export interface SupportTicket {
  id: string;
  orderId: string;
  topicId: string;
  topicLabel: string;
  details: string;
  status: 'open' | 'resolved' | 'closed';
  evidenceMediaUrls?: string[];
  createdAt: string;
  updatedAt: string;
}

export type SupportTicketDraft = Pick<SupportTicket,
  'orderId' | 'topicId' | 'topicLabel' | 'details' | 'evidenceMediaUrls'>;

interface CreateSupportTicketResponse {
  ok: true;
  ticket: SupportTicket;
}

interface ListSupportTicketsResponse {
  ok: true;
  tickets: SupportTicket[];
}

interface UpdateSupportTicketStatusResponse {
  ok: true;
  ticket?: SupportTicket;
  /** Fields returned by deployments predating the canonical-ticket response. */
  ticketId?: string;
  status?: SupportTicket['status'];
}

export async function createSupportTicket(
  orderId: string,
  topicId: string,
  topicLabel: string,
  details: string,
  evidenceMediaUrls?: string[],
  idempotencyKey?: string,
): Promise<SupportTicket> {
  const res = await fetchJson<CreateSupportTicketResponse>('/support/tickets', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    body: JSON.stringify({ orderId, topicId, topicLabel, details, evidenceMediaUrls }),
  });
  return res.ticket;
}

export async function listSupportTickets(): Promise<SupportTicket[]> {
  const res = await fetchJson<ListSupportTicketsResponse>('/support/tickets');
  return res.tickets;
}

/**
 * Load one ticket through the existing authenticated, owner-scoped collection
 * endpoint. GET /support/tickets is unpaginated, so absence is definitive for
 * the signed-in owner rather than a page miss.
 */
export async function getSupportTicket(ticketId: string): Promise<SupportTicket | null> {
  const tickets = await listSupportTickets();
  return tickets.find((ticket) => ticket.id === ticketId) ?? null;
}

export async function listSupportTicketsForOrder(orderId: string): Promise<SupportTicket[]> {
  const res = await fetchJson<ListSupportTicketsResponse>(`/support/tickets/order/${encodeURIComponent(orderId)}`);
  return res.tickets;
}

export async function updateSupportTicketStatus(
  ticketId: string,
  status: SupportTicket['status']
): Promise<SupportTicket> {
  const res = await fetchJson<UpdateSupportTicketStatusResponse>(`/support/tickets/${ticketId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  if (res.ticket) {
    if (res.ticket.id !== ticketId || res.ticket.status !== status) {
      throw new Error('Support ticket status response did not match the requested update.');
    }
    return res.ticket;
  }

  // Older deployed servers return only `{ ok, ticketId, status }`. Fetch the
  // owner-scoped, unpaginated collection to recover the canonical record
  // instead of letting callers apply an undefined or fabricated ticket.
  const updated = await getSupportTicket(ticketId);
  if (!updated || updated.status !== status) {
    throw new Error('Updated support ticket could not be refreshed.');
  }
  return updated;
}
