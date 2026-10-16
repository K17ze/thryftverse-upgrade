import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { summariseExportRecords, totalExportRecords } from '../lib/exportRecordCounts.js';

/**
 * What a person is told their export contains.
 *
 * The export builders gather twenty-seven categories of a user's data. Both of them also wrote out, by
 * hand, a map of thirteen record counts beside the payload they had just assembled. Nothing could fail
 * when a category was added, and none of them did: listings, chat messages, the wallet ledger, wallet
 * operations, payout requests, reviews, saved listings, saved searches, follows, blocks, the compliance
 * profile and the preference rows were exported and uncounted, in the stored audit record and therefore
 * in anything a future screen might read from it.
 *
 * The counts are now derived from the payload, so the guarantee here is not that the helper counts
 * correctly in isolation — it is that the code which stores the counts is the code that built the
 * payload, and that no list of category names can be written out again beside it.
 */

const readSource = (relativePath: string) =>
  fs.readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');

test('an array of rows counts as its length, and the total is the sum of the named parts', () => {
  const counts = summariseExportRecords({
    addresses: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    orders: [],
    listings: new Array(12).fill({ id: 'l' }),
  });

  assert.deepEqual(counts, { addresses: 3, orders: 0, listings: 12 });
  assert.equal(totalExportRecords(counts), 15);
});

test('a single present record counts as one, because it is a record about the person', () => {
  const counts = summariseExportRecords({
    user: { id: 'u1', username: 'thryft' },
    complianceProfile: { kycStatus: 'verified' },
    notificationPreferences: { push: true },
  });

  assert.deepEqual(counts, { user: 1, complianceProfile: 1, notificationPreferences: 1 });
  assert.equal(totalExportRecords(counts), 3);
});

test('metadata and absent records are not counted as data about the person', () => {
  const counts = summariseExportRecords({
    exportedAt: '2026-10-16T17:00:00.000Z',
    requestId: 'req_1',
    consentedAt: true,
    complianceProfile: null,
    addresses: undefined,
    somethingElse: 7,
  });

  assert.deepEqual(counts, {});
  assert.equal(totalExportRecords(counts), 0);
  assert.deepEqual(summariseExportRecords(null), {});
  assert.deepEqual(summariseExportRecords(undefined), {});
});

test('the count map preserves the order the bundle was assembled in', () => {
  const counts = summariseExportRecords({ listings: [{}], addresses: [{}], orders: [{}] });
  assert.deepEqual(Object.keys(counts), ['listings', 'addresses', 'orders']);
});

test('the async export worker derives its counts instead of listing categories beside the payload', () => {
  const source = readSource('../workers/handlers/dsarExportHandler.ts');

  assert.ok(
    source.includes('summariseExportRecords('),
    'the DSAR worker should count the bundle it just built, not a list of names written out beside it',
  );
  assert.ok(
    !/records:\s*\{[\s\S]{0,1600}?paymentMethods:/.test(source),
    'a hand-written record-count map has come back; it is the thing that under-reported the export',
  );
});

test('the counting rule is the same one the app uses to show these numbers to a person', () => {
  // The client applies the identical rule in frontend/src/services/accountApi.ts, and its own test
  // asserts that behaviour directly. What this check protects is the fact the two sides follow one
  // rule: if they diverge, the total printed above the per-category rows is not the sum of the rows
  // beneath it. Whitespace is normalised because a formatting change is not a meaning change.
  const clientSource = fs
    .readFileSync(fileURLToPath(new URL('../../../../frontend/src/services/accountApi.ts', import.meta.url)), 'utf8')
    .replace(/\s+/g, ' ');

  assert.ok(
    clientSource.includes('Array.isArray(value) ? value.length : value && typeof value === "object" ? 1 : 0') ||
      clientSource.includes("Array.isArray(value) ? value.length : value && typeof value === 'object' ? 1 : 0"),
    'the client no longer counts a present record as one, so the two sides now report different totals',
  );
});
