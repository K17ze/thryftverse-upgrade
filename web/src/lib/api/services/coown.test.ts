import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { fetchCoOwnAssets, fetchCoOwnWatchlist, fetchCoOwnPortfolio } from './coown';
import type { CoOwnAsset } from '../../contracts/coown';
import { resolveDataMode } from '../../dataMode';
import { reservedIzeLabel } from '../../../components/coown/format';
import { evaluateTradeGate } from '../../../components/coown/asset/trading/tradeGates';
import { hubPositionRows } from '../../../components/coown/hub/hubTypes';

afterEach(() => mock.restoreAll());

test('an API-configured run selects live data unless a fixture run was explicitly requested', () => {
  assert.equal(resolveDataMode(undefined, 'http://localhost:4000'), 'live');
  assert.equal(resolveDataMode(undefined, undefined), 'fixture');
  assert.equal(resolveDataMode('fixture', 'http://localhost:4000'), 'fixture');
  assert.equal(resolveDataMode('live', undefined), 'live');
  assert.throws(() => resolveDataMode('liv', 'http://localhost:4000'));
});

test('the real HTTP adapter transmits lifecycle, exact category and movers ordering together', async () => {
  process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000';
  let requested!: URL;
  mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    requested = new URL(String(input));
    return Response.json({ ok: true, items: [], nextCursor: 'page-two' });
  });
  const result = await fetchCoOwnAssets({ segment: 'trading', category: 'Watches', sort: 'movers', search: 'archive', limit: 60 });
  assert.equal(requested.pathname, '/api/v1/co-own/assets');
  assert.equal(requested.searchParams.get('segment'), 'trading');
  assert.equal(requested.searchParams.get('category'), 'Watches');
  assert.equal(requested.searchParams.get('sort'), 'movers');
  assert.equal(requested.searchParams.get('search'), 'archive');
  assert.equal(result.nextCursor, 'page-two');
});

test('watchlist hydration follows every cursor, deduplicates boundaries and retains later assets', async () => {
  const requests: URL[] = [];
  mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(String(input)); requests.push(url);
    return Response.json(url.searchParams.has('cursor')
      ? { items: [{ id: 'boundary' }, { id: 'beyond-first-page' }], nextCursor: null }
      : { items: [{ id: 'first' }, { id: 'boundary' }], nextCursor: 'page-two' });
  });
  const assets = await fetchCoOwnWatchlist();
  assert.deepEqual(assets.map(asset => asset.id), ['first', 'boundary', 'beyond-first-page']);
  assert.equal(requests[1].searchParams.get('cursor'), 'page-two');
});

test('a broken watchlist cursor cannot loop or return a truncated success', async () => {
  mock.method(globalThis, 'fetch', async () => Response.json({ items: [{ id: 'first' }], nextCursor: 'same' }));
  await assert.rejects(fetchCoOwnWatchlist(), /pagination did not advance/);
});


test('portfolio holdings render outside the loaded public catalogue and preserve backend valuations', async () => {
  mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, holdings: [{
    assetId: 'owned-off-page', title: 'Owned archive', totalUnits: 3, costBasisGbp: 120,
    unitPriceGbp: 50, marketValueGbp: 137.25, unrealisedPnlGbp: 17.25, markBasis: 'last_trade',
  }], partial: false }));
  const result = await fetchCoOwnPortfolio();
  const [row] = hubPositionRows(result.positions, []);
  assert.equal(row.position.assetId, 'owned-off-page');
  assert.equal(row.title, 'Owned archive');
  assert.equal(row.value, 137.25);
  assert.equal(row.pnlPct, 17.25 / 120 * 100);
});

test('a missing portfolio valuation cannot be replaced by the public offering price', async () => {
  mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, holdings: [{
    assetId: 'unpriced', title: 'Awaiting mark', totalUnits: 2, costBasisGbp: 100,
    unitPriceGbp: null, marketValueGbp: null, unrealisedPnlGbp: null, markBasis: 'none',
  }], partial: true }));
  const result = await fetchCoOwnPortfolio();
  const [row] = hubPositionRows(result.positions, [{ id: 'unpriced', unitPriceGbp: 500 } as CoOwnAsset]);
  assert.equal(result.partial, true);
  assert.equal(row.value, null);
  assert.equal(row.pnlPct, null);
});


test('confirmed reservations retain every milli-1ZE rather than rounding away the obligation', () => {
  assert.equal(reservedIzeLabel(31267), '31.267 1ZE');
  assert.equal(reservedIzeLabel(0), '0.000 1ZE');
  assert.equal(reservedIzeLabel(NaN), 'Reservation unavailable');
});

test('live funding is deferred to the backend without bypassing unit or eligibility checks', () => {
  const input = { units: 1, maxOrderUnits: 20, orderType: 'limit' as const, limitPriceGbp: 10,
    isOffline: false, isGuest: false, wallet: null, side: 'buy' as const, holdingUnits: 0,
    filledUnits: 1, izeAvailable: null, requiredIze: null, totalUnits: 100, deferFundingToServer: true };
  assert.equal(evaluateTradeGate(input).canSubmit, true);
  assert.equal(evaluateTradeGate({ ...input, units: 21 }).canSubmit, false);
  assert.equal(evaluateTradeGate({ ...input, eligibility: { eligible: false } }).canSubmit, false);
  assert.equal(evaluateTradeGate({ ...input, deferFundingToServer: false }).canSubmit, false);
  assert.equal(evaluateTradeGate({ ...input, requiredIze: 5000.001 }).requireHold, true);
});
