/**
 * Reserve-release sweep idempotency (2026-12-15 audit closure).
 *
 * POST /ops/payouts/reserve-release-sweep used to append the seller_payable
 * credit/debit legs FIRST and then run an UNCONDITIONAL
 * `UPDATE payout_reserve_holds SET released_at = NOW() WHERE id = $1`.
 * Two overlapping sweeps (cron + manual retry) could both read the same due
 * hold, both post legs, and double-credit seller_payable for one hold.
 *
 * The fix claims the hold with a state-guarded UPDATE
 * (`WHERE released_at IS NULL ... RETURNING`) BEFORE any leg posts: the
 * loser of the race sees zero rows and posts nothing. These tests drive
 * releaseReserveHoldOnce — the exact function the sweep route calls — with
 * a recording fake client.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

import type { ReserveHoldReleaseDeps } from '../lib/walletMoneyPath.js';
import type { DbQueryable } from '../lib/workerHelpers.js';

const { releaseReserveHoldOnce } = await import('../lib/walletMoneyPath.js');

interface FakeClient {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>;
  release: () => void;
}

function setup(options: { unreleasedHoldIds?: number[] } = {}) {
  const unreleased = new Set(options.unreleasedHoldIds ?? [501]);
  const statements: string[] = [];
  const ledgerInserts: Array<Record<string, unknown>> = [];
  const ensuredAccounts: Array<{ ownerType: string; ownerId: string; accountCode: string }> = [];
  let nextAccountId = 900;

  const client: FakeClient = {
    async query(sql: string, params: unknown[] = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      statements.push(norm);
      if (norm.startsWith('UPDATE payout_reserve_holds')) {
        const [holdId] = params as [number];
        if (!unreleased.has(holdId)) {
          return { rows: [], rowCount: 0 };
        }
        unreleased.delete(holdId);
        return {
          rows: [
            {
              id: holdId,
              user_id: `seller_${holdId}`,
              order_id: `order_${holdId}`,
              held_amount_gbp: '12.50',
            },
          ],
          rowCount: 1,
        };
      }
      if (norm.startsWith('INSERT INTO ledger_entries')) {
        // params: accountId, counterparty, direction, amountGbp, amount, currency, ...
        ledgerInserts.push({
          accountId: params[0],
          counterpartyAccountId: params[1],
          direction: params[2],
          amountGbp: params[3],
          sourceType: params[10],
          sourceId: params[11],
          lineType: params[12],
        });
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };

  const deps: ReserveHoldReleaseDeps = {
    async ensureLedgerAccount(_client, ownerType, ownerId, accountCode) {
      ensuredAccounts.push({ ownerType, ownerId, accountCode });
      return (nextAccountId += 1);
    },
    async appendLedgerEntry(_client, input) {
      // The route's real appendLedgerEntry inserts here; record for the
      // leg-count assertion instead of double-recording via SQL.
      ledgerInserts.push({
        accountId: input.accountId,
        counterpartyAccountId: input.counterpartyAccountId,
        direction: input.direction,
        amountGbp: input.amountGbp,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        lineType: input.lineType,
      });
    },
  };

  // The fake satisfies the query shape the money path uses; DbQueryable's
  // overloaded pg signatures accept it only through this boundary cast.
  return { client: client as unknown as DbQueryable, deps, statements, ledgerInserts, ensuredAccounts };
}

test('first sweep of a due hold claims it once and posts both legs after the claim', async () => {
  const { client, deps, statements, ledgerInserts, ensuredAccounts } = setup({
    unreleasedHoldIds: [501],
  });

  const released = await releaseReserveHoldOnce(client, 501, deps);

  assert.deepEqual(released, { holdId: 501, userId: 'seller_501', amountGbp: 12.5 });
  assert.equal(ensuredAccounts.length, 2);
  assert.equal(ledgerInserts.length, 2);
  assert.deepEqual(
    ledgerInserts.map((leg) => leg.direction),
    ['debit', 'credit']
  );
  assert.ok(ledgerInserts.every((leg) => leg.sourceType === 'reserve_release' && leg.sourceId === '501'));

  // The claim UPDATE is the first statement and carries the state guard —
  // legs may never precede it.
  assert.match(statements[0] ?? '', /^UPDATE payout_reserve_holds/);
  assert.match(statements[0] ?? '', /WHERE id = \$1 AND released_at IS NULL/);
  assert.match(statements[0] ?? '', /RETURNING/);
});

test('retried sweep of an already-released hold posts no legs (one effect per hold)', async () => {
  const { client, deps, ledgerInserts, ensuredAccounts } = setup({ unreleasedHoldIds: [] });

  const released = await releaseReserveHoldOnce(client, 501, deps);

  assert.equal(released, null);
  assert.equal(ledgerInserts.length, 0);
  assert.equal(ensuredAccounts.length, 0);
});

test('two sequential sweep attempts of the same hold release exactly once', async () => {
  const { client, deps, ledgerInserts } = setup({ unreleasedHoldIds: [501] });

  const first = await releaseReserveHoldOnce(client, 501, deps);
  const second = await releaseReserveHoldOnce(client, 501, deps);

  assert.equal(first?.holdId, 501);
  assert.equal(second, null);
  assert.equal(ledgerInserts.length, 2, 'only the first attempt posts the debit+credit pair');
});

test('distinct holds are distinct claims — each releases with its own legs', async () => {
  const { client, deps, ledgerInserts } = setup({ unreleasedHoldIds: [501, 502] });

  const first = await releaseReserveHoldOnce(client, 501, deps);
  const second = await releaseReserveHoldOnce(client, 502, deps);

  assert.equal(first?.holdId, 501);
  assert.equal(second?.holdId, 502);
  assert.equal(ledgerInserts.length, 4);
  assert.deepEqual(
    ledgerInserts.map((leg) => leg.sourceId),
    ['501', '501', '502', '502']
  );
});