/**
 * offersLifecycleSurface.test.ts
 *
 * Truthful lifecycle coverage for the offers surface:
 *  - every backend-supported status maps to distinct copy (the DB enum is
 *    exactly pending | accepted | declined | expired | cancelled |
 *    countered — no native 'sold' or 'rejected')
 *  - the action matrix follows the server's own authorization rules
 *  - counter-chain history reflects real API fields (counter_round,
 *    parent_offer_id, offered_by_user_id)
 *  - offer-to-likers fan-out rows are detected honestly
 *  - the offers i18n namespace carries every key the UI resolves
 *
 * Backend contract: backend/api/src/db/migrations/062_listing_offers.sql
 */

import { describe, it, expect, beforeAll } from 'vitest';

import { setI18nLocale, t as i18nT } from '../i18n/i18n';
import enJson from '../i18n/locales/en.json';
import type { ListingOffer, ListingOfferStatus } from '../services/listingOffersApi';
import {
  negotiationKey,
  negotiationRows,
  priorChainRows,
  offerAuthorId,
  isLikerOffer,
  chainHistorySummary,
} from '../components/offers/offerChains';
import {
  effectiveOfferStatus,
  resolveOfferActions,
  offerActionCopyKey,
  offerStatusCopyKey,
  formatOfferTimeLeft,
} from '../components/offers/OfferRow';

const translate = i18nT as unknown as (
  key: string,
  params?: Record<string, unknown>,
) => string;

const NOW = Date.parse('2026-10-14T12:00:00.000Z');
const ISO = '2026-10-14T12:00:00.000Z';
const FUTURE = '2026-10-16T12:00:00.000Z';

let seq = 0;
function makeOffer(overrides: Partial<ListingOffer> = {}): ListingOffer {
  seq += 1;
  return {
    id: `offer_${seq}`,
    listingId: 'listing_1',
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    offerPriceGbp: 40,
    originalPriceGbp: 50,
    counterRound: 0,
    status: 'pending',
    expiresAt: FUTURE,
    acceptedAt: null,
    declinedAt: null,
    expiredAt: null,
    cancelledAt: null,
    conversationId: null,
    parentOfferId: null,
    offeredByUserId: 'buyer_1',
    orderId: null,
    metadata: {},
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  };
}

beforeAll(async () => {
  await setI18nLocale('en');
});

// ── Status contract ───────────────────────────────────────────────
describe('backend status contract', () => {
  const BACKEND_STATUSES: ListingOfferStatus[] = [
    'pending', 'accepted', 'declined', 'expired', 'cancelled', 'countered',
  ];

  it('maps every backend status to a distinct copy key', () => {
    const keys = BACKEND_STATUSES.map((s) => offerStatusCopyKey(s));
    expect(new Set(keys).size).toBe(BACKEND_STATUSES.length);
    for (const key of keys) {
      const value = translate(key);
      expect(value, key).not.toBe(key);
    }
  });

  it('does not invent a native "sold" or "rejected" status', () => {
    expect(BACKEND_STATUSES).not.toContain('sold');
    expect(BACKEND_STATUSES).not.toContain('rejected');
  });

  it('renders a pending offer past expiresAt as expired (lazy server expiry)', () => {
    const stale = makeOffer({ expiresAt: '2026-10-14T11:00:00.000Z' });
    expect(effectiveOfferStatus(stale, NOW)).toBe('expired');
    const live = makeOffer({ expiresAt: FUTURE });
    expect(effectiveOfferStatus(live, NOW)).toBe('pending');
  });
});

