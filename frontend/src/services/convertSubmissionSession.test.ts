/**
 * convertSubmissionSession — durable convert-submission identity.
 *
 * The contract under test (T6 / R9): a conversion whose response was lost
 * keeps its idempotency key + command fingerprint in AsyncStorage so a
 * remount or process death recovers it by key-lookup — and a changed
 * command can never silently reuse the persisted key.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  beginConvertSubmission,
  computeConvertCommandFingerprint,
  loadConvertSubmission,
  markConvertSubmissionResolved,
  rotateConvertSubmission,
} from './convertSubmissionSession';

const USER = 'user_session_test';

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

describe('computeConvertCommandFingerprint', () => {
  it('is canonical — amount precision and currency case do not fork it', () => {
    const a = computeConvertCommandFingerprint({ userId: 'u', izeAmount: 10, fiatCurrency: 'GBP' });
    const b = computeConvertCommandFingerprint({ userId: 'u', izeAmount: 10.0000004, fiatCurrency: 'gbp' });
    expect(a).toBe(b);
  });

  it('changes when the command changes', () => {
    const base = computeConvertCommandFingerprint({ userId: 'u', izeAmount: 10, fiatCurrency: 'GBP' });
    expect(computeConvertCommandFingerprint({ userId: 'u', izeAmount: 11, fiatCurrency: 'GBP' })).not.toBe(base);
    expect(computeConvertCommandFingerprint({ userId: 'u', izeAmount: 10, fiatCurrency: 'EUR' })).not.toBe(base);
    expect(computeConvertCommandFingerprint({ userId: 'u2', izeAmount: 10, fiatCurrency: 'GBP' })).not.toBe(base);
  });
});

describe('beginConvertSubmission', () => {
  beforeEach(() => {
    installInMemoryStorage();
  });

  it('mints and persists an unresolved record for a fresh command', async () => {
    const fp = computeConvertCommandFingerprint({ userId: USER, izeAmount: 5, fiatCurrency: 'GBP' });
    const { record, resumed } = await beginConvertSubmission(USER, fp);
    expect(resumed).toBe(false);
    expect(record.key).toMatch(/^convert_/);
    expect(record.commandFingerprint).toBe(fp);
    expect(record.status).toBe('unresolved');

    // The record is durable — a later load (post-remount / process death)
    // sees the same key, not a fresh mint.
    const persisted = await loadConvertSubmission(USER);
    expect(persisted).toEqual(record);
  });

  it('hands back the unresolved record instead of minting a second key', async () => {
    const fp = computeConvertCommandFingerprint({ userId: USER, izeAmount: 5, fiatCurrency: 'GBP' });
    const first = await beginConvertSubmission(USER, fp);
    const second = await beginConvertSubmission(USER, fp);
    expect(second.resumed).toBe(true);
    expect(second.record.key).toBe(first.record.key);
  });

  it('mints a fresh key once the previous record resolved', async () => {
    const fp = computeConvertCommandFingerprint({ userId: USER, izeAmount: 5, fiatCurrency: 'GBP' });
    const first = await beginConvertSubmission(USER, fp);
    await markConvertSubmissionResolved(USER, first.record.key);
    const second = await beginConvertSubmission(USER, fp);
    expect(second.resumed).toBe(false);
    expect(second.record.key).not.toBe(first.record.key);
  });
});

describe('markConvertSubmissionResolved', () => {
  beforeEach(() => {
    installInMemoryStorage();
  });

  it('stamps the record resolved — it is never deleted back to a reusable state', async () => {
    const fp = computeConvertCommandFingerprint({ userId: USER, izeAmount: 5, fiatCurrency: 'GBP' });
    const { record } = await beginConvertSubmission(USER, fp);
    await markConvertSubmissionResolved(USER, record.key);
    const persisted = await loadConvertSubmission(USER);
    expect(persisted?.status).toBe('resolved');
    expect(persisted?.key).toBe(record.key);
  });

  it('a resolved-this-session key reports resolved even when the stamp write raced', async () => {
    // markConvertSubmissionResolved adds to the in-memory resolvedKeys set
    // before the storage write — a load returning a stale unresolved record
    // is still reported resolved for this process.
    const fp = computeConvertCommandFingerprint({ userId: USER, izeAmount: 7, fiatCurrency: 'GBP' });
    const { record } = await beginConvertSubmission(USER, fp);
    await markConvertSubmissionResolved(USER, record.key);
    // Corrupt the stored status back to unresolved to simulate a lost write.
    vi.mocked(AsyncStorage.getItem).mockImplementationOnce(async () =>
      JSON.stringify({ ...record, status: 'unresolved' }));
    const persisted = await loadConvertSubmission(USER);
    expect(persisted?.status).toBe('resolved');
  });
});

describe('rotateConvertSubmission', () => {
  beforeEach(() => {
    installInMemoryStorage();
  });

  it('replaces the record with a fresh unresolved key and fingerprint', async () => {
    const fp1 = computeConvertCommandFingerprint({ userId: USER, izeAmount: 5, fiatCurrency: 'GBP' });
    const fp2 = computeConvertCommandFingerprint({ userId: USER, izeAmount: 9, fiatCurrency: 'GBP' });
    const first = await beginConvertSubmission(USER, fp1);
    const rotated = await rotateConvertSubmission(USER, fp2);
    expect(rotated.key).not.toBe(first.record.key);
    expect(rotated.commandFingerprint).toBe(fp2);
    const persisted = await loadConvertSubmission(USER);
    expect(persisted).toEqual(rotated);
  });
});

describe('storage failure tolerance', () => {
  it('a failed read mints a fresh key rather than throwing', async () => {
    vi.mocked(AsyncStorage.getItem).mockRejectedValue(new Error('storage dead'));
    const fp = computeConvertCommandFingerprint({ userId: USER, izeAmount: 5, fiatCurrency: 'GBP' });
    const { record, resumed } = await beginConvertSubmission(USER, fp);
    expect(resumed).toBe(false);
    expect(record.key).toMatch(/^convert_/);
  });
});
