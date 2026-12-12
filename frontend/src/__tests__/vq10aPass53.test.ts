import { describe, it, expect } from 'vitest';
import {
  mapApiErrorToTransactionError,
  type AuctionErrorDetails,
} from '../utils/transactionSheetLogic';

// ── PASS 5.3: Structured error metadata propagation ──

describe('PASS 5.3: mapApiErrorToTransactionError — structured metadata', () => {
  it('uses structuredDetails.buyNowPriceGbp for BUY_NOW_REVIEW_REQUIRED', () => {
    const details: AuctionErrorDetails = { buyNowPriceGbp: 250 };
    const result = mapApiErrorToTransactionError(
      new Error('buy now'),
      'fallback',
      'BUY_NOW_REVIEW_REQUIRED',
      409,
      'Your bid meets or exceeds the Buy Now price.',
      false,
      details,
    );
    expect(result.kind).toBe('buy_now_review_required');
    expect(result.buyNowPriceGbp).toBe(250);
  });

  it('falls back to regex when structuredDetails absent for BUY_NOW_REVIEW_REQUIRED', () => {
    const result = mapApiErrorToTransactionError(
      new Error('buy now'),
      'fallback',
      'BUY_NOW_REVIEW_REQUIRED',
      409,
      'Your bid meets or exceeds the Buy Now price (250.00). Use Buy Now to purchase this item immediately.',
      false,
    );
    expect(result.kind).toBe('buy_now_review_required');
    expect(result.buyNowPriceGbp).toBe(250);
  });

  it('uses structuredDetails.currentBuyNowPriceGbp for BUY_NOW_PRICE_CHANGED', () => {
    const details: AuctionErrorDetails = { currentBuyNowPriceGbp: 180 };
    const result = mapApiErrorToTransactionError(
      new Error('price changed'),
      'fallback',
      'BUY_NOW_PRICE_CHANGED',
      409,
      'The Buy Now price has changed.',
      false,
      details,
    );
    expect(result.kind).toBe('buy_now_price_changed');
    expect(result.currentBuyNowPriceGbp).toBe(180);
  });

  it('falls back to regex when structuredDetails absent for BUY_NOW_PRICE_CHANGED', () => {
    const result = mapApiErrorToTransactionError(
      new Error('price changed'),
      'fallback',
      'BUY_NOW_PRICE_CHANGED',
      409,
      'The Buy Now price has changed to 180.00',
      false,
    );
    expect(result.kind).toBe('buy_now_price_changed');
    expect(result.currentBuyNowPriceGbp).toBe(180);
  });

  it('uses structuredDetails.minimumNextBidGbp for minimum_changed', () => {
    const details: AuctionErrorDetails = { minimumNextBidGbp: 22.5 };
    const result = mapApiErrorToTransactionError(
      new Error('min'),
      'fallback',
      'BID_BELOW_MINIMUM',
      400,
      'Bid must be at least 22.50 GBP',
      false,
      details,
    );
    expect(result.kind).toBe('minimum_changed');
    expect(result.updatedMinimumGbp).toBe(22.5);
  });

  it('falls back to regex when structuredDetails absent for minimum_changed', () => {
    const result = mapApiErrorToTransactionError(
      new Error('min'),
      'fallback',
      null,
      400,
      'Bid must be at least 22.50 GBP',
      false,
    );
    expect(result.kind).toBe('minimum_changed');
    expect(result.updatedMinimumGbp).toBe(22.5);
  });

  it('prefers structuredDetails over regex for minimum_changed', () => {
    const details: AuctionErrorDetails = { minimumNextBidGbp: 30 };
    const result = mapApiErrorToTransactionError(
      new Error('min'),
      'fallback',
      null,
      400,
      'Bid must be at least 22.50 GBP',
      false,
      details,
    );
    expect(result.kind).toBe('minimum_changed');
    expect(result.updatedMinimumGbp).toBe(30);
  });
});

// ── PASS 5.3: IDEMPOTENCY_KEY_REUSED error mapping ──

