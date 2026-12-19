import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountScope, setAccountScope } from '../lib/accountScope';
import { ApiRequestError } from '../lib/apiClient';
import { appStorage } from '../storage/mmkv';

const gateway = vi.hoisted(() => ({
  createListingOfferOnApi: vi.fn(),
  counterListingOfferOnApi: vi.fn(),
  lookupOfferByIdempotencyKey: vi.fn(),
}));
vi.mock('./listingOffersApi', () => gateway);

import { consumeOfferAttempt, decodeOfferAttempt, offerAttemptKey, runOfferAttempt } from './listingOfferAttempt';

const target = { listingId: 'listing-1' };
const terms = { offerPriceGbp: 72.5, expiryHours: 24, conversationId: 'thread-1' };
const buyerKey = offerAttemptKey('buyer-1', target);
const receipt = {
  id: 'offer-1', offeredByUserId: 'buyer-1', listingId: target.listingId,
  parentOfferId: null, offerPriceGbp: terms.offerPriceGbp,
};

beforeEach(() => {
  vi.resetAllMocks();
  setAccountScope('buyer-1');
  appStorage.clearAll();
});

describe('durable listing offer attempt', () => {
  it('writes before sending and resends identical terms after a temporarily missing result', async () => {
    const scope = getAccountScope();
    gateway.createListingOfferOnApi.mockImplementationOnce(async (body) => {
      expect(decodeOfferAttempt(appStorage.getString(buyerKey), 'buyer-1', target)?.idempotencyKey).toBe(body.idempotencyKey);
      throw new ApiRequestError('response lost');
    });
    expect(await runOfferAttempt(scope, target, { kind: 'submit', terms })).toEqual({ status: 'unconfirmed' });
    const key = gateway.createListingOfferOnApi.mock.calls[0][0].idempotencyKey;
    gateway.lookupOfferByIdempotencyKey.mockResolvedValue({ status: 'safe_to_retry' });
    expect(await runOfferAttempt(scope, target, { kind: 'check', idempotencyKey: key })).toEqual({ status: 'missing' });
    expect(await runOfferAttempt(scope, target, { kind: 'submit', terms: { ...terms, offerPriceGbp: 50 } })).toEqual({ status: 'unconfirmed' });
    gateway.createListingOfferOnApi.mockResolvedValueOnce(receipt);
    expect(await runOfferAttempt(scope, target, { kind: 'retry', idempotencyKey: key })).toMatchObject({ status: 'confirmed', expiryHours: 24 });
    expect(gateway.createListingOfferOnApi.mock.calls[0]).toEqual(gateway.createListingOfferOnApi.mock.calls[1]);
    expect(appStorage.getString(buyerKey)).toBeDefined();
    consumeOfferAttempt(scope, target, key);
    expect(appStorage.getString(buyerKey)).toBeUndefined();
  });

  it('treats an unconfirmed lookup as not-yet-visible, keeping the same-key resend available', async () => {
    // The repaired lookup only proves existence: the keyed row commits
    // behind the listing lock, so a still-processing read is not proof the
    // offer is absent. The attempt keeps its key and the recovery UI's
    // same-key resend — deduped server-side by the replay check and the
    // (author, key) unique index — stays the offered action.
    const scope = getAccountScope();
    gateway.createListingOfferOnApi.mockRejectedValueOnce(new ApiRequestError('response lost'));
    expect(await runOfferAttempt(scope, target, { kind: 'submit', terms })).toEqual({ status: 'unconfirmed' });
    const key = gateway.createListingOfferOnApi.mock.calls[0][0].idempotencyKey;
    gateway.lookupOfferByIdempotencyKey.mockResolvedValue({ status: 'processing' });
    expect(await runOfferAttempt(scope, target, { kind: 'check', idempotencyKey: key })).toEqual({ status: 'missing' });
    // The attempt still holds the original key — nothing spent it.
    expect(decodeOfferAttempt(appStorage.getString(buyerKey), 'buyer-1', target)?.idempotencyKey).toBe(key);
  });

  it('does not transfer an in-flight result to a different account', async () => {
    const scope = getAccountScope();
    let respond!: (result: unknown) => void;
    gateway.createListingOfferOnApi.mockReturnValueOnce(new Promise(resolve => { respond = resolve; }));
    const request = runOfferAttempt(scope, target, { kind: 'submit', terms });
    setAccountScope('buyer-2');
    respond(receipt);
    expect(await request).toEqual({ status: 'ignored' });
    const record = decodeOfferAttempt(appStorage.getString(buyerKey), 'buyer-1', target)!;
    expect(await runOfferAttempt(getAccountScope(), target, { kind: 'check', idempotencyKey: record.idempotencyKey }))
      .toEqual({ status: 'ignored' });
    expect(gateway.lookupOfferByIdempotencyKey).not.toHaveBeenCalled();
    setAccountScope('buyer-1');
    gateway.lookupOfferByIdempotencyKey.mockResolvedValueOnce({ status: 'acknowledged', value: receipt });
    expect(await runOfferAttempt(getAccountScope(), target, { kind: 'check', idempotencyKey: record.idempotencyKey }))
      .toMatchObject({ status: 'confirmed' });
  });

  it('keeps a counter scoped to its parent and rejects a mismatched receipt', async () => {
    const scope = getAccountScope();
    const counterTarget = { ...target, parentOfferId: 'parent-1' };
    gateway.counterListingOfferOnApi.mockResolvedValueOnce({ ...receipt, parentOfferId: 'different-parent' });
    expect(await runOfferAttempt(scope, counterTarget, { kind: 'submit', terms })).toEqual({ status: 'unconfirmed' });
    expect(appStorage.getString(buyerKey)).toBeUndefined();
    expect(gateway.counterListingOfferOnApi.mock.calls[0][0]).toBe('parent-1');
    expect(appStorage.getString(offerAttemptKey('buyer-1', counterTarget))).toBeDefined();
  });

  it('allows an edited offer after a definite first rejection', async () => {
    const scope = getAccountScope();
    const refusal = new ApiRequestError('below floor', 422, { code: 'OFFER_BELOW_FLOOR' });
    gateway.createListingOfferOnApi.mockRejectedValueOnce(refusal);
    expect(await runOfferAttempt(scope, target, { kind: 'submit', terms })).toEqual({ status: 'rejected', error: refusal });
    expect(appStorage.getString(buyerKey)).toBeUndefined();
  });

  it('scopes a seller-authored targeted attempt to its recipient', async () => {
    // The seller composes a private offer to one buyer: the recipient is
    // part of the attempt key (two targets never share a pending attempt)
    // and rides the create payload; the pre-targeting key shape is unchanged
    // so existing buyer attempts stay decodable.
    expect(offerAttemptKey('seller-1', { ...target, targetUserId: 'buyer-1' }))
      .not.toBe(offerAttemptKey('seller-1', { ...target, targetUserId: 'buyer-2' }));
    expect(offerAttemptKey('buyer-1', target)).toBe(buyerKey);

    setAccountScope('seller-1');
    const sellerScope = getAccountScope();
    const sellerTarget = { listingId: 'listing-1', targetUserId: 'buyer-1' };
    gateway.createListingOfferOnApi.mockResolvedValueOnce({
      ...receipt, offeredByUserId: 'seller-1',
    });
    expect(await runOfferAttempt(sellerScope, sellerTarget, { kind: 'submit', terms }))
      .toMatchObject({ status: 'confirmed', expiryHours: 24 });

    const input = gateway.createListingOfferOnApi.mock.calls[0][0] as { targetUserId?: string };
    expect(input.targetUserId).toBe('buyer-1');
    // The stored attempt carries the target so an idempotent replay re-sends
    // the identical private offer to the same recipient.
    const stored = decodeOfferAttempt(
      appStorage.getString(offerAttemptKey('seller-1', sellerTarget)), 'seller-1', sellerTarget,
    );
    expect(stored?.targetUserId).toBe('buyer-1');
  });
});
