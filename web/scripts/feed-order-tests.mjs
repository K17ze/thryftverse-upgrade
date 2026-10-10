// Pure reconciliation tests for the feed-continuity hook — the exact
// ledger cases (no unit runner in this repo; Node 24 strips the source's
// types natively, so the test imports the implementation itself rather
// than a copy). Run: node --test scripts/feed-order-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileFeedOrder } from '../src/components/home/useStableFeedOrder.ts';

const unit = (id, extra) => ({ id, ...extra });

test('incoming b/a/c over previous a/b returns a/b/c', () => {
  const { ids, units } = reconcileFeedOrder(
    ['a', 'b'],
    [unit('b'), unit('a'), unit('c')],
  );
  assert.deepEqual(ids, ['a', 'b', 'c']);
  assert.deepEqual(units.map((u) => u.id), ['a', 'b', 'c']);
});

test('latest data replaces the object for an id without moving it', () => {
  const { ids, units } = reconcileFeedOrder(
    ['a', 'b'],
    [unit('a', { v: 2 }), unit('b', { v: 1 })],
  );
  assert.deepEqual(ids, ['a', 'b']);
  assert.equal(units[0].v, 2);
  assert.equal(units[1].v, 1);
});

test('absent id is retained but never rendered; undo restores its slot', () => {
  // Hide b — the id keeps its slot in the committed order, but no unit
  // ships to the renderer.
  const hidden = reconcileFeedOrder(['a', 'b', 'c'], [unit('a'), unit('c')]);
  assert.deepEqual(hidden.ids, ['a', 'b', 'c']);
  assert.deepEqual(hidden.units.map((u) => u.id), ['a', 'c']);
  // Undo — b re-enters the incoming page and lands back at index 1.
  const restored = reconcileFeedOrder(hidden.ids, [
    unit('a'),
    unit('b'),
    unit('c'),
  ]);
  assert.deepEqual(restored.units.map((u) => u.id), ['a', 'b', 'c']);
});

test('duplicate incoming id takes the first unit', () => {
  const { units } = reconcileFeedOrder(
    ['a'],
    [unit('a', { v: 1 }), unit('a', { v: 9 })],
  );
  assert.equal(units.length, 1);
  assert.equal(units[0].v, 1);
});

test('new scope (empty order) accepts incoming order', () => {
  const { ids, units } = reconcileFeedOrder(
    [],
    [unit('z'), unit('y'), unit('x')],
  );
  assert.deepEqual(ids, ['z', 'y', 'x']);
  assert.deepEqual(units.map((u) => u.id), ['z', 'y', 'x']);
});

test('incoming order for new ids follows server order within an epoch', () => {
  // A new page arriving out of previous order still appends in the
  // server's own sequence — presentation stability is pinned to the
  // browsed selection, not a re-sort of fresh material.
  const { ids } = reconcileFeedOrder(
    ['a'],
    [unit('c'), unit('b'), unit('a')],
  );
  assert.deepEqual(ids, ['a', 'c', 'b']);
});