describe('PASS 5.3: mapApiErrorToTransactionError — IDEMPOTENCY_KEY_REUSED', () => {
  it('maps 409 with IDEMPOTENCY_KEY_REUSED code as definitive retryable', () => {
    const result = mapApiErrorToTransactionError(
      new Error('reused'),
      'fallback',
      'IDEMPOTENCY_KEY_REUSED',
      409,
      'Idempotency key already used with a different payload.',
      false,
    );
    expect(result.kind).toBe('idempotency_key_reused');
    expect(result.isAmbiguous).toBe(false);
    expect(result.canRetry).toBe(true);
    expect(result.transactionPossible).toBe(true);
  });

  it('maps the live-stream IDEMPOTENCY_PAYLOAD_MISMATCH 409 the same way, not as auction ended', () => {
    const result = mapApiErrorToTransactionError(
      new Error('mismatch'),
      'fallback',
      'IDEMPOTENCY_PAYLOAD_MISMATCH',
      409,
      'clientBidId was already used with a different payload',
      false,
    );
    expect(result.kind).toBe('idempotency_key_reused');
    expect(result.transactionPossible).toBe(true);
  });

  it('idempotency_key_reused is not ambiguous (safe to reset key)', () => {
    const result = mapApiErrorToTransactionError(
      new Error('reused'),
      'fallback',
      'IDEMPOTENCY_KEY_REUSED',
      409,
      'Idempotency key already used with a different payload.',
      false,
    );
    expect(result.isAmbiguous).toBe(false);
  });
});

// ── A 409 that has not finished deciding, and a refusal that was never sent ──

describe('a same-key bid still committing is “not yet”, not a closed lot', () => {
  it('does not tell a bidder their auction ended while their own bid is landing', () => {
    const result = mapApiErrorToTransactionError(
      new Error('in flight'),
      'fallback',
      'IDEMPOTENCY_IN_PROGRESS',
      409,
      'A bid with this idempotency key is still in progress. Retry to fetch the result.',
      false,
    );
    expect(result.kind).toBe('transaction_in_progress');
    expect(result.isAmbiguous).toBe(true);
    expect(result.canRetry).toBe(true);
    expect(result.transactionPossible).toBe(true);
    // The sheet treats it as an unknown outcome and reconciles, instead of ending the lot.
    expect(result.kind).not.toBe('auction_ended');
  });

  it('reads the reason from the payload too, because older routes carry it only there', () => {
    const result = mapApiErrorToTransactionError(
      new Error('in flight'),
      'fallback',
      null,
      409,
      'IDEMPOTENCY_IN_PROGRESS',
      false,
    );
    expect(result.kind).toBe('transaction_in_progress');
    // `parseApiError` surfaces the machine token as the message, so the sheet must never render it.
    expect(result.messageKey).toBe('serverError');
    expect(result.message).not.toContain('IDEMPOTENCY_IN_PROGRESS');
  });

  it('still calls an unexplained 409 what it is: the lot closed', () => {
    const result = mapApiErrorToTransactionError(
      new Error('closed'),
      'fallback',
      null,
      409,
      'Bidding is no longer open for this auction.',
      false,
    );
    expect(result.kind).toBe('auction_ended');
    expect(result.isAmbiguous).toBe(false);
  });
});

describe('a refusal made before the request is not an unknown outcome', () => {
  it('keeps the copy the owner authored instead of rendering its English fallback', () => {
    const guard = Object.assign(new Error('You are offline. Reconnect and try again.'), {
      messageKey: 'offlineRetry',
    });
    const result = mapApiErrorToTransactionError(guard, 'fallback', null, undefined, guard.message, false);
    expect(result.kind).toBe('not_dispatched');
    expect(result.messageKey).toBe('offlineRetry');
    expect(result.isAmbiguous).toBe(false);
    expect(result.canRetry).toBe(true);
  });

  it('does not send the bidder to check activity for a bid that was never attempted', () => {
    const guard = Object.assign(new Error('Bid submission is not available right now.'), {
      messageKey: 'bidUnavailable',
    });
    const result = mapApiErrorToTransactionError(guard, 'fallback', null, undefined, guard.message, false);
    expect(result.isAmbiguous).toBe(false);
    expect(result.messageKey).toBe('bidUnavailable');
  });
});
