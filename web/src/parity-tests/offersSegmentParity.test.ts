/**
 * offersSegmentParity.test.ts — the /offers board is the native
 * OffersScreen's contract, ported:
 *
 *   1. Segmentation is keyed on AUTHORSHIP (offeredByUserId, buyerId as
 *      the pre-migration fallback) — 'sent' holds the rows the viewer
 *      authored (their offers, their counters, their fan-out), 'received'
 *      the rows the counterparty authored. Party role (sellerId === me)
 *      filed a seller's own private offer under their Received.
 *   2. The window is one server-paged list: the first page under the
 *      active status filter ('all' sends no param; 'pending'/'closed' are
 *      the route's family arms), appended by keyset cursor. hasMore only
 *      continues on a server-issued cursor.
 *   3. The seller's private offers — the offer-to-likers fan-out AND the
 *      conversation-targeted 'private_offer' — are one recognised fact,
 *      and the composer's note (metadata.offerMessage) travels on create
 *      and counter with the trim/blank rule on read.
 *
 * The native modules import React Native theme tokens and must never
 * enter the web bundle — the native side is pinned by source scan (the
 * repo's established parity technique); the web side runs behaviorally
 * against a mocked transport.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  ApiRequestError: class extends Error {
    constructor(
      message: string,
      public status?: number,
      public details?: unknown,
    ) {
      super(message);
    }
  },
  getAuthSession: vi.fn(),
  isRecord: (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value),
}));

import {
  fetchOffers,
  makeOffer,
  respondToOffer,
} from '@/lib/api/services/commerce';
import { offerDirection, type CommerceOffer } from '@/lib/data/fixtures-commerce';

const NATIVE_SCREEN = fileURLToPath(
  new URL('../../../frontend/src/screens/OffersScreen.tsx', import.meta.url),
);
const NATIVE_CHAINS = fileURLToPath(
  new URL('../../../frontend/src/components/offers/offerChains.ts', import.meta.url),
);
const WEB_FIXTURES = fileURLToPath(
  new URL('../lib/data/fixtures-commerce.ts', import.meta.url),
);
const WEB_WORKFLOW = fileURLToPath(
  new URL('../components/offers/useOffersWorkflow.ts', import.meta.url),
);
const WEB_ROW = fileURLToPath(
  new URL('../components/orders/OfferRow.tsx', import.meta.url),
);
const WEB_LIST = fileURLToPath(
  new URL('../components/offers/OffersListContent.tsx', import.meta.url),
);
// The in-thread offer card (chat surface) — the second consumer of the
// same offers read; its countdown must anchor to serverNow like the
// board's does (wave 59 finding).
const WEB_CHAT_OFFERS = fileURLToPath(
  new URL('../components/inbox/useChatOffers.ts', import.meta.url),
);
const WEB_CHAT_CARD = fileURLToPath(
  new URL('../components/inbox/OfferCard.tsx', import.meta.url),
);
const WEB_CHAT_CARD_ROW = fileURLToPath(
  new URL('../components/inbox/panel/OfferCardRow.tsx', import.meta.url),
);

const nativeScreen = readFileSync(NATIVE_SCREEN, 'utf-8');
const nativeChains = readFileSync(NATIVE_CHAINS, 'utf-8');
const webFixtures = readFileSync(WEB_FIXTURES, 'utf-8');
const webWorkflow = readFileSync(WEB_WORKFLOW, 'utf-8');
const webRow = readFileSync(WEB_ROW, 'utf-8');
const webList = readFileSync(WEB_LIST, 'utf-8');
const webChatOffers = readFileSync(WEB_CHAT_OFFERS, 'utf-8');
const webChatCard = readFileSync(WEB_CHAT_CARD, 'utf-8');
const webChatCardRow = readFileSync(WEB_CHAT_CARD_ROW, 'utf-8');

// ── Authorship-keyed segmentation ─────────────────────────────────────────

const boardRow = (over: Partial<CommerceOffer>): CommerceOffer => ({
  id: 'of-x',
  listingId: 'l1',
  buyerId: 'u2',
  sellerId: 'me',
  amount: 20,
  originalPrice: 28,
  status: 'pending',
  offeredByUserId: 'u2',
  counterRound: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

describe('offerDirection — authorship, not party role', () => {
  it('files a row the viewer authored under Sent', () => {
    // My own offer on someone else's listing.
    expect(
      offerDirection(boardRow({ buyerId: 'me', sellerId: 'u3', offeredByUserId: 'me' }), 'me'),
    ).toBe('sent');
  });

  it('files the counterparty standing move under Received — including seller counters and private offers', () => {
    // A buyer's offer to me as seller.
    expect(offerDirection(boardRow({ offeredByUserId: 'u4' }), 'me')).toBe('received');
    // A seller's counter to me as buyer — party role would call this Sent.
    expect(
      offerDirection(boardRow({ buyerId: 'me', sellerId: 'u3', offeredByUserId: 'u3' }), 'me'),
    ).toBe('received');
  });

  it('the party-role trap: an own-authored private offer is Sent, never Received', () => {
    // offered_by_user_id = seller on every fan-out / private row.
    expect(
      offerDirection(
        boardRow({ buyerId: 'u4', sellerId: 'me', offeredByUserId: 'me' }),
        'me',
      ),
    ).toBe('sent');
  });

  it('falls back to buyerId for pre-migration rows (the backend own rule)', () => {
    expect(
      offerDirection(boardRow({ offeredByUserId: '', buyerId: 'me' }), 'me'),
    ).toBe('sent');
  });
});

describe('native segmentation contract — source scan', () => {
  it('the native screen splits segments on offerSegmentForViewer (authorship)', () => {
    expect(nativeScreen).toContain('offerSegmentForViewer');
    expect(nativeScreen).toMatch(/keyed on\s*\n\s*\*\s*AUTHORSHIP/);
    // Party-role segmentation must be gone from the screen.
    expect(nativeScreen).not.toMatch(/sellerId === currentUserId \? 'received'/);
  });

  it('the native predicate keys on the author with the buyerId fallback and files nothing for an unknown viewer', () => {
    expect(nativeChains).toMatch(/offerAuthorId\(offer\) === currentUserId \? 'sent' : 'received'/);
    expect(nativeChains).toMatch(/offeredByUserId \|\| offer\.buyerId/);
    expect(nativeChains).toMatch(/if \(!currentUserId\) return null/);
  });

  it('the web mirror keys the same way and never on sellerId', () => {
    expect(webFixtures).toMatch(
      /\(offer\.offeredByUserId \|\| offer\.buyerId\) === viewerId \? 'sent' : 'received'/,
    );
    expect(webFixtures).not.toMatch(/offer\.sellerId === viewerId \? 'received'/);
  });
});

// ── The paged window ──────────────────────────────────────────────────────

const wireRow = (id: string) => ({
  id,
  listingId: 'l1',
  buyerId: 'u2',
  sellerId: 'me',
  offerPriceGbp: 20,
  status: 'pending',
  offeredByUserId: 'u2',
  createdAt: '2026-01-01T00:00:00.000Z',
});

const page = (
  rows: ReturnType<typeof wireRow>[],
  extra: Record<string, unknown> = {},
) => ({
  ok: true,
  offers: rows,
  serverNow: '2026-01-01T00:00:05.000Z',
  hasMore: false,
  nextCursor: null,
  ...extra,
});

describe('fetchOffers — the paged window contract', () => {
  beforeEach(() => transport.fetchJson.mockReset());

  it('sends no cursor and no status on the first page', async () => {
    transport.fetchJson.mockResolvedValue(page([wireRow('o1')]));
    const result = await fetchOffers();
    const url = transport.fetchJson.mock.calls[0][0] as string;
    expect(url).toContain('/users/me/offers');
    expect(url).not.toContain('cursor=');
    expect(url).not.toContain('status=');
    expect(result.offers).toHaveLength(1);
    expect(result.serverNow).toBe('2026-01-01T00:00:05.000Z');
  });

  it('threads the status filter — the route family arms', async () => {
    transport.fetchJson.mockResolvedValue(page([]));
    await fetchOffers({ status: 'pending' });
    expect(transport.fetchJson.mock.calls[0][0]).toContain('status=pending');
    await fetchOffers({ status: 'closed' });
    expect(transport.fetchJson.mock.calls[1][0]).toContain('status=closed');
  });

  it('forwards the server-issued cursor on continuation pages', async () => {
    transport.fetchJson.mockResolvedValue(page([wireRow('o2')]));
    await fetchOffers({ cursor: 'abc123' });
    expect(transport.fetchJson.mock.calls[0][0]).toContain('cursor=abc123');
  });

  it('passes the page facts through verbatim', async () => {
    transport.fetchJson.mockResolvedValue(
      page([wireRow('o1'), wireRow('o2')], { hasMore: true, nextCursor: 'cur-9' }),
    );
    const result = await fetchOffers({ limit: 50 });
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe('cur-9');
    expect(transport.fetchJson.mock.calls[0][0]).toContain('limit=50');
  });

  it('reports no continuation when the wire claims more but issued no cursor', async () => {
    // Pathological wire: hasMore=true, nextCursor=null — the window must
    // end rather than invent a page the server never keyed.
    transport.fetchJson.mockResolvedValue(page([wireRow('o1')], { hasMore: true, nextCursor: null }));
    const result = await fetchOffers();
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it('treats missing page flags (an older deployment) as exhausted, never guessed', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, offers: [wireRow('o1'), wireRow('o2')] });
    const result = await fetchOffers({ limit: 2 });
    // Two rows for a limit of two would have looked "maybe more" under a
    // rows.length heuristic — the cursor contract says nothing.
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });
});

describe('the workflow mirror — source scan', () => {
  it('pages via useInfiniteQuery with the status filter in the key', () => {
    expect(webWorkflow).toContain('useInfiniteQuery');
    expect(webWorkflow).toMatch(/offersQueryKey\(viewerId, scopedListingId, statusFilter\)/);
    expect(webWorkflow).toContain("useState<OfferStatusFilter>('all')");
  });

  it('continues only on a server-issued cursor', () => {
    expect(webWorkflow).toMatch(/getNextPageParam: \(last\) => last\.nextCursor \?\? undefined/);
  });

  it('anchors the countdown to the response own serverNow stamp', () => {
    expect(webWorkflow).toContain('serverNowStamp');
    // The skew discipline: server − device measured at receipt.
    expect(webWorkflow).toMatch(/parsed - offersQuery\.dataUpdatedAt/);
  });
});

describe('the in-thread offer card — same anchoring discipline — source scan', () => {
  // The chat offer card's countdown used to run on the bare device clock
  // (wave 59): the chat pipeline's offers read carries the same serverNow
  // stamp as the board's — fetchOffers already returns it — so the card's
  // clock anchors to it with the receipt-time skew. A fast handset must
  // not retire a live offer; a slow one must not offer a move the server
  // answers 410. Fixture rows carry no stamp — skew resolves to 0 and the
  // device clock stands (honest degradation, never a fabricated time).

  it('the chat offers read keeps the response serverNow stamp', () => {
    expect(webChatOffers).toContain('serverNow: page.serverNow');
    // The skew discipline: server − device measured at receipt, same as
    // the board's serverSkewMs.
    expect(webChatOffers).toMatch(/parsed - dataUpdatedAt/);
    // No stamp → skew 0, the device clock stands.
    expect(webChatOffers).toMatch(/Number\.isFinite\(skew\) \? skew : 0/);
  });

  it('the offer card runs on the anchored clock, not a bare device tick', () => {
    // The card no longer owns a useNowTick — the row's anchored clock is
    // threaded in, so the status flip and the countdown read one instant.
    expect(webChatCard).not.toContain('useNowTick');
    expect(webChatCard).toContain('nowMs: number');
    expect(webChatCardRow).toContain('useChatOfferClockMs');
  });
});

describe('native paging contract — source scan', () => {
  it('the native window pages at 50 under the status filter with a keyset cursor', () => {
    expect(nativeScreen).toMatch(/OFFERS_PAGE_SIZE = 50/);
    expect(nativeScreen).toMatch(/STATUS_FILTERS: readonly OffersStatusFilter\[\] = \['all', 'pending', 'closed'\]/);
    expect(nativeScreen).toMatch(/fetchMyOffersFromApi\(\{\s*limit: OFFERS_PAGE_SIZE/);
    expect(nativeScreen).toMatch(/filter !== 'all' \? \{ status: filter \}/);
    expect(nativeScreen).toMatch(/setNextCursor\(page\.hasMore \? page\.nextCursor \?\? null : null\)/);
  });
});

// ── Private-offer grammar + the composer note ─────────────────────────────

describe('private-offer recognition', () => {
  // OfferRow.tsx is a component module — the suite's node harness cannot
  // import it, so the predicate is pinned by source scan on both clients
  // (the established technique for tsx mirrors).
  it('the web predicate recognises both server-stamped sources as one fact', () => {
    expect(webRow).toMatch(
      /source === 'offer_to_likers' \|\| source === 'private_offer'/,
    );
    // The label the catalogue established for the fact.
    expect(webRow).toContain('Private offer');
  });

  it('the native predicate covers the same two sources', () => {
    expect(nativeChains).toMatch(/source === 'offer_to_likers' \|\| source === 'private_offer'/);
  });

  it('the web row resolves the counterparty by PARTY, never by segment direction', () => {
    // Authorship-keyed segments: a buyer's Received holds a seller's
    // counter, whose counterparty is the seller — the direction-based
    // derivation would name the viewer themself.
    expect(webRow).toMatch(/offer\.buyerId === viewerId \? offer\.sellerId : offer\.buyerId/);
  });
});

describe('the composer note — create and counter', () => {
  beforeEach(() => transport.fetchJson.mockReset());

  it('makeOffer carries the note on the create body', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, offer: wireRow('o1') });
    await makeOffer('l1', 20, { message: 'Would you take £20?' });
    const body = JSON.parse(transport.fetchJson.mock.calls[0][1].body);
    expect(body.message).toBe('Would you take £20?');
  });

  it('makeOffer omits the note key when no note was written', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true, offer: wireRow('o1') });
    await makeOffer('l1', 20);
    const body = JSON.parse(transport.fetchJson.mock.calls[0][1].body);
    expect(body.message).toBeUndefined();
  });

  it('the counter path carries the note too', async () => {
    transport.fetchJson.mockResolvedValue({ ok: true });
    await respondToOffer('of-1', 'counter', { counterPriceGbp: 25, message: 'Meet me at £25?' });
    const body = JSON.parse(transport.fetchJson.mock.calls[0][1].body);
    expect(body.message).toBe('Meet me at £25?');
  });

  it('the read side applies the trim/blank rule on both clients', () => {
    // The web mirror of native's readOfferMessage — non-string or
    // whitespace-only states no note (source-scanned: the helper lives
    // in the row's component module, which this harness cannot import).
    expect(webRow).toMatch(/typeof raw !== 'string'/);
    expect(webRow).toMatch(/trimmed\.length > 0 \? trimmed : null/);
    expect(nativeChains).toMatch(/typeof raw !== 'string'/);
    expect(nativeChains).toMatch(/trimmed\.length > 0 \? trimmed : null/);
  });

  it('the composed note reads back on BOTH surfaces that render the round', () => {
    // The write→read loop: the sheet composes metadata.offerMessage;
    // the board row and the chat card each render it (native renders
    // both — a note composed anywhere must not vanish on the board).
    expect(webRow).toMatch(/readOfferMessage\(offer\.metadata\)/);
    expect(webRow).toMatch(/clamp-2 mt-1 text-meta text-text-secondary/);
  });
});

// ── The re-keyed empty copy ───────────────────────────────────────────────

describe('empty copy — authorship-meaningful', () => {
  it('received says "made to you", not "from buyers"', () => {
    expect(webList).toContain('Offers made to you land here.');
    // The party-role copy the native re-key deleted must be gone.
    expect(webList).not.toContain('When a buyer offers on your listings');
  });

  it('sent says what the viewer makes', () => {
    expect(webList).toContain('Offers you make on listings land here.');
  });

  it('a filtered-empty view is its own state', () => {
    expect(webList).toContain('No pending offers received');
    expect(webList).toContain('Offers awaiting a response land here.');
    expect(webList).toContain('Accepted, declined, expired and cancelled offers land here.');
  });
});