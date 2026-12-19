import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { summariseExportRecords, totalExportRecords } from '../lib/exportRecordCounts.js';
import { EXPORT_ROW_LIMITS, EXPORT_ROW_LIMITS_NOTE, buildExportRowLimits } from '../lib/exportRowLimits.js';

/**
 * What a person is told their export contains.
 *
 * The export builders gather twenty-eight categories of a user's data. Both of them also wrote out, by
 * hand, a map of thirteen record counts beside the payload they had just assembled. Nothing could fail
 * when a category was added, and none of them did: listings, chat messages, the wallet ledger, wallet
 * operations, payout requests, reviews, saved listings, saved searches, follows, blocks, the compliance
 * profile and the preference rows were exported and uncounted, in the stored audit record and therefore
 * in anything a future screen might read from it.
 *
 * The counts are now derived from the payload, so the guarantee here is not that the helper counts
 * correctly in isolation — it is that the code which stores the counts is the code that built the
 * payload, and that no list of category names can be written out again beside it.
 *
 * The same rule extends to the export's bounds: most categories carry a LIMIT, the copy is therefore a
 * bounded slice of the person's history (Art. 15(3)), and the slice must say so. The caps live in one
 * constant that both builders interpolate into their queries, so the disclosed bound cannot drift from
 * the query that applied it.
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

test('the async worker gathers the privacy-consent toggles the settings screens write', () => {
  // user_privacy_consents is where the settings consent toggles land
  // (PATCH /users/me/consent). Erasure already deletes the table — the export
  // used to skip it, so a data subject could see their legal-document
  // consents but never the privacy toggles they actually set.
  const source = readSource('../workers/handlers/dsarExportHandler.ts');

  assert.ok(
    source.includes('FROM user_privacy_consents'),
    'the DSAR export must query user_privacy_consents — erasure deletes it, so the copy must carry it',
  );
  assert.ok(
    /privacyConsents: unknown \| null;/.test(source),
    "the worker's declared row shape must include the privacy-consent record",
  );
  assert.ok(
    source.includes('privacyConsents: privacyConsents.rows[0] ?? null'),
    'the gathered privacy-consent row must reach the payload',
  );
});

test('the synchronous export fallback gathers the same table', () => {
  const source = readSource('../index.ts');

  assert.ok(
    source.includes('FROM user_privacy_consents'),
    'the synchronous GET /users/me/export fallback must query user_privacy_consents too — it is the same copy the worker produces',
  );
  assert.ok(
    source.includes('privacyConsents: privacyConsents.rows[0] ?? null'),
    'the synchronous fallback must carry the privacy-consent row in its payload',
  );
});

test('the CCPA request-data export gathers the same table as the DSAR builders', () => {
  // POST /compliance/ccpa/request-data is a disclosure surface of the same
  // data: it returned the legal-document consents but not the privacy
  // toggles the settings screens write, so the two disclosure surfaces
  // disagreed about what "your data" contains. Same projection discipline.
  const source = readSource('../routes/compliance.ts');

  assert.ok(
    source.includes('FROM user_privacy_consents'),
    'the CCPA request-data export must query user_privacy_consents — the DSAR copy carries it, so this one must too',
  );
  assert.ok(
    source.includes('privacyConsents: privacyConsents.rows[0] ?? null'),
    'the CCPA payload must carry the privacy-consent row, not only the legal-document consents',
  );
});

test('both export builders disclose the row caps they applied', () => {
  // A bounded copy that says nothing about its bound reads as the whole
  // picture (Art. 15(3)). The disclosure and the LIMIT clauses read from the
  // same constant, so neither can be changed without the other.
  const worker = readSource('../workers/handlers/dsarExportHandler.ts');
  const route = readSource('../index.ts');

  for (const [builder, source] of [['async worker', worker], ['synchronous route', route]] as const) {
    assert.ok(
      source.includes('rowLimits: buildExportRowLimits()'),
      `the ${builder} must state its row caps in the payload — an undisclosed bound reads as the whole picture`,
    );
    assert.ok(
      source.includes('EXPORT_ROW_LIMITS.'),
      `the ${builder}'s LIMIT clauses must interpolate the shared caps so the disclosure cannot drift from the queries`,
    );
  }
});

test('the synchronous route derives its stored counts instead of listing categories beside the payload', () => {
  // The worker has been held to this rule; the route shipped the same
  // hand-made twelve-count map beside a twenty-seven-category payload and
  // silently dropped every category added after the map.
  const source = readSource('../index.ts');

  assert.ok(
    source.includes('records: summariseExportRecords(exportData)'),
    'the synchronous route must count the payload it just built, not a list of names written out beside it',
  );
});

test('the caps disclosure is a note plus one bound per capped category, and nothing else', () => {
  const disclosure = buildExportRowLimits();

  assert.equal(disclosure.note, EXPORT_ROW_LIMITS_NOTE);
  assert.ok(EXPORT_ROW_LIMITS_NOTE.trim().length > 20, 'the note must be a sentence, not a label');

  for (const [category, cap] of Object.entries(EXPORT_ROW_LIMITS)) {
    assert.ok(Number.isInteger(cap) && cap > 0, `${category}'s cap must be a positive integer`);
    assert.equal(disclosure[category], cap, `${category} lost its bound in the disclosure`);
  }

  // No phantom entries: every key besides the note is a capped category, so
  // a category cannot grow a LIMIT without the disclosure growing with it.
  const disclosedCategories = Object.keys(disclosure).filter((key) => key !== 'note');
  assert.deepEqual(
    [...disclosedCategories].sort(),
    Object.keys(EXPORT_ROW_LIMITS).sort(),
  );
});
