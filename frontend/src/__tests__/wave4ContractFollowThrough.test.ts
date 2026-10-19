import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Wave-4 frontend contract follow-through: each lane below pairs a backend
 * contract that now exists with the client surface that consumes it.
 *
 *  1. GET /chat/conversations/:id/media — `before` keyset + { items,
 *     hasMore, nextCursor } page shape.
 *  2. GET /chat/conversations/:id — `mediaCount` on the detail payload.
 *  3. GET /users/:userId/orders — per-row checkoutExpiresAt /
 *     reservationId / reservationStatus feeding the "Pay by" list line.
 *  4. /wallet/convert-1ze-to-fiat — conversion.observedAt / expiresAt /
 *     validForSeconds driving a real countdown.
 *  5. GET /users/me — server `locale` winning over the on-device choice.
 */

vi.mock('../lib/apiClient', () => ({
  fetchJson: vi.fn(),
  getApiBaseUrl: vi.fn(() => 'http://localhost:3000'),
}));

import { fetchJson } from '../lib/apiClient';
import {
  fetchConversationMediaFromApi,
  fetchConversationsFromApi,
  fetchConversationFromApi,
} from '../services/chatApi';
import { resolveLanguageOptionFromLocale } from '../preferences/settingsPreferences';
import {
  formatQuoteCountdown,
  resolveQuoteRemainingMs,
} from '../components/wallet/convertViewModels';
import { resolveOrderHoldNotice } from '../utils/orderDetailLogic';
import { getReservationNoticeState } from '../components/checkout/checkoutViewModels';

const fetchJsonMock = fetchJson as unknown as ReturnType<typeof vi.fn>;

const mediaRow = (id: string, createdAt: string) => ({
  id,
  mediaUri: `https://cdn.example/${id}.jpg`,
  mediaType: 'image' as const,
  senderUserId: 'u-1',
  createdAt,
});

describe('fetchConversationMediaFromApi', () => {
  beforeEach(() => {
    fetchJsonMock.mockReset();
  });

  it('sends the `before` keyset cursor when provided', async () => {
    fetchJsonMock.mockResolvedValueOnce({
      ok: true,
      items: [mediaRow('m-2', '2025-01-01T10:00:00Z')],
      hasMore: false,
      nextCursor: null,
    });

    await fetchConversationMediaFromApi('conv-1', {
      limit: 90,
      before: '2025-01-02T00:00:00.000Z|m-5',
    });

    const url = fetchJsonMock.mock.calls[0][0] as string;
    expect(url).toContain('/chat/conversations/conv-1/media?');
    expect(url).toContain('limit=90');
    expect(url).toContain(
      `before=${encodeURIComponent('2025-01-02T00:00:00.000Z|m-5')}`
    );
  });

  it('omits `before` on the first page and returns the page envelope', async () => {
    fetchJsonMock.mockResolvedValueOnce({
      ok: true,
      items: [mediaRow('m-9', '2025-01-09T10:00:00Z'), mediaRow('m-8', '2025-01-08T10:00:00Z')],
      hasMore: true,
      nextCursor: '2025-01-08T10:00:00Z|m-8',
    });

    const page = await fetchConversationMediaFromApi('conv-1', { limit: 90 });

    const url = fetchJsonMock.mock.calls[0][0] as string;
    expect(url).not.toContain('before=');
    expect(page.items).toHaveLength(2);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe('2025-01-08T10:00:00Z|m-8');
  });

  it('reads a bare-id page the same way — the envelope is the contract', async () => {
    fetchJsonMock.mockResolvedValueOnce({
      ok: true,
      items: [],
      hasMore: false,
      nextCursor: null,
    });

    const page = await fetchConversationMediaFromApi('conv-1', { before: 'm-dead' });
    expect(page).toEqual({ items: [], hasMore: false, nextCursor: null });
    expect(fetchJsonMock.mock.calls[0][0]).toContain('before=m-dead');
  });

  it('propagates errors — the caller owns the failure state', async () => {
    fetchJsonMock.mockRejectedValueOnce(new Error('500'));
    await expect(fetchConversationMediaFromApi('conv-1')).rejects.toThrow('500');
  });
});

