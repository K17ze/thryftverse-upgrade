import { describe, expect, it } from 'vitest';
import {
  buyoutIntent,
  buyoutPendingStorageKey,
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