// ── Action matrix (mirrors route authorization) ───────────────────
describe('resolveOfferActions', () => {
  it('seller can accept, counter, decline a pending buyer-authored offer', () => {
    const offer = makeOffer({ offeredByUserId: 'buyer_1' });
    expect(resolveOfferActions(offer, 'seller_1', NOW)).toEqual([
      'accept', 'counter', 'decline',
    ]);
  });

  it('buyer can accept or counter a pending seller-authored counter, plus cancel', () => {
    const offer = makeOffer({ offeredByUserId: 'seller_1', counterRound: 1 });
    expect(resolveOfferActions(offer, 'buyer_1', NOW)).toEqual([
      'accept', 'counter', 'cancel',
    ]);
  });

  it('buyer can cancel their own pending offer and nothing else', () => {
    const offer = makeOffer({ offeredByUserId: 'buyer_1' });
    expect(resolveOfferActions(offer, 'buyer_1', NOW)).toEqual(['cancel']);
  });

  it('seller can retract (decline) their own pending counter and nothing else', () => {
    const offer = makeOffer({ offeredByUserId: 'seller_1', counterRound: 1 });
    expect(resolveOfferActions(offer, 'seller_1', NOW)).toEqual(['decline']);
  });

  it('offers no actions once the lifecycle is terminal or lazily expired', () => {
    for (const status of ['accepted', 'declined', 'expired', 'cancelled', 'countered'] as const) {
      const offer = makeOffer({ status });
      expect(resolveOfferActions(offer, 'seller_1', NOW)).toEqual([]);
      expect(resolveOfferActions(offer, 'buyer_1', NOW)).toEqual([]);
    }
    const stale = makeOffer({ expiresAt: '2026-10-14T11:00:00.000Z' });
    expect(resolveOfferActions(stale, 'seller_1', NOW)).toEqual([]);
  });

  it('offers no actions to a non-participant', () => {
    const offer = makeOffer();
    expect(resolveOfferActions(offer, 'stranger', NOW)).toEqual([]);
    expect(resolveOfferActions(offer, undefined, NOW)).toEqual([]);
  });
});

// ── Decline vs withdraw vs cancel copy ────────────────────────────
describe('offerActionCopyKey', () => {
  it('buyer declining a seller counter reads as Decline, not Cancel', () => {
    expect(offerActionCopyKey('cancel', false)).toBe('offers:action.decline');
  });

  it('seller retracting their own counter reads as Withdraw', () => {
    expect(offerActionCopyKey('decline', true)).toBe('offers:action.withdraw');
  });

  it('cancelling your own offer reads as Cancel', () => {
    expect(offerActionCopyKey('cancel', true)).toBe('offers:action.cancel');
  });
});

// ── Counter-chain history ─────────────────────────────────────────
describe('counter chains', () => {
  it('groups all rounds of one negotiation by (listing, buyer, seller)', () => {
    const root = makeOffer({ id: 'root', counterRound: 0 });
    const counter = makeOffer({
      id: 'r1', counterRound: 1, parentOfferId: 'root', offeredByUserId: 'seller_1',
    });
    const other = makeOffer({ id: 'other', listingId: 'listing_2' });
    expect(negotiationKey(root)).toBe(negotiationKey(counter));
    expect(negotiationKey(root)).not.toBe(negotiationKey(other));
    expect(negotiationRows(counter, [root, counter, other]).map((o) => o.id)).toEqual(['root', 'r1']);
  });

  it('priorChainRows returns only earlier rounds, ordered oldest first', () => {
    const root = makeOffer({ id: 'root', counterRound: 0 });
    const r1 = makeOffer({ id: 'r1', counterRound: 1, parentOfferId: 'root', offeredByUserId: 'seller_1' });
    const r2 = makeOffer({ id: 'r2', counterRound: 2, parentOfferId: 'r1', offeredByUserId: 'buyer_1' });
    expect(priorChainRows(r2, [r2, root, r1]).map((o) => o.id)).toEqual(['root', 'r1']);
    expect(priorChainRows(root, [r2, root, r1])).toEqual([]);
  });

  it('chainHistorySummary names each prior round with amount and actor', () => {
    const root = makeOffer({ id: 'root', counterRound: 0, offerPriceGbp: 40 });
    const r1 = makeOffer({
      id: 'r1', counterRound: 1, parentOfferId: 'root',
      offerPriceGbp: 45, offeredByUserId: 'seller_1',
    });
    const summary = chainHistorySummary(
      r1,
      [root, r1],
      (gbp) => `£${gbp}`,
      (authorId) => (authorId === 'buyer_1' ? 'you' : 'seller'),
    );
    expect(summary).toBe('£40 you');
  });

  it('chainHistorySummary returns null for the opening round', () => {
    const offer = makeOffer({ counterRound: 0 });
    expect(chainHistorySummary(offer, [offer], (g) => `£${g}`, () => 'you')).toBeNull();
  });

  it('offerAuthorId falls back to buyerId for pre-migration rows', () => {
    expect(offerAuthorId(makeOffer({ offeredByUserId: 'seller_1' }))).toBe('seller_1');
    expect(offerAuthorId(makeOffer({ offeredByUserId: '' }))).toBe('buyer_1');
  });
});

