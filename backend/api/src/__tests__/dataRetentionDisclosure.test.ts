import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildDataRetentionDisclosure } from '../lib/retentionDisclosure.js';
import { BACKUP_EXPIRY_POLICY } from '../lib/backupExpiry.js';
import type { RetentionPolicy } from '../lib/retentionEngine.js';

/**
 * Telling a person how long their data is kept.
 *
 * The application has a real retention regime: `retention_policy` rows are read by the daily sweep in
 * retentionEngine.ts, which deletes or anonymises past the configured TTL and logs every batch for
 * Art. 30. Those rows were reachable only from an admin endpoint, so the retention a person could read
 * was whatever a screen had written down. Two of those written-down claims disagreed with the enforced
 * schedule — a flat "removed within 30 days" against a registry spanning 1 to 730 days, and "tax records
 * for 7 years" against a jurisdiction table that says 2555 days for the US and UK, 2190 for the EU and
 * 1825 for India, China and the Middle East.
 *
 * So the guarantee this file tests is not formatting. It is that the numbers and the legal wording a
 * person sees are the ones the machine acts on, and that nothing is invented or quietly dropped to make
 * the answer tidier.
 */

const readSource = (relativePath: string) =>
  fs.readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');

const policy = (over: Partial<RetentionPolicy> = {}): RetentionPolicy => ({
  id: 'rp_chat_messages',
  dataClass: 'chat_messages',
  ttlDays: 365,
  action: 'anonymise',
  legalBasis: 'Legitimate interest — dispute resolution (UK-GDPR Art. 6(1)(f))',
  ...over,
});

test('the days a person is told are the days the sweep enforces', () => {
  const registry: RetentionPolicy[] = [
    policy({ id: 'rp_chat_messages', dataClass: 'chat_messages', ttlDays: 365, action: 'anonymise' }),
    policy({ id: 'rp_support_transcripts', dataClass: 'support_transcripts', ttlDays: 90 }),
    policy({ id: 'rp_user_sessions', dataClass: 'user_sessions', ttlDays: 30, action: 'delete', legalBasis: 'Security — session lifecycle (UK-GDPR Art. 6(1)(f))' }),
    policy({ id: 'rp_password_reset_tokens', dataClass: 'password_reset_tokens', ttlDays: 1, action: 'delete', legalBasis: 'Security — token expiry (UK-GDPR Art. 6(1)(f))' }),
    policy({ id: 'rp_analytics_events', dataClass: 'analytics_events', ttlDays: 730, action: 'delete', legalBasis: 'Legitimate interest — product analytics, 2-year retention (UK-GDPR Art. 6(1)(f))' }),
  ];

  const disclosure = buildDataRetentionDisclosure(registry);

  assert.deepEqual(
    disclosure.items.map((item) => [item.dataClass, item.ttlDays, item.action]),
    [
      ['chat_messages', 365, 'anonymise'],
      ['support_transcripts', 90, 'anonymise'],
      ['user_sessions', 30, 'delete'],
      ['password_reset_tokens', 1, 'delete'],
      ['analytics_events', 730, 'delete'],
    ],
  );
  assert.deepEqual(disclosure.warnings, []);
  assert.equal(disclosure.source, 'retention_policy');
});

test('a legal basis is passed through in the words it was written in', () => {
  const basis = 'Legitimate interest — dispute resolution (UK-GDPR Art. 6(1)(f))';
  const [item] = buildDataRetentionDisclosure([policy({ legalBasis: `  ${basis}  ` })]).items;

  assert.equal(item.legalBasis, basis);
});

test('a rule with no stated legal basis is reported as having none, not supplied one', () => {
  const blank = buildDataRetentionDisclosure([
    policy({ legalBasis: null }),
    policy({ dataClass: 'support_agent_runs', legalBasis: '   ' }),
  ]);

  assert.deepEqual(blank.items.map((item) => item.legalBasis), [null, null]);
});

