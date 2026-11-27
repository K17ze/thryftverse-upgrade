import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson: api.fetchJson }));

import { getSupportTicket, updateSupportTicketStatus } from './supportApi';

const ticket = {
  id: 'ticket-a',
  orderId: 'order-a',
  topicId: 'delivery',
  topicLabel: 'Delivery',
  details: 'Parcel has not arrived.',
  status: 'open' as const,
  evidenceMediaUrls: [],
  createdAt: '2026-01-01T12:00:00.000Z',
  updatedAt: '2026-01-02T12:00:00.000Z',
};

describe('support ticket API', () => {
  beforeEach(() => vi.clearAllMocks());

  it('resolves a direct ticket ID from the existing owner-scoped, unpaginated collection', async () => {
    api.fetchJson.mockResolvedValue({ ok: true, tickets: [ticket] });

    await expect(getSupportTicket('ticket-a')).resolves.toEqual(ticket);
    await expect(getSupportTicket('ticket-missing')).resolves.toBeNull();
    expect(api.fetchJson).toHaveBeenCalledWith('/support/tickets');
  });

  it('returns the canonical ticket from the status mutation response', async () => {
    const updated = { ...ticket, status: 'closed' as const, updatedAt: '2026-01-03T12:00:00.000Z' };
    api.fetchJson.mockResolvedValue({ ok: true, ticket: updated });

    await expect(updateSupportTicketStatus('ticket-a', 'closed')).resolves.toEqual(updated);
    expect(api.fetchJson).toHaveBeenCalledWith('/support/tickets/ticket-a/status', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'closed' }),
    });
  });

  it('refreshes the owner-scoped ticket collection for legacy status-only PATCH responses', async () => {
    const updated = { ...ticket, status: 'closed' as const, updatedAt: '2026-01-03T12:00:00.000Z' };
    api.fetchJson
      .mockResolvedValueOnce({ ok: true, ticketId: 'ticket-a', status: 'closed' })
      .mockResolvedValueOnce({ ok: true, tickets: [updated] });

    await expect(updateSupportTicketStatus('ticket-a', 'closed')).resolves.toEqual(updated);
    expect(api.fetchJson).toHaveBeenNthCalledWith(1, '/support/tickets/ticket-a/status', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'closed' }),
    });
    expect(api.fetchJson).toHaveBeenNthCalledWith(2, '/support/tickets');
  });

  it('does not return an undefined ticket if legacy refresh cannot find the updated record', async () => {
    api.fetchJson
      .mockResolvedValueOnce({ ok: true, ticketId: 'ticket-a', status: 'closed' })
      .mockResolvedValueOnce({ ok: true, tickets: [] });

    await expect(updateSupportTicketStatus('ticket-a', 'closed')).rejects.toThrow(
      'Updated support ticket could not be refreshed.',
    );
  });
});