// ── Fan-out detection ─────────────────────────────────────────────
describe('isLikerOffer', () => {
  it('detects offer-to-likers rows via server metadata', () => {
    expect(isLikerOffer(makeOffer({ metadata: { source: 'offer_to_likers' } }))).toBe(true);
  });

  it('does not mislabel normal offers', () => {
    expect(isLikerOffer(makeOffer())).toBe(false);
    expect(isLikerOffer(makeOffer({ metadata: {} }))).toBe(false);
    expect(isLikerOffer(makeOffer({ metadata: { source: 'chat' } }))).toBe(false);
  });
});

// ── Expiry copy ───────────────────────────────────────────────────
describe('formatOfferTimeLeft', () => {
  it('reports minutes under an hour, hours+minutes under two days, days+hours beyond', () => {
    const t = translate as unknown as Parameters<typeof formatOfferTimeLeft>[2];
    expect(formatOfferTimeLeft('2026-10-14T12:30:00.000Z', NOW, t)).toBe(
      translate('offers:row.minutesLeft', { count: 30 }),
    );
    expect(formatOfferTimeLeft('2026-10-14T15:15:00.000Z', NOW, t)).toBe(
      translate('offers:row.hoursMinutesLeft', { hours: 3, minutes: 15 }),
    );
    expect(formatOfferTimeLeft('2026-10-18T14:00:00.000Z', NOW, t)).toBe(
      translate('offers:row.daysHoursLeft', { days: 4, hours: 2 }),
    );
    expect(formatOfferTimeLeft('2026-10-14T11:00:00.000Z', NOW, t)).toBe(
      translate('offers:status.expired'),
    );
  });
});

// ── i18n namespace completeness ───────────────────────────────────
describe('offers i18n namespace', () => {
  it('is registered as a top-level namespace in en.json', () => {
    expect((enJson as Record<string, unknown>).offers).toBeDefined();
  });

  const REQUIRED_KEYS = [
    'header.title', 'header.scopedSub',
    'segment.received', 'segment.sent', 'segment.receivedA11y', 'segment.sentA11y',
    'role.you', 'role.seller', 'role.buyer',
    'status.pending', 'status.accepted', 'status.declined',
    'status.expired', 'status.cancelled', 'status.countered',
    'row.round', 'row.awaitingReply', 'row.orderPlaced', 'row.privateOffer',
    'row.listingFallback', 'row.from', 'row.to', 'row.openHint', 'row.historyLabel',
    'row.minutesLeft', 'row.hoursMinutesLeft', 'row.daysHoursLeft',
    'action.accept', 'action.counter', 'action.decline', 'action.withdraw', 'action.cancel',
    'confirm.acceptTitle', 'confirm.acceptBody',
    'confirm.declineTitle', 'confirm.declineBody', 'confirm.declineSentBody',
    'confirm.cancelTitle', 'confirm.cancelBody',
    'confirm.withdrawTitle', 'confirm.withdrawBody', 'confirm.fallback',
    'empty.receivedTitle', 'empty.sentTitle', 'empty.receivedBody', 'empty.sentBody',
    'error.title', 'error.subtitle', 'error.retry',
    'error.offlineTitle', 'error.offlineBody', 'error.offlineBanner',
    'toast.acceptedTitle', 'toast.acceptedBody',
    'toast.declinedTitle', 'toast.cancelledTitle',
    'toast.actionFailedTitle', 'toast.actionFailedBody',
    'make.header.makeOffer', 'make.footer.reviewOffer', 'make.footer.reviewCounter',
    'make.error.invalidAmount', 'make.error.tooHigh', 'make.error.couldNotSubmit',
    'make.error.offline', 'make.error.counterDepthExceeded',
    'likers.title', 'likers.expiryHint', 'likers.infoNote', 'likers.sendA11y',
  ];

  it.each(REQUIRED_KEYS)('offers:%s resolves to real copy', (key) => {
    const value = translate(`offers:${key}`);
    expect(value).not.toBe(`offers:${key}`);
    expect(value.length).toBeGreaterThan(0);
  });

  it('interpolates pluralized liker counts', () => {
    const one = translate('offers:likers.subtitle', { count: 1 });
    const many = translate('offers:likers.subtitle', { count: 7 });
    expect(one).toContain('1');
    expect(many).toContain('7');
    expect(one).not.toBe(many);
    const cta = translate('offers:likers.sendCta', { count: 3 });
    expect(cta).toContain('3');
  });

  it('interpolates expiry countdowns', () => {
    const s = translate('offers:row.hoursMinutesLeft', { hours: 5, minutes: 20 });
    expect(s).toContain('5');
    expect(s).toContain('20');
  });
});
