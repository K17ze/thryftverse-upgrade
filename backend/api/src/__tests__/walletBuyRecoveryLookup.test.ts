import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * The fiat -> 1ZE buy writes a `wallet_idempotency_keys` row under
 * `operation = 'buy_1ze'`, but the shared by-key lookup only matched
 * `convert_1ze_to_fiat`. A lost buy response was therefore unrecoverable: the
 * client could only retry blind (double-debit risk) or leave the buyer unsure.
 *
 * These assertions pin the repaired contract: the lookup takes the operation as
 * a validated parameter, filters the row by it, and returns the buy-shaped
 * payload (`purchase`) as well as the sell-shaped one (`conversion`).
 */

const source = readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8');

const LOOKUP_SIGNATURE = "app.get('/wallet/1ze/:userId/conversions/lookup-by-key/:idempotencyKey'";

function lookupSection(): string {
  const start = source.indexOf(LOOKUP_SIGNATURE);
  assert.ok(start >= 0, 'the 1ZE by-key lookup route must exist');
  const end = source.indexOf('app.post(', start);
  assert.ok(end > start, 'the lookup route must be followed by another route');
  return source.slice(start, end);
}

test('the 1ZE lookup accepts the buy operation as a validated parameter', () => {
  const section = lookupSection();
  assert.match(
    section,
    /z\.enum\(\['convert_1ze_to_fiat', 'buy_1ze'\]\)/,
    'operation must be constrained to the two operations that write the table',
  );
  assert.match(
    section,
    /z\.enum\(\['convert_1ze_to_fiat', 'buy_1ze'\]\)\.default\('convert_1ze_to_fiat'\)/,
    'the default must preserve the existing sell-direction contract',
  );
});

test('the lookup filters the idempotency row by the requested operation', () => {
  const section = lookupSection();
  assert.match(section, /AND operation = \$3/, 'the row must be selected by operation');
  assert.match(
    section,
    /\[userId, idempotencyKey, operation\]/,
    'the operation must be bound as a query parameter, never interpolated',
  );
  assert.ok(
    !/operation = 'convert_1ze_to_fiat'/.test(section),
    'a hardcoded sell operation would hide every buy attempt again',
  );
});

test('an acknowledged lookup returns the buy-shaped payload as well as the sell one', () => {
  const section = lookupSection();
  assert.match(section, /purchase: responsePayload\?\.purchase \?\? null/);
  assert.match(section, /conversion: responsePayload\?\.conversion \?\? null/);
  assert.match(section, /wallet: responsePayload\?\.wallet \?\? null/);
  assert.match(section, /operation,/, 'the answer must name the operation it resolved');
});

test('an invisible row is still reported as processing, never as a safe retry', () => {
  const section = lookupSection();
  assert.match(section, /status: 'processing' as const/);
  assert.ok(
    !/status: 'not_found'/.test(section),
    'absence must not be presented as proof that the command can be re-issued under a new key',
  );
});
