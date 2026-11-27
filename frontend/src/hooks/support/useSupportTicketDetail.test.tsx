import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupportTicket } from '../../services/supportApi';
import type { SupportTicket as CachedSupportTicket } from '../../store/useStore';

const api = vi.hoisted(() => ({
  getSupportTicket: vi.fn(),
  updateCachedTicketStatus: vi.fn(),
}));

vi.mock('../../services/supportApi', () => api);
vi.mock('../../store/useStore', () => ({
  useStore: (selector: (state: { updateSupportTicketStatus: typeof api.updateCachedTicketStatus }) => unknown) =>
    selector({ updateSupportTicketStatus: api.updateCachedTicketStatus }),
}));

import { useSupportTicketDetail } from './useSupportTicketDetail';

function renderHook(ticketId: string) {
  const result = { current: undefined as unknown as ReturnType<typeof useSupportTicketDetail> };
  function Probe({ id }: { id: string }) {
    result.current = useSupportTicketDetail(id);
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe id={ticketId} />); });
  return {
    result,
    rerender: (id: string) => act(() => renderer.update(<Probe id={id} />)),
  };
}

async function flushEffects() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

const ticket = (id: string, status: SupportTicket['status'] = 'open'): SupportTicket => ({
  id,
  orderId: 'order-1',
  topicId: 'delivery',
  topicLabel: 'Delivery',
  details: 'The parcel is late.',
  status,
  evidenceMediaUrls: [],
  createdAt: '2026-01-01T12:00:00.000Z',
  updatedAt: '2026-01-02T12:00:00.000Z',
});

describe('useSupportTicketDetail', () => {
  beforeEach(() => vi.clearAllMocks());

  it('hydrates a direct ticket route from the authenticated ticket service without a warm store', async () => {
    api.getSupportTicket.mockResolvedValue(ticket('ticket-a'));

    const { result } = renderHook('ticket-a');

    await flushEffects();
    expect(result.current.ticket?.id).toBe('ticket-a');
    expect(result.current.loading).toBe(false);
    expect(result.current.loadError).toBe(false);
    expect(api.getSupportTicket).toHaveBeenCalledWith('ticket-a');
  });

  it('keeps an absent owner-scoped record distinct from a failed request', async () => {
    api.getSupportTicket.mockResolvedValue(null);

    const { result } = renderHook('missing');

    await flushEffects();
    expect(result.current.loading).toBe(false);
    expect(result.current.ticket).toBeNull();
    expect(result.current.loadError).toBe(false);
  });

  it('can retry a failed cold load', async () => {
    api.getSupportTicket.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(ticket('ticket-a'));
    const { result } = renderHook('ticket-a');

    await flushEffects();
    expect(result.current.loadError).toBe(true);
    await act(async () => { await result.current.retry(); });
    expect(result.current.ticket?.id).toBe('ticket-a');
    expect(result.current.loadError).toBe(false);
  });

  it('ignores an older route request that resolves after the route ID changes', async () => {
    let resolveOld!: (value: SupportTicket | null) => void;
    api.getSupportTicket.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    api.getSupportTicket.mockResolvedValueOnce(ticket('ticket-b'));
    const { result, rerender } = renderHook('ticket-a');

    rerender('ticket-b');
    await flushEffects();
    expect(result.current.ticket?.id).toBe('ticket-b');
    await act(async () => { resolveOld(ticket('ticket-a')); });
    expect(result.current.ticket?.id).toBe('ticket-b');
  });

  it('uses the server ticket returned by a successful status mutation', async () => {
    api.getSupportTicket.mockResolvedValue(ticket('ticket-a'));
    api.updateCachedTicketStatus.mockResolvedValue({
      ...ticket('ticket-a', 'closed'),
      createdAt: Date.parse('2026-01-01T12:00:00.000Z'),
      updatedAt: Date.parse('2026-01-03T12:00:00.000Z'),
    });
    const { result } = renderHook('ticket-a');
    await flushEffects();
    expect(result.current.ticket?.status).toBe('open');

    await act(async () => { await result.current.changeStatus('closed'); });
    expect(api.updateCachedTicketStatus).toHaveBeenCalledWith('ticket-a', 'closed');
    expect(result.current.ticket?.status).toBe('closed');
    expect(result.current.ticket?.updatedAt).toBe('2026-01-03T12:00:00.000Z');
  });

  it('prevents concurrent status taps from issuing duplicate mutations', async () => {
    api.getSupportTicket.mockResolvedValue(ticket('ticket-a'));
    let resolveMutation!: (value: CachedSupportTicket) => void;
    api.updateCachedTicketStatus.mockImplementationOnce(() => new Promise((resolve) => { resolveMutation = resolve; }));
    const { result } = renderHook('ticket-a');
    await flushEffects();

    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    await act(async () => {
      first = result.current.changeStatus('closed');
      second = result.current.changeStatus('closed');
      expect(await second).toBe(false);
      resolveMutation({
        ...ticket('ticket-a', 'closed'),
        createdAt: Date.parse('2026-01-01T12:00:00.000Z'),
        updatedAt: Date.parse('2026-01-03T12:00:00.000Z'),
      });
      expect(await first).toBe(true);
    });
    expect(api.updateCachedTicketStatus).toHaveBeenCalledTimes(1);
  });
});
