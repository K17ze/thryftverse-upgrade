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
});