describe('conversation mediaCount contract', () => {
  beforeEach(() => {
    fetchJsonMock.mockReset();
  });

  const basePayload = {
    id: 'conv-1',
    type: 'dm' as const,
    title: null,
    ownerId: null,
    itemId: null,
    participantIds: ['me', 'u-1'],
    botIds: [],
    lastMessage: 'hi',
    lastMessageTime: '2025-01-01T00:00:00Z',
    unread: false,
  };

  it('flows mediaCount onto the domain conversation when the payload emits it', async () => {
    fetchJsonMock.mockResolvedValueOnce({
      ok: true,
      items: [{ ...basePayload, mediaCount: 42 }],
    });
    const [conversation] = await fetchConversationsFromApi();
    expect(conversation.mediaCount).toBe(42);
  });

  it('leaves mediaCount absent when the payload does not emit it', async () => {
    fetchJsonMock.mockResolvedValueOnce({ ok: true, items: [{ ...basePayload }] });
    const [conversation] = await fetchConversationsFromApi();
    expect(conversation.mediaCount).toBeUndefined();
  });

  it('exposes mediaCount on the conversation detail payload', async () => {
    fetchJsonMock.mockResolvedValueOnce({
      ok: true,
      conversation: {
        id: 'conv-1',
        type: 'dm',
        title: null,
        ownerId: 'u-1',
        itemId: null,
        description: null,
        avatar: null,
        coverPhoto: null,
        metadata: {},
        participantIds: ['me', 'u-1'],
        memberRoles: {},
        botIds: [],
        botInstalls: [],
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-02T00:00:00Z',
        mediaCount: 7,
      },
    });
    const detail = await fetchConversationFromApi('conv-1');
    expect(detail.mediaCount).toBe(7);
  });
});

describe('order list "Pay by" gating (resolveOrderHoldNotice + reservation clock)', () => {
  const activeReservation = 'active' as const;
  const futureExpiry = new Date(Date.now() + 30 * 60_000).toISOString();

  it('surfaces a live hold only on unpaid orders with a standing reservation', () => {
    const clock = getReservationNoticeState(futureExpiry, Date.now());
    expect(resolveOrderHoldNotice('created', activeReservation, clock)).toBe('held');
    // Paid orders never carry the line even if a stale reservation row exists.
    expect(resolveOrderHoldNotice('paid', activeReservation, clock)).toBeNull();
    // A converted hold is the sale — nothing to pay by.
    expect(resolveOrderHoldNotice('created', 'converted', clock)).toBeNull();
    // Server-released holds read as lapsed, never as live.
    expect(resolveOrderHoldNotice('created', 'expired', clock)).toBe('lapsed');
  });

  it('a hold past its server deadline is not live', () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const clock = getReservationNoticeState(past, Date.now());
    expect(clock).toBe('lapsed');
    expect(resolveOrderHoldNotice('created', 'active', clock)).toBe('lapsed');
  });
});

describe('convert quote validity (server expiresAt contract)', () => {
  it('resolves remaining ms from the server ISO expiry', () => {
    const now = Date.parse('2025-06-01T12:00:00Z');
    expect(resolveQuoteRemainingMs('2025-06-01T12:04:30Z', now)).toBe(270_000);
    // Lapsed and absent expiries are honest — never a fabricated window.
    expect(resolveQuoteRemainingMs('2025-06-01T11:00:00Z', now)).toBeLessThan(0);
    expect(resolveQuoteRemainingMs(null, now)).toBeNull();
    expect(resolveQuoteRemainingMs(undefined, now)).toBeNull();
    expect(resolveQuoteRemainingMs('not-a-date', now)).toBeNull();
  });

  it('formats the countdown as m:ss, rounding up so a live quote never reads 0:00', () => {
    expect(formatQuoteCountdown(270_000)).toBe('4:30');
    expect(formatQuoteCountdown(500)).toBe('0:01');
    expect(formatQuoteCountdown(0)).toBe('0:00');
    expect(formatQuoteCountdown(3_725_000)).toBe('1:02:05');
  });
});

describe('resolveLanguageOptionFromLocale (server locale → settings option)', () => {
  it('maps bare and regional codes to the supported option', () => {
    expect(resolveLanguageOptionFromLocale('en')).toBe('English (EN)');
    expect(resolveLanguageOptionFromLocale('JA')).toBe('Japanese (JA)');
    expect(resolveLanguageOptionFromLocale('pt-BR')).toBe('Portuguese (PT)');
    expect(resolveLanguageOptionFromLocale('zh-Hans')).toBe('Chinese (ZH)');
  });

  it('returns null for absent or unsupported locales — never guesses English', () => {
    expect(resolveLanguageOptionFromLocale(null)).toBeNull();
    expect(resolveLanguageOptionFromLocale(undefined)).toBeNull();
    expect(resolveLanguageOptionFromLocale('')).toBeNull();
    expect(resolveLanguageOptionFromLocale('xx')).toBeNull();
  });
});
