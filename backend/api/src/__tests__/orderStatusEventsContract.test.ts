import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Order status transition audit (migration 435 — Robinhood
 * prev_order_state/current_order_state grammar, OBSERVED via REA).
 *
 * Static contract: the trigger that records every genuine status transition
 * must exist, must guard on IS DISTINCT FROM (no-op rewrites record nothing),
 * must key the transition pair into metadata, and must NOT use a
 * deduplication key (a legitimate A→B→…→A→B cycle records both transitions —
 * a dedupe key would silently drop the second). Runs without a DB: it parses
 * the migration source, the same pattern ledgerKindContract uses.
 */

const MIGRATION = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'db', 'migrations', '435_order_status_events.sql',
);

describe('order status transition audit (migration 435)', () => {
  const sql = readFileSync(MIGRATION, 'utf8');

  it('defines the transition recorder as a plpgsql function', () => {
    assert.match(sql, /CREATE OR REPLACE FUNCTION record_order_status_transition\(\)/);
    assert.match(sql, /RETURNS TRIGGER AS \$\$/);
    assert.match(sql, /\$\$ LANGUAGE plpgsql;/);
  });

  it('fires AFTER UPDATE OF status on orders, per row', () => {
    assert.match(sql, /CREATE TRIGGER orders_status_transition_trigger\s+AFTER UPDATE OF status ON orders\s+FOR EACH ROW/);
    assert.match(sql, /EXECUTE FUNCTION record_order_status_transition\(\)/);
  });

  it('records only genuine transitions — IS DISTINCT FROM guard', () => {
    // A no-op rewrite (an UPDATE re-stamping the same status) must record
    // nothing; only a real from≠to pair earns an audit row.
    assert.match(sql, /IF NEW\.status IS DISTINCT FROM OLD\.status THEN/);
  });

  it('keys the transition pair into metadata and leaves the dedupe key NULL', () => {
    assert.match(sql, /jsonb_build_object\('from', OLD\.status, 'to', NEW\.status\)/);
    assert.match(sql, /'order\.status_changed'/);
    assert.match(sql, /'status_trigger'/);
    // The deduplication_key column is written NULL on purpose: the partial
    // unique index must not drop a legitimate repeat transition.
    assert.match(sql, /deduplication_key, metadata\)\s*VALUES \([\s\S]*?\n\s*NULL,\n\s*jsonb_build_object/);
  });

  it('is reversible — the down migration drops trigger then function', () => {
    const down = readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations', '435_order_status_events_down.sql'),
      'utf8',
    );
    const triggerAt = down.indexOf('DROP TRIGGER');
    const functionAt = down.indexOf('DROP FUNCTION');
    assert.ok(triggerAt >= 0 && functionAt > triggerAt, 'down must drop the trigger before the function');
  });
});