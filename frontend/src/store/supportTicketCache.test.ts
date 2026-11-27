import { describe, expect, it } from 'vitest';
import { upsertSupportTicket } from './supportTicketCache';

const ticket = (id: string, status: string) => ({ id, status, updatedAt: status });

describe('upsertSupportTicket', () => {
  it('replaces the matching canonical ticket and keeps all unrelated entries', () => {
    const first = ticket('ticket-a', 'open');
    const other = ticket('ticket-b', 'open');
    const updated = ticket('ticket-a', 'closed');

    expect(upsertSupportTicket([first, other], updated)).toEqual([updated, other]);
  });

  it('adds a cold-route ticket without clearing the existing cache', () => {
    const other = ticket('ticket-b', 'open');
    const updated = ticket('ticket-a', 'closed');

    expect(upsertSupportTicket([other], updated)).toEqual([other, updated]);
  });
});
