/**
 * listingQuantityAvailability — pins the stock/quantity contract that the
 * marketplace listing model previously lacked entirely (migration 392):
 *
 *  1. listings.quantity_available is INTEGER NOT NULL DEFAULT 1 with a
 *     non-negative CHECK — additive, no backfill and no destructive change.
 *  2. POST /listings accepts an optional integer quantityAvailable (1..999,
 *     default 1) and persists it; an older client's idempotent retry keeps
 *     the stored count instead of resetting it to 1.
 *  3. GET /listings (card) and GET /listings/:id (detail) both select the
 *     column and project it as the number `quantityAvailable`, keeping every
 *     existing field around it.
 *
 * The two projections live inline in index.ts — there is no separate
 * listing-card mapper — and importing index.ts would boot the server plus
 * its DB/Redis pools. This test is therefore a source guard over the real
 * route bodies (the same convention as offerFloor.test.ts), so it runs with
 * no live DB.
 *
 * Deliberately NOT pinned here: any decrement on purchase/checkout/order.
 * Stock movement is a follow-up; this migration is the read/write contract
 * only, which is why the migration test asserts there is no UPDATE/backfill.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..');
const migrationsDir = path.join(srcRoot, 'db', 'migrations');

const readSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), 'utf8').replace(/\s+/g, ' ');

/** Slice one route body out of the collapsed index.ts source. */
function routeBlock(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `route block start not found: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to > from, `route block end not found after ${start}: ${end}`);
  return source.slice(from, to);
}

// ── Migration ────────────────────────────────────────────────────────

test('migration 392 adds quantity_available INTEGER NOT NULL DEFAULT 1 with a non-negative CHECK', () => {
  const forward = readdirSync(migrationsDir).filter(
    (name) =>
      /^392[^0-9]/.test(name) &&
      name.endsWith('.sql') &&
      !name.endsWith('_down.sql'),
  );
  assert.equal(forward.length, 1, 'expected exactly one forward 392 migration');

  const sql = readFileSync(path.join(migrationsDir, forward[0]), 'utf8').replace(
    /\s+/g,
    ' ',
  );

  assert.match(
    sql,
    /ALTER TABLE listings ADD COLUMN IF NOT EXISTS quantity_available INTEGER NOT NULL DEFAULT 1/,
  );
  assert.match(
    sql,
    /ADD CONSTRAINT listings_quantity_available_nonnegative CHECK \(quantity_available >= 0\)/,
  );
  assert.match(sql, /COMMENT ON COLUMN listings\.quantity_available IS/);

  // The DEFAULT is the entire backfill: no UPDATE, no destructive DROP.
  // If a future migration needs a backfill it belongs in its own file, not
  // silently in 392 (whose checksum is now fixed once applied).
  assert.doesNotMatch(sql, /\bUPDATE\s+listings\b/i);
  assert.doesNotMatch(sql, /\bDROP\s+(COLUMN|TABLE|CONSTRAINT)\b/i);
});

// ── POST /listings write contract ────────────────────────────────────

test('POST /listings accepts optional integer quantityAvailable 1..999 and persists it', () => {
  const index = readSrc('index.ts');
  const create = routeBlock(
    index,
    "app.post('/listings', {",
    "app.get('/listings/:listingId'",
  );

  // Framework schema (defence in depth) and Zod semantic validation.
  assert.ok(
    create.includes(
      "quantityAvailable: { type: 'integer', minimum: 1, maximum: 999 }",
    ),
    'Fastify body schema must accept quantityAvailable 1..999',
  );
  assert.ok(
    create.includes(
      'quantityAvailable: z.number().int().min(1).max(999).optional()',
    ),
    'Zod schema must accept an optional integer quantityAvailable 1..999',
  );

  // Real column in the INSERT, with absent resolved to the column default.
  assert.match(create, /quantity_available/);
  assert.match(create, /COALESCE\(\$\d+::integer, 1\)/);

  // Upsert must not reset a stored count when an older client retries
  // without the field — the parameter stays NULL in that case while
  // EXCLUDED.quantity_available has already become 1.
  assert.match(
    create,
    /quantity_available = COALESCE\(\$\d+::integer, listings\.quantity_available\)/,
  );
});

// ── Read projections ─────────────────────────────────────────────────

test('GET /listings card projection selects and emits quantityAvailable', () => {
  const list = routeBlock(
    readSrc('index.ts'),
    "app.get('/listings', async",
    'registerSearchExtendedRoutes(',
  );

  assert.match(list, /l\.quantity_available/, 'card query must select the column');
  assert.match(
    list,
    /quantityAvailable: row\.quantity_available/,
    'card payload must emit quantityAvailable',
  );
  // The row type must match the selected column or strict TS fails.
  assert.match(list, /quantity_available: number;/);
});

test('GET /listings/:listingId detail projection selects and emits quantityAvailable', () => {
  const detail = routeBlock(
    readSrc('index.ts'),
    "app.get('/listings/:listingId', async",
    'registerPoliciesRoutes(',
  );

  assert.match(detail, /l\.quantity_available/, 'detail query must select the column');
  assert.match(
    detail,
    /quantityAvailable: row\.quantity_available/,
    'detail payload must emit quantityAvailable',
  );
  assert.match(detail, /quantity_available: number;/);
});

test('GET /listings/:listingId projects authoritative seller reach and effective-away gates', () => {
  const detail = routeBlock(
    readSrc('index.ts'),
    "app.get('/listings/:listingId', async",
    'registerPoliciesRoutes(',
  );

  assert.match(detail, /u\.reach_state AS seller_reach_state/);
  assert.match(detail, /u\.holiday_mode_until::text AS holiday_mode_until/);
  assert.match(detail, /reachState: row\.seller_reach_state/);
  assert.match(detail, /const sellerAway = isEffectivelyAway\(row\.holiday_mode, row\.holiday_mode_until\)/);
  assert.match(detail, /holidayMode: sellerAway/);
  assert.match(detail, /holidayModeUntil: sellerAway && Number\.isFinite\(parsedAwayUntil\)/);
  assert.match(detail, /awayMessage: sellerAway \? row\.away_message/);
});
