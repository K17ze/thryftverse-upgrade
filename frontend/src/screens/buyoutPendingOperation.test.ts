import { describe, expect, it } from 'vitest';
import { isMutationOutcomeUnknown } from '../lib/apiClient';
import {
  buyoutIntent,
  buyoutPendingStorageKey,
  buyoutSubmitGate,
  readBuyoutPendingOperation,
  serializeBuyoutPendingOperation,
} from './buyoutPendingOperation';

describe('buyout pending operation persistence', () => {
  const record = {
    version: 1 as const,
    ownerId: 'account/a',
    assetId: 'asset:1',
    intent: buyoutIntent(12.5, 3),
    idempotencyKey: 'buyout-key-123456',
  };

  it('uses separate storage keys for each account and asset', () => {
    expect(buyoutPendingStorageKey('account/a', 'asset:1'))
      .not.toBe(buyoutPendingStorageKey('account/b', 'asset:1'));
    expect(buyoutPendingStorageKey('account/a', 'asset:1'))
      .not.toBe(buyoutPendingStorageKey('account/a', 'asset:2'));
  });

  it('round trips an owner and intent bound pending operation', () => {
    expect(readBuyoutPendingOperation(serializeBuyoutPendingOperation(record), record.ownerId, record.assetId))
      .toEqual(record);
  });

  it('rejects another account, asset, changed intent and ownerless legacy strings', () => {
    const stored = serializeBuyoutPendingOperation(record);
    expect(readBuyoutPendingOperation(stored, 'account/b', record.assetId)).toBeNull();
    expect(readBuyoutPendingOperation(stored, record.ownerId, 'asset:2')).toBeNull();
    expect(readBuyoutPendingOperation(stored, record.ownerId, record.assetId, buyoutIntent(13, 3))).toBeNull();
    expect(readBuyoutPendingOperation('buyout-legacy-key', record.ownerId, record.assetId)).toBeNull();
  });

  it('fails closed on malformed records and malformed JSON', () => {
    expect(readBuyoutPendingOperation('{"version":1}', record.ownerId, record.assetId)).toBeNull();
    expect(readBuyoutPendingOperation('{', record.ownerId, record.assetId)).toBeNull();
    expect(readBuyoutPendingOperation(undefined, record.ownerId, record.assetId)).toBeNull();
  });
});

describe('buyout submit gate', () => {
  const pending = { idempotencyKey: 'buyout-key-123456', intent: buyoutIntent(12.5, 3) };

  it('offers no safe replay before the attempt has been read back', () => {
    // A lookup that has not run, and a lookup that answered for another key,
    // are both "we do not know". Neither may tell the buyer it is safe to try
    // again, and neither may say the offer is missing.
    expect(buyoutSubmitGate({ pending, checkedKey: null, intent: pending.intent }).state)
      .toBe('awaiting_check');
    expect(buyoutSubmitGate({ pending, checkedKey: 'some-other-key', intent: pending.intent }).state)
      .toBe('awaiting_check');
  });

  it('permits the identical offer only once the key is known to have created nothing', () => {
    expect(buyoutSubmitGate({ pending, checkedKey: pending.idempotencyKey, intent: pending.intent }).state)
      .toBe('replay_same_offer');
  });

  it('refuses a different offer under a key that is still unresolved', () => {
    // This is the request the server answers with IDEMPOTENCY_KEY_REUSED. The
    // gate is what keeps the screen from making it by accident.
    expect(buyoutSubmitGate({
      pending,
      checkedKey: pending.idempotencyKey,
      intent: buyoutIntent(13, 3),
    }).state).toBe('changed_offer');
    expect(buyoutSubmitGate({
      pending,
      checkedKey: pending.idempotencyKey,
      intent: buyoutIntent(12.5, 4),
    }).state).toBe('changed_offer');
    // Units expressed as "all available" and as a number are different requests.
    expect(buyoutSubmitGate({
      pending,
      checkedKey: pending.idempotencyKey,
      intent: buyoutIntent(12.5, undefined),
    }).state).toBe('changed_offer');
  });

  it('treats an untracked attempt as free, not as a check in progress', () => {
    expect(buyoutSubmitGate({ pending: null, checkedKey: null, intent: pending.intent }).state)
      .toBe('free');
    expect(buyoutSubmitGate({ pending: null, checkedKey: 'buyout-key-123456', intent: pending.intent }).state)
      .toBe('free');
  });
});

describe('buyout create outcome classification', () => {
  // The three refusals POST /co-own/assets/:assetId/buyout-offers can answer
  // before its handler writes anything (backend/api/src/routes/coOwn.ts:6034,
  // :6055, :6117). None of them is an unknown outcome, and each one was
  // previously treated as one here.
  it('reads a reused key as the refusal the server says it is', () => {
    expect(isMutationOutcomeUnknown({
      isNetworkError: false, status: 409, code: 'IDEMPOTENCY_KEY_REUSED',
    })).toBe(false);
  });

  it('reads a rate limit and an expired session as refusals', () => {
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: 429 })).toBe(false);
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: 401 })).toBe(false);
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: 400 })).toBe(false);
  });

  it('reads the outcomes this surface can genuinely produce as unknown', () => {
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: 502 })).toBe(true);
    expect(isMutationOutcomeUnknown({ isNetworkError: true, status: undefined })).toBe(true);
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: undefined })).toBe(true);
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: 499, code: 'WRITE_RESULT_UNKNOWN' })).toBe(true);
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: 409, code: 'IDEMPOTENCY_IN_PROGRESS' })).toBe(true);
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: 201 }, true)).toBe(true);
  });
});
