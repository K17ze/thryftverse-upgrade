import { describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({ fetchJson }));

import { fetchNotificationEvents } from '@/lib/api/services/notifications';

describe('notification actionability from the server', () => {
  it('honours explicit true and false and falls back only when the field is absent', async () => {
    const base = {
      eventType: 'auction_outbid', title: 'Outbid', body: 'A higher bid was placed',
      createdAt: '2026-11-05T12:00:00Z', route: { screen: 'Offers' },
    };
    fetchJson.mockResolvedValueOnce({ ok: true, nextCursor: null, items: [
      { ...base, id: 'cleared', requiresAction: false },
      { ...base, id: 'action', requiresAction: true },
      { ...base, id: 'legacy' },
    ] });

    const { entries } = await fetchNotificationEvents();
    expect(entries[0]).toMatchObject({ id: 'cleared', href: '/offers' });
    expect(entries[0]?.requiresAction).toBeUndefined();
    expect(entries[0]?.actionLabel).toBeUndefined();
    expect(entries[1]).toMatchObject({ id: 'action', requiresAction: true, actionLabel: 'Bid again' });
    expect(entries[2]).toMatchObject({ id: 'legacy', requiresAction: true, actionLabel: 'Bid again' });
  });
});
