import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import responses from '../../../../packages/contracts/auctions.responses.json' with { type: 'json' };
import {
  parseAuctionAwaitingPaymentResponse,
  parseAuctionBidLookupResponse,
  parseAuctionLaunchLookupResponse,
  parseAuctionBidPageResponse,
  parseAuctionBidPlacedResponse,
  parseAuctionBidTermsResponse,
  parseAuctionBuyNowResponse,
  parseAuctionBuyNowLookupResponse,
  parseAuctionCancelPreBidResponse,
  parseAuctionCancelResponse,
  parseAuctionCreateResponse,
  parseAuctionDetailResponse,
  parseAuctionErrorResponse,
  parseAuctionFacetsResponse,
  parseAuctionHomeResponse,
  parseAuctionListPageResponse,
  parseAuctionMyBidsPageResponse,
  parseAuctionOnezeRatesResponse,
  parseAuctionPaymentResponse,
  parseAuctionPreBidPlacedResponse,
  parseAuctionPreBidStateResponse,
  parseAuctionRetractBidResponse,
  parseAuctionSecondChanceDeclineResponse,
  parseAuctionWatchlistPageResponse,
  parseAuctionWatchResponse,
} from '../../../../packages/contracts/auctions.js';

describe('shared auction contracts used by mobile, web, and API', () => {
  it('accepts the board list page and rejects a drifted lifecycle vocabulary', () => {
    const page = parseAuctionListPageResponse(responses.validListPage);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.currentBidGbp, 145.5);
    assert.equal(page.items[0]?.minimumNextBidGbp, 152.78);
    assert.equal(page.nextCursor !== null, true);
    assert.equal(page.serverNow, '2026-11-24T18:00:00.000Z');
    // 'scheduled' is a filter param, never a stored lifecycle — the
    // canonical 9-state union must reject it.
    assert.throws(
      () => parseAuctionListPageResponse(responses.invalidListPageLifecycle),
      /lifecycle/,
    );
  });

  it('validates the watchlist projection — literal isWatched, no board-only fields required', () => {
    const page = parseAuctionWatchlistPageResponse(responses.validWatchlistPage);
    assert.equal(page.items[0]?.isWatched, true);
    assert.equal(page.items[0]?.viewerState, 'leading');
    assert.equal(page.nextCursor, null);
  });

  it('validates the detail serve — full projection plus the bid-activity window', () => {
    const detail = parseAuctionDetailResponse(responses.validDetailResponse);
    assert.equal(detail.auction.mediaItems.length, 1);
    assert.equal(detail.auction.antiSniping?.maxExtensions, 10);
    assert.equal(detail.auction.extensionCount, 1);
    assert.equal(detail.bidActivity.length, 2);
    assert.equal(detail.bidActivity[0]?.isViewer, true);
    // The detail window carries isViewer; the standalone /bids page does not.
    assert.throws(
      () => parseAuctionDetailResponse(responses.invalidDetailMissingProtection),
      /buyerProtection/,
    );
  });

  it('accepts both bid-ledger projections — detail window and standalone page', () => {
    const page = parseAuctionBidPageResponse(responses.validBidPage);
    assert.equal(page.items.length, 2);
    assert.equal(page.items[1]?.retractedReason, 'wrong_amount');
    // auctionId is emitted by /bids but absent on the detail window —
    // both are wire-valid under the shared row contract.
    const detail = parseAuctionDetailResponse(responses.validDetailResponse);
    assert.equal(detail.bidActivity[0]?.auctionId, undefined);
  });

  it('validates my-bids rows including the post-end lifecycle vocabulary', () => {
    const page = parseAuctionMyBidsPageResponse(responses.validMyBidsPage);
    assert.equal(page.items.length, 2);
    // The wire lifecycle carries 'awaiting_payment' verbatim — the
    // post-end states are real wire values, not display derivations.
    assert.equal(page.items[1]?.auction.lifecycle, 'awaiting_payment');
    assert.equal(page.items[1]?.auction.terminalReason, 'awaiting_payment');
    assert.equal(page.items[1]?.bidState, 'won');
  });

  it('validates pre-bid state, home feed, facets and 1ZE rates', () => {
    const preBid = parseAuctionPreBidStateResponse(responses.validPreBidState);
    assert.equal(preBid.viewerPreBid?.maxBidGbp, 260);

    const home = parseAuctionHomeResponse(responses.validHomeResponse);
    assert.equal(home.attention.reason, 'leading_ending');
    assert.equal(home.activity.leadingCount, 2);
    // availableCount is emitted only when >0 — absent key stays absent.
    assert.equal(home.categoryWorlds[1]?.availableCount, undefined);
    assert.equal(home.sellerSummary?.liveCount, 2);

    const facets = parseAuctionFacetsResponse(responses.validFacets);
    assert.equal(facets.facets.statusCounts.results, 45);

    const rates = parseAuctionOnezeRatesResponse(responses.validOnezeRates);
    assert.equal(rates.rates.USD?.settlementSupported, true);
    assert.equal(rates.anchorCurrency, 'GBP');
  });

  it('validates bid-terms — reserve posture, anti-sniping and retraction policy', () => {
    const terms = parseAuctionBidTermsResponse(responses.validBidTerms);
    assert.equal(terms.auction.minIncrementGbp, 5);
    assert.equal(terms.retraction.closeWindowHours, 12);
    assert.deepEqual(terms.retraction.allowedReasons, [
      'wrong_amount',
      'description_changed',
      'seller_unreachable',
    ]);
    assert.equal(terms.retraction.viewer?.reason, 'allowed');
    assert.equal(terms.viewerRole, 'bidder');
  });

  it('validates the mutation echoes — create, bid, pre-bid, buy-now, retract, watch', () => {
    const created = parseAuctionCreateResponse(responses.validCreate);
    assert.equal(created.idempotent, false);
    assert.equal(created.auction.status, 'upcoming');

    const bid = parseAuctionBidPlacedResponse(responses.validBidPlaced);
    // Post-resolution price can exceed the submitted amount — the echo
    // reports the resolver's answer, not the request.
    assert.equal(bid.auction.currentBidGbp, 145.2);
    assert.equal(bid.auction.extendedBySeconds, 120);
    assert.equal(bid.bid.isProxy, true);

    const preBid = parseAuctionPreBidPlacedResponse(responses.validPreBidPlaced);
    assert.equal(preBid.replaced, true);
    assert.equal(preBid.preBidCount, 6);

    const buyNow = parseAuctionBuyNowResponse(responses.validBuyNow);
    assert.equal(buyNow.isBuyNow, true);
    assert.equal(buyNow.auction.winnerBidderId, 'usr_bidder_07');

    const retract = parseAuctionRetractBidResponse(responses.validRetract);
    assert.equal(retract.auction.minimumNextBidGbp, 132.3);

    assert.equal(parseAuctionCancelPreBidResponse(responses.validCancelPreBid).preBidCount, 4);
    assert.equal(parseAuctionWatchResponse(responses.validWatch).isWatched, true);
  });

  it('validates the lifecycle echoes — awaiting-payment, decline, cancel, lookup', () => {
    const awaiting = parseAuctionAwaitingPaymentResponse(responses.validAwaitingPayment);
    assert.equal(awaiting.auction.status, 'awaiting_payment');

    // end-early adds the winner binding — the shared echo tolerates it.
    const endEarly = parseAuctionAwaitingPaymentResponse(responses.validAwaitingPaymentEndEarly);
    assert.equal(endEarly.auction.winnerBidderId, 'usr_bidder_04');
    assert.equal(endEarly.auction.winningBidGbp, 210);

    const decline = parseAuctionSecondChanceDeclineResponse(responses.validSecondChanceDecline);
    assert.equal(decline.relisted, false);
    assert.equal(decline.secondChanceOfferedTo, 'usr_bidder_09');

    assert.equal(parseAuctionCancelResponse(responses.validCancel).auctionId, 'auc_live_02');

    const lookup = parseAuctionBidLookupResponse(responses.validBidLookup);
    assert.equal(lookup.status, 'acknowledged');
    const retry = parseAuctionBidLookupResponse(responses.validBidLookupRetry);
    assert.equal(retry.ok, false);
    assert.equal(retry.status, 'safe_to_retry');
    // The repaired backend answers 'processing' for an invisible row — a
    // valid envelope, not a rejection (absence is never proof).
    const processing = parseAuctionBidLookupResponse(responses.validBidLookupProcessing);
    assert.equal(processing.ok, true);
    assert.equal(processing.status, 'processing');

    // A seller's launch is reconciled the same way: an invisible lot is
    // 'processing', not a safe-retry claim — the keyed lot row commits
    // behind the listing FOR UPDATE lock a concurrent writer can hold past
    // the client's timeout. The legacy `safe_to_retry` envelope is only
    // tolerated for version skew.
    const launched = parseAuctionLaunchLookupResponse(responses.validAuctionLaunchLookup);
    assert.equal(launched.status, 'acknowledged');
    assert.equal(launched.auction.listingId, 'lst_detail_01');
    const launchRetry = parseAuctionLaunchLookupResponse(responses.validAuctionLaunchLookupRetry);
    assert.equal(launchRetry.status, 'safe_to_retry');
    const launchProcessing = parseAuctionLaunchLookupResponse(responses.validAuctionLaunchLookupProcessing);
    assert.equal(launchProcessing.ok, true);
    assert.equal(launchProcessing.status, 'processing');
    assert.throws(
      () => parseAuctionLaunchLookupResponse({ ok: true, status: 'acknowledged', auction: { id: 'a', listingId: 'l', startsAt: 's', endsAt: 'e', status: 'live' } }),
      /createdAt/,
      'a reconciled launch was accepted without the moment it was created',
    );
  });

  it('validates the Buy Now reconciliation read, including a purchase whose order row is absent', () => {
    const bought = parseAuctionBuyNowLookupResponse(responses.validBuyNowLookup);
    assert.equal(bought.status, 'acknowledged');
    assert.equal(bought.purchase.orderId, 'auc-auc_live_01-7f3c9a21b0d4');
    assert.equal(bought.purchase.amountGbp, 148);
    // The lot figures a reconciliation reports are its current values, not the
    // values at the instant the purchase was attempted.
    assert.equal(bought.auction.settledAt, null);

    // A ledger row predating order provisioning still proves the purchase
    // committed: nulls are the honest shape, not a failure.
    const orderless = parseAuctionBuyNowLookupResponse(responses.validBuyNowLookupOrderless);
    assert.equal(orderless.status, 'acknowledged');
    assert.equal(orderless.purchase.orderId, null);
    assert.equal(orderless.purchase.amountGbp, null);
    assert.equal(orderless.auction.settledAt, '2026-11-27T09:00:00.000Z');

    const retry = parseAuctionBuyNowLookupResponse(responses.validBuyNowLookupRetry);
    assert.equal(retry.ok, false);
    assert.equal(retry.status, 'safe_to_retry');
    // The repaired backend answers 'processing' for an invisible claim —
    // a valid envelope: a still-running purchase is invisible and can
    // still commit, so absence is not a safe-retry proof.
    const processing = parseAuctionBuyNowLookupResponse(responses.validBuyNowLookupProcessing);
    assert.equal(processing.ok, true);
    assert.equal(processing.status, 'processing');

    // Nullability is explicit: the reader must be told the order is unknown, not
    // left to infer it from a missing key.
    assert.throws(
      () => parseAuctionBuyNowLookupResponse({ ok: true, status: 'acknowledged', purchase: { auctionId: 'a', orderStatus: null, amountGbp: 1, committedAt: 'c' }, auction: { currentBidGbp: 1, bidCount: 1, endsAt: 'e', settledAt: null, winnerBidderId: null } }),
      /orderId/,
      'a reconciled purchase was accepted without saying whether its order exists',
    );
    assert.throws(
      () => parseAuctionBuyNowLookupResponse({ ok: true, status: 'acknowledged', purchase: { auctionId: 'a', orderId: null, orderStatus: null, amountGbp: 1, committedAt: 'c' }, auction: { currentBidGbp: 1, bidCount: 'seven', endsAt: 'e', settledAt: null, winnerBidderId: null } }),
      /bidCount/,
      'a reconciled lot was accepted with a bid count that is not a count',
    );
  });

  it('validates the winner-pay envelope — pending handle, paid replay without intent, unpaid', () => {
    const pending = parseAuctionPaymentResponse(responses.validPaymentPending);
    assert.equal(pending.paymentStatus, 'pending');
    assert.equal(pending.intent?.clientSecret, 'pi_secret_xyz');

    // The already-paid replay omits `intent` entirely — optionality is
    // wire reality (no live attempt to describe).
    const paid = parseAuctionPaymentResponse(responses.validPaymentPaidReplay);
    assert.equal(paid.paymentStatus, 'paid');
    assert.equal(paid.intent, undefined);
    assert.equal(paid.auction?.settledAt, '2026-11-13T10:00:00.000Z');

    const unpaid = parseAuctionPaymentResponse(responses.validPaymentStatusUnpaid);
    assert.equal(unpaid.paymentStatus, 'unpaid');
    assert.equal(unpaid.intent, null);

    assert.throws(
      () => parseAuctionPaymentResponse(responses.invalidPaymentStatus),
      /paymentStatus/,
    );
  });

  it('validates the stable error envelope', () => {
    const error = parseAuctionErrorResponse(responses.validError);
    assert.equal(error.code, 'BID_BELOW_MINIMUM');
    assert.throws(() => parseAuctionErrorResponse({ ok: true, error: 'nope' }), /ok/);
  });

  it('validates the cover-media projection on every card read — and rejects a drifted kind', () => {
    // The card placeholder grammar: list, watchlist, home, my-bids and
    // detail rows all carry `coverMedia` (null = no media row owns the
    // imageUrl — the card renders the plain image, as before).
    const list = parseAuctionListPageResponse(responses.validListPage);
    assert.equal(list.items[0]?.coverMedia?.kind, 'image');
    assert.equal(list.items[0]?.coverMedia?.blurhash, 'LEHV6nWB2yk8pyo0adR*.7kCMdnj');
    assert.equal(list.items[0]?.coverMedia?.focalPoint?.y, 0.46);
    assert.equal(list.items[0]?.coverMedia?.derivatives.length, 1);

    const watchlist = parseAuctionWatchlistPageResponse(responses.validWatchlistPage);
    assert.equal(watchlist.items[0]?.coverMedia?.kind, 'image');
    assert.deepEqual(watchlist.items[0]?.coverMedia?.derivatives, []);

    const home = parseAuctionHomeResponse(responses.validHomeResponse);
    assert.equal(home.attention.item?.coverMedia?.kind, 'image');
    // The category rail tile carries the representative image's own
    // projection; a world without a representative image states null.
    assert.equal(home.categoryWorlds[0]?.representativeCoverMedia?.kind, 'image');
    assert.equal(home.categoryWorlds[1]?.representativeCoverMedia, null);

    const myBids = parseAuctionMyBidsPageResponse(responses.validMyBidsPage);
    assert.equal(myBids.items[0]?.auction.coverMedia?.kind, 'image');
    // The no-media row states the absence instead of inventing one.
    assert.equal(myBids.items[1]?.auction.coverMedia, null);

    const detail = parseAuctionDetailResponse(responses.validDetailResponse);
    assert.equal(detail.auction.coverMedia?.kind, 'image');
    assert.equal(detail.auction.coverMedia?.focalPoint?.y, 0.35);

    // A drifted media kind fails at the boundary — the placeholder grammar
    // reads `kind` to keep video covers' ladders image-context-only.
    assert.throws(
      () => parseAuctionListPageResponse(responses.invalidListPageCoverMedia),
      /kind/,
    );
  });
});