test('an unusable policy is reported, never dropped quietly', () => {
  const disclosure = buildDataRetentionDisclosure([
    policy({ ttlDays: 0 }),
    policy({ dataClass: 'user_sessions', ttlDays: -12 }),
    policy({ dataClass: 'ai_usage_events', ttlDays: 90.5 }),
    policy({ dataClass: 'notification_events', action: 'archive' as RetentionPolicy['action'] }),
    policy({ dataClass: 'media_assets_deleted', ttlDays: 30, action: 'delete' }),
  ]);

  assert.deepEqual(disclosure.items.map((item) => item.dataClass), ['media_assets_deleted']);
  assert.deepEqual(
    disclosure.warnings.map((warning) => [warning.dataClass, warning.reason]),
    [
      ['chat_messages', 'ttl_not_a_positive_integer'],
      ['user_sessions', 'ttl_not_a_positive_integer'],
      ['ai_usage_events', 'ttl_not_a_positive_integer'],
      ['notification_events', 'action_not_supported'],
    ],
  );
});

test('an empty or missing registry is an empty schedule, not a guess at one', () => {
  assert.deepEqual(buildDataRetentionDisclosure([]).items, []);
  assert.deepEqual(buildDataRetentionDisclosure(null).items, []);
  assert.deepEqual(buildDataRetentionDisclosure(undefined).items, []);
});

test('the backup window is the one the expiry worker honours, and a bad override cannot invent another', () => {
  assert.equal(buildDataRetentionDisclosure([]).backupRetentionDays, BACKUP_EXPIRY_POLICY.retentionDays);
  assert.equal(buildDataRetentionDisclosure([], 999).backupRetentionDays, 999);
  assert.equal(
    buildDataRetentionDisclosure([], 0 as number).backupRetentionDays,
    BACKUP_EXPIRY_POLICY.retentionDays,
  );
});

test('a person can reach their own retention schedule without being an administrator', () => {
  const source = readSource('../routes/retention.ts');
  const routeIndex = source.indexOf("app.get('/users/me/data-retention'");

  assert.ok(routeIndex >= 0, 'the user-facing retention route has gone missing');

  const body = source.slice(routeIndex, source.indexOf("app.get('/admin/retention/policies'", routeIndex));
  assert.ok(body.length > 0 && body.length < 2000, 'the user route body is not separable from the admin routes');
  assert.ok(!body.includes('ensureAdmin'), 'a person needs admin rights to read their own retention schedule');
  assert.ok(body.includes('resolveAuthenticatedUserId'), 'the route must resolve whose data this is');
  assert.ok(
    body.includes('getRetentionPolicies(db)') && source.includes("from '../lib/retentionEngine.js'"),
    'the disclosure must come from the same policies the sweep enforces, not a second list of them',
  );
});

test('the seeded registry is what the disclosure is measured against', () => {
  // Migration 175 is where the schedule actually exists. If a policy is added there, the app has to be
  // able to say what it covers — which is asserted from the app side in dataPrivacyJourneyContract.test.ts.
  const migration = readSource('../db/migrations/175_retention_policy.sql');
  const seeded = [...migration.matchAll(/^\s*\('([a-z_]+)', '([a-z_]+)', (\d+), '(anonymise|delete)'/gm)]
    .map((match) => ({ id: match[1], dataClass: match[2], ttlDays: Number(match[3]), action: match[4] }));

  assert.ok(seeded.length >= 9, 'the retention registry no longer reads as the seeded policy set');

  const disclosure = buildDataRetentionDisclosure(
    seeded.map((row) => policy({ id: row.id, dataClass: row.dataClass, ttlDays: row.ttlDays, action: row.action as RetentionPolicy['action'] })),
  );
  assert.equal(disclosure.items.length, seeded.length);
  assert.deepEqual(disclosure.warnings, []);

  const shortest = Math.min(...disclosure.items.map((item) => item.ttlDays));
  const longest = Math.max(...disclosure.items.map((item) => item.ttlDays));
  assert.equal(shortest, 1, 'the shortest window in the registry changed');
  assert.equal(longest, 730, 'the longest window in the registry changed');
});
