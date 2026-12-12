/**
 * buyIzeSubmissionSession — durable fiat → 1ZE purchase identity.
 *
 * The contract under test: a purchase whose response was lost keeps its
 * idempotency key + command fingerprint in AsyncStorage so a remount or
 * process death recovers it by key-lookup — and a changed command (a new
 * typed amount, or a different funding currency) can never silently reuse the
 * persisted key and debit a second time for money already moved.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  beginBuyIzeSubmission,
  computeBuyIzeCommandFingerprint,
  loadBuyIzeSubmission,
  markBuyIzeSubmissionResolved,
  rotateBuyIzeSubmission,
} from './buyIzeSubmissionSession';

const USER = 'user_buy_1ze_test';

/** Back the global AsyncStorage mock with a real Map so records persist
 *  across "process restarts" (repeated module calls) inside a test. */
function installInMemoryStorage() {
  const store = new Map<string, string>();
  vi.mocked(AsyncStorage.getItem).mockImplementation(
    async (key: string) => store.get(key) ?? null,
  );
  vi.mocked(AsyncStorage.setItem).mockImplementation(
    async (key: string, value: string) => { store.set(key, value); },
  );
  vi.mocked(AsyncStorage.removeItem).mockImplementation(
    async (key: string) => { store.delete(key); },
  );
  return store;
}

describe('computeBuyIzeCommandFingerprint', () => {
  it('is canonical — amount precision and currency case do not fork it', () => {
    const a = computeBuyIzeCommandFingerprint({ userId: 'u', fiatAmount: 10, fiatCurrency: 'GBP' });
    const b = computeBuyIzeCommandFingerprint({ userId: 'u', fiatAmount: 10.0000004, fiatCurrency: 'gbp' });
    expect(a).toBe(b);
  });

  it('changes when the command changes', () => {
    const base = computeBuyIzeCommandFingerprint({ userId: 'u', fiatAmount: 10, fiatCurrency: 'GBP' });
    expect(computeBuyIzeCommandFingerprint({ userId: 'u', fiatAmount: 11, fiatCurrency: 'GBP' })).not.toBe(base);
    expect(computeBuyIzeCommandFingerprint({ userId: 'u', fiatAmount: 10, fiatCurrency: 'EUR' })).not.toBe(base);
    expect(computeBuyIzeCommandFingerprint({ userId: 'u2', fiatAmount: 10, fiatCurrency: 'GBP' })).not.toBe(base);
  });
});

describe('beginBuyIzeSubmission', () => {
  beforeEach(() => {
    installInMemoryStorage();
  });

  it('mints and persists an unresolved record for a fresh command', async () => {
    const fp = computeBuyIzeCommandFingerprint({ userId: USER, fiatAmount: 5, fiatCurrency: 'GBP' });
    const { record, resumed } = await beginBuyIzeSubmission(USER, fp);
    expect(resumed).toBe(false);
    expect(record.key).toMatch(/^buy1ze_/);
    expect(record.commandFingerprint).toBe(fp);
    expect(record.status).toBe('unresolved');

    // The record is durable — a later load (post-remount / process death) sees
    // the same key, not a fresh mint. This is the whole point: the old
    // in-memory ref died with the sheet and orphaned the purchase.
    const persisted = await loadBuyIzeSubmission(USER);
    expect(persisted).toEqual(record);
  });

  it('hands back the unresolved record instead of minting a second key', async () => {
    const fp = computeBuyIzeCommandFingerprint({ userId: USER, fiatAmount: 5, fiatCurrency: 'GBP' });
    const first = await beginBuyIzeSubmission(USER, fp);
    const second = await beginBuyIzeSubmission(USER, fp);
    expect(second.resumed).toBe(true);
    expect(second.record.key).toBe(first.record.key);
  });

  it('mints a fresh key once the previous record resolved', async () => {
    const fp = computeBuyIzeCommandFingerprint({ userId: USER, fiatAmount: 5, fiatCurrency: 'GBP' });
    const first = await beginBuyIzeSubmission(USER, fp);
    await markBuyIzeSubmissionResolved(USER, first.record.key);
    const second = await beginBuyIzeSubmission(USER, fp);
    expect(second.resumed).toBe(false);
    expect(second.record.key).not.toBe(first.record.key);
  });
});

describe('markBuyIzeSubmissionResolved', () => {
  beforeEach(() => {
    installInMemoryStorage();
  });

  it('stamps the record resolved — it is never deleted back to a reusable state', async () => {
    const fp = computeBuyIzeCommandFingerprint({ userId: USER, fiatAmount: 5, fiatCurrency: 'GBP' });
    const { record } = await beginBuyIzeSubmission(USER, fp);
    await markBuyIzeSubmissionResolved(USER, record.key);
    const persisted = await loadBuyIzeSubmission(USER);
    expect(persisted?.status).toBe('resolved');
    expect(persisted?.key).toBe(record.key);
  });

  it('a resolved-this-session key reports resolved even when the stamp write raced', async () => {
    const fp = computeBuyIzeCommandFingerprint({ userId: USER, fiatAmount: 7, fiatCurrency: 'GBP' });
    const { record } = await beginBuyIzeSubmission(USER, fp);
    await markBuyIzeSubmissionResolved(USER, record.key);
    // Corrupt the stored status back to unresolved to simulate a lost write.
    vi.mocked(AsyncStorage.getItem).mockImplementationOnce(async () =>
      JSON.stringify({ ...record, status: 'unresolved' }));
    const persisted = await loadBuyIzeSubmission(USER);
    expect(persisted?.status).toBe('resolved');
  });
});

describe('rotateBuyIzeSubmission', () => {
  beforeEach(() => {
    installInMemoryStorage();
  });

  it('replaces the record with a fresh unresolved key and fingerprint', async () => {
    const fp1 = computeBuyIzeCommandFingerprint({ userId: USER, fiatAmount: 5, fiatCurrency: 'GBP' });
    const fp2 = computeBuyIzeCommandFingerprint({ userId: USER, fiatAmount: 9, fiatCurrency: 'GBP' });
    const first = await beginBuyIzeSubmission(USER, fp1);
    const rotated = await rotateBuyIzeSubmission(USER, fp2);
    expect(rotated.key).not.toBe(first.record.key);
    expect(rotated.commandFingerprint).toBe(fp2);
    const persisted = await loadBuyIzeSubmission(USER);
    expect(persisted).toEqual(rotated);
  });
});

describe('storage failure tolerance', () => {
  it('a failed read mints a fresh key rather than throwing', async () => {
    vi.mocked(AsyncStorage.getItem).mockRejectedValue(new Error('storage dead'));
    const fp = computeBuyIzeCommandFingerprint({ userId: USER, fiatAmount: 5, fiatCurrency: 'GBP' });
    const { record, resumed } = await beginBuyIzeSubmission(USER, fp);
    expect(resumed).toBe(false);
    expect(record.key).toMatch(/^buy1ze_/);
  });
});
