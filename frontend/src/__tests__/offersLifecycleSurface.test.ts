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
 *  - segment membership is keyed on authorship, not party role: a
 *    fan-out row is the seller's own send (Sent) and the buyer's received
 *    offer (Received) — the action matrix below stays the server's
 *    authorization rules, untouched by segmentation
 *  - the countdown is measured against the server's own stamp: the rendered
 *    status stays separate from the status the server stated, a row whose
 *    countdown outran that stamp is marked for re-reading rather than judged
 *    locally, and a list with nothing live gets no ticker at all
 *  - the checkout hold an accepted offer owns is read the way the order
 *    surfaces read it — the server's answer first, the device clock only as a
 *    fallback — and a row whose answer has run out is re-read instead of
 *    re-judged
 *  - the offers i18n namespace carries every key the UI resolves
 *
 * Backend contract: backend/api/src/db/migrations/062_listing_offers.sql and
 * backend/api/src/db/migrations/067_backend_workflow_closure.sql (the checkout
 * reservation an accepted offer owns).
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
  offerSegmentForViewer,
  isLikerOffer,
  isPrivateOfferRow,
  chainHistorySummary,
} from '../components/offers/offerChains';
import {
  effectiveOfferStatus,
  resolveOfferCountdown,
  resolveOfferHold,
  offerAnswerIsStale,
  nextOfferTickMs,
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
    // No hold by default. An offer that never placed an order owns none, so a
    // hold test states the facts it means rather than inheriting a guess.
    reservationStatus: null,
    reservationExpiresAt: null,
    reservationExpired: null,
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

// ── Private-offer detection (both seller-authored forms) ──────────
describe('isPrivateOfferRow', () => {
  it('detects the fan-out and the conversation-targeted private offer', () => {
    // Both discriminators name the same fact: the seller's own price
    // proposal — 'offer_to_likers' (the wishlist fan-out) and
    // 'private_offer' (a send targeted at one conversation participant).
    expect(isPrivateOfferRow(makeOffer({ metadata: { source: 'offer_to_likers' } }))).toBe(true);
    expect(isPrivateOfferRow(makeOffer({
      offeredByUserId: 'seller_1',
      metadata: { source: 'private_offer' },
    }))).toBe(true);
  });

  it('does not mislabel buyer offers, counters, or composer discriminators', () => {
    expect(isPrivateOfferRow(makeOffer())).toBe(false);
    expect(isPrivateOfferRow(makeOffer({ metadata: {} }))).toBe(false);
    expect(isPrivateOfferRow(makeOffer({ metadata: { source: 'chat' } }))).toBe(false);
    // The buyer composer's own source discriminators are not private-offer
    // markers — only the server-stamped fan-out forms are.
    expect(isPrivateOfferRow(makeOffer({ metadata: { source: 'initial' } }))).toBe(false);
    expect(isPrivateOfferRow(makeOffer({ metadata: { source: 'detail_sheet' } }))).toBe(false);
    // A seller-authored COUNTER is not a private-offer row either — counters
    // carry no source discriminator.
    expect(isPrivateOfferRow(makeOffer({
      offeredByUserId: 'seller_1',
      counterRound: 1,
    }))).toBe(false);
  });
});

// ── Segment membership: authorship, not party role ────────────────
describe('offerSegmentForViewer', () => {
  it('files a buyer-authored offer under Sent for the buyer and Received for the seller', () => {
    const offer = makeOffer({ offeredByUserId: 'buyer_1' });
    expect(offerSegmentForViewer(offer, 'buyer_1')).toBe('sent');
    expect(offerSegmentForViewer(offer, 'seller_1')).toBe('received');
  });

  it('files a seller-authored fan-out row under Sent for the seller author and Received for the buyer', () => {
    // The offer-to-likers row: seller_id = seller, buyer_id = liker,
    // offered_by_user_id = seller. Party role filed it under the seller's
    // Received ("offers from buyers") and the buyer's Sent ("offers you
    // make") — both false. Authorship files it for both parties correctly.
    const fanOut = makeOffer({
      buyerId: 'buyer_1',
      sellerId: 'seller_1',
      offeredByUserId: 'seller_1',
      metadata: { source: 'offer_to_likers' },
    });
    expect(offerSegmentForViewer(fanOut, 'seller_1')).toBe('sent');
    expect(offerSegmentForViewer(fanOut, 'buyer_1')).toBe('received');
  });

  it('files a seller-authored counter under Sent for the seller and Received for the buyer', () => {
    const counter = makeOffer({
      buyerId: 'buyer_1',
      sellerId: 'seller_1',
      offeredByUserId: 'seller_1',
      counterRound: 1,
      parentOfferId: 'offer_root',
    });
    expect(offerSegmentForViewer(counter, 'seller_1')).toBe('sent');
    expect(offerSegmentForViewer(counter, 'buyer_1')).toBe('received');
  });

  it('defaults a legacy row with no author stamp to buyer authorship', () => {
    // Mirrors the backend's own rule: offered_by_user_id is null on
    // pre-migration rows, and those were all buyer-authored.
    const legacy = makeOffer({ offeredByUserId: '' });
    expect(offerSegmentForViewer(legacy, 'buyer_1')).toBe('sent');
    expect(offerSegmentForViewer(legacy, 'seller_1')).toBe('received');
  });

  it('files nothing for an unknown viewer — direction is never guessed', () => {
    const offer = makeOffer({ offeredByUserId: 'buyer_1' });
    expect(offerSegmentForViewer(offer, undefined)).toBeNull();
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
    // The seller-authored private-offer voice: the composer the seller
    // composes from must not describe them as "the seller".
    'make.header.privateOffer',
    'make.explainer.sellerHowItWorks', 'make.explainer.sellerFixedExpiry',
    'make.expiry.hintSeller', 'make.review.commitmentSeller',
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

// ── Countdown: the server's stamp, not the handset's ───────────────
// The list response carries `serverNow`, the instant Postgres evaluated each
// row's `expired_now` at (backend/api/src/routes/listingOffers.ts). These
// cover what the surface is allowed to conclude from that instant, and what it
// is required to ask again.
describe('resolveOfferCountdown', () => {
  it('keeps what the server said separate from what the row renders', () => {
    const outrun = makeOffer({ expiresAt: '2026-10-14T11:00:00.000Z' });
    const countdown = resolveOfferCountdown(outrun, NOW);
    expect(countdown.serverStatus).toBe('pending');
    expect(countdown.displayStatus).toBe('expired');
    // The disagreement is the reason to re-read, and it is named.
    expect(countdown.outranTheServer).toBe(true);
    expect(countdown.isCounting).toBe(false);
    expect(countdown.msRemaining).toBe(0);
  });

  it('counts a live offer down and concludes nothing beyond that', () => {
    const live = makeOffer({ expiresAt: '2026-10-14T12:30:00.000Z' });
    const countdown = resolveOfferCountdown(live, NOW);
    expect(countdown.displayStatus).toBe('pending');
    expect(countdown.isCounting).toBe(true);
    expect(countdown.msRemaining).toBe(30 * 60_000);
    expect(countdown.outranTheServer).toBe(false);
  });

  it('does not re-read a row the authority already called expired', () => {
    const expired = makeOffer({ status: 'expired', expiresAt: '2026-10-14T11:00:00.000Z' });
    expect(resolveOfferCountdown(expired, NOW).outranTheServer).toBe(false);
  });

  it('an unparseable deadline has no countdown to draw', () => {
    const broken = makeOffer({ expiresAt: 'not a deadline' });
    const countdown = resolveOfferCountdown(broken, NOW);
    expect(countdown.isCounting).toBe(false);
    expect(countdown.outranTheServer).toBe(false);
    expect(countdown.msRemaining).toBe(0);
  });
});

describe('nextOfferTickMs', () => {
  it('runs no timer at all when nothing on screen is counting', () => {
    const finished = [
      makeOffer({ status: 'expired', expiresAt: '2026-10-14T11:00:00.000Z' }),
      makeOffer({ status: 'declined', expiresAt: FUTURE }),
      makeOffer({ status: 'pending', expiresAt: '2026-10-14T11:59:00.000Z' }),
    ];
    expect(nextOfferTickMs(finished, NOW)).toBeNull();
    expect(nextOfferTickMs([], NOW)).toBeNull();
  });

  it('resolves the interval to the resolution the copy can actually show', () => {
    expect(nextOfferTickMs([makeOffer({ expiresAt: '2026-10-14T12:45:00.000Z' })], NOW))
      .toBe(15_000);
    expect(nextOfferTickMs([makeOffer({ expiresAt: '2026-10-14T20:00:00.000Z' })], NOW))
      .toBe(60_000);
    expect(nextOfferTickMs([makeOffer({ expiresAt: FUTURE })], NOW)).toBe(15 * 60_000);
  });

  it('follows the nearest deadline on screen, not the furthest', () => {
    const rows = [
      makeOffer({ expiresAt: FUTURE }),
      makeOffer({ expiresAt: '2026-10-14T12:05:00.000Z' }),
    ];
    expect(nextOfferTickMs(rows, NOW)).toBe(15_000);
  });

  it('arms the same bounded ticker for a live checkout hold as for a pending offer', () => {
    const near = makeOffer({
      status: 'accepted',
      reservationStatus: 'active',
      reservationExpired: false,
      reservationExpiresAt: '2026-10-14T12:30:00.000Z',
    });
    expect(nextOfferTickMs([near], NOW)).toBe(15_000);
    const far = makeOffer({
      status: 'accepted',
      reservationStatus: 'active',
      reservationExpired: false,
      reservationExpiresAt: FUTURE,
    });
    expect(nextOfferTickMs([far], NOW)).toBe(15 * 60_000);
  });

  it('runs the fastest interval when an answer is already past the instant it named', () => {
    // Only clock skew or elapsed time can put the device past a deadline the
    // server said was ahead. The answer is no longer evidence, so the surface
    // asks again at the shortest interval rather than keeping what it has.
    const skew = makeOffer({
      status: 'accepted',
      reservationStatus: 'active',
      reservationExpired: false,
      reservationExpiresAt: '2026-10-14T11:00:00.000Z',
    });
    expect(nextOfferTickMs([skew], NOW)).toBe(15_000);
  });

  it('runs no ticker for a hold the server already called lapsed', () => {
    const lapsed = makeOffer({
      status: 'accepted',
      reservationStatus: 'expired',
      reservationExpired: true,
      reservationExpiresAt: FUTURE,
    });
    expect(nextOfferTickMs([lapsed], NOW)).toBeNull();
  });
});

// ── The checkout hold an accepted offer owns ──────────────────────
describe('resolveOfferHold', () => {
  it('says nothing about a row that owns no checkout hold', () => {
    expect(resolveOfferHold(makeOffer(), NOW)).toEqual({
      state: null,
      expiresAt: null,
      answerExpiresAtMs: null,
    });
  });

  it('keeps the server answer when the device clock disagrees with it', () => {
    // The read said this hold was live at the instant it was taken. A device
    // running past that deadline does not get to overrule the authority — it
    // renders the answer it was given and asks again (offerAnswerIsStale).
    const held = makeOffer({
      status: 'accepted',
      orderId: 'order_1',
      reservationStatus: 'active',
      reservationExpired: false,
      reservationExpiresAt: '2026-10-14T11:00:00.000Z',
    });
    const hold = resolveOfferHold(held, NOW);
    expect(hold.state).toBe('held');
    expect(hold.answerExpiresAtMs).toBe(Date.parse('2026-10-14T11:00:00.000Z'));
  });

  it('renders a server-stated lapsed hold as lapsed even when the clock says live', () => {
    const lapsed = makeOffer({
      status: 'accepted',
      reservationStatus: 'active',
      reservationExpired: true,
      reservationExpiresAt: FUTURE,
    });
    expect(resolveOfferHold(lapsed, NOW).state).toBe('lapsed');
    expect(resolveOfferHold(lapsed, NOW).answerExpiresAtMs).toBeNull();
  });

  it('treats a terminal reservation status as lapsed and a converted one as nothing to say', () => {
    const expired = makeOffer({
      status: 'accepted',
      reservationStatus: 'expired',
      reservationExpiresAt: FUTURE,
    });
    expect(resolveOfferHold(expired, NOW).state).toBe('lapsed');
    const cancelled = makeOffer({ status: 'accepted', reservationStatus: 'cancelled' });
    expect(resolveOfferHold(cancelled, NOW).state).toBe('lapsed');
    // 'converted' means the hold became the sale. There is no hold left to
    // report, so the row says nothing.
    const converted = makeOffer({
      status: 'accepted',
      reservationStatus: 'converted',
      reservationExpiresAt: FUTURE,
    });
    expect(resolveOfferHold(converted, NOW).state).toBeNull();
  });

  it('consults the device clock only when the payload carries no server answer', () => {
    const live = makeOffer({
      status: 'accepted',
      reservationStatus: 'active',
      reservationExpiresAt: FUTURE,
    });
    expect(resolveOfferHold(live, NOW).state).toBe('held');
    const past = makeOffer({
      status: 'accepted',
      reservationStatus: 'active',
      reservationExpiresAt: '2026-10-14T11:00:00.000Z',
    });
    expect(resolveOfferHold(past, NOW).state).toBe('lapsed');
    const nameless = makeOffer({ status: 'accepted', reservationStatus: 'active' });
    expect(resolveOfferHold(nameless, NOW)).toEqual({
      state: null,
      expiresAt: null,
      answerExpiresAtMs: null,
    });
  });

  it('names the hold with the words the order surfaces already use', () => {
    // The row reuses `commerce:order.hold*` instead of growing an offers-only
    // fourth wording for the same deadline.
    for (const key of [
      'commerce:order.holdBuyerUntil',
      'commerce:order.holdBuyerLapsed',
      'commerce:order.holdSellerUntil',
      'commerce:order.holdSellerLapsed',
    ]) {
      const value = translate(key, { time: '18:05' });
      expect(value, key).not.toBe(key);
    }
    expect(translate('commerce:order.holdBuyerUntil', { time: '18:05' }))
      .not.toBe(translate('commerce:order.holdSellerUntil', { time: '18:05' }));
  });
});

describe('offerAnswerIsStale', () => {
  it('is false while the answer the server gave still stands', () => {
    expect(offerAnswerIsStale(makeOffer({ expiresAt: FUTURE }), NOW)).toBe(false);
    expect(offerAnswerIsStale(makeOffer({
      status: 'accepted',
      reservationStatus: 'active',
      reservationExpired: false,
      reservationExpiresAt: FUTURE,
    }), NOW)).toBe(false);
  });

  it('is true when a countdown runs past a deadline the server called pending', () => {
    expect(offerAnswerIsStale(makeOffer({ expiresAt: '2026-10-14T11:59:00.000Z' }), NOW)).toBe(true);
  });

  it('is true when a hold the server said was live reaches the instant it named', () => {
    const held = makeOffer({
      status: 'accepted',
      reservationStatus: 'active',
      reservationExpired: false,
      reservationExpiresAt: '2026-10-14T11:30:00.000Z',
    });
    expect(offerAnswerIsStale(held, NOW)).toBe(true);
  });

  it('does not ask again about a row with nothing left to answer', () => {
    expect(offerAnswerIsStale(makeOffer({ status: 'declined' }), NOW)).toBe(false);
    expect(offerAnswerIsStale(makeOffer({
      status: 'accepted',
      reservationStatus: 'expired',
      reservationExpired: true,
      reservationExpiresAt: '2026-10-14T11:00:00.000Z',
    }), NOW)).toBe(false);
  });
});
