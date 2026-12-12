const test = require('node:test');
const assert = require('node:assert/strict');
const { projectCoOwnMarket } = require('./coownMarketProjection');
const { parseCoOwnAssetDetailResponse } = require('../contracts/coown');
const fixtures = require('../contracts/coown.responses.json');

test('keeps execution price and timestamp paired to the snapshot', () => {
    assert.deepEqual(projectCoOwnMarket({
      snapshot: {
        lastExecutionPriceGbp: 12.4,
        lastExecutionAt: '2026-12-04T09:30:00.000Z',
        sourceAsOf: '2026-12-04T09:31:00.000Z',
        connectionStatus: 'live',
        bestBidGbp: 12.2,
        bestAskGbp: 12.6,
      },
      legacyLastTradePriceGbp: 11.9,
      appraisedValueGbp: 13,
      unitPriceGbp: 10,
    }), {
      executionPriceGbp: 12.4,
      executionAt: '2026-12-04T09:30:00.000Z',
      executionSource: 'snapshot',
      appraisalValueGbp: 13,
      referencePriceGbp: 10,
      bestBidGbp: 12.2,
      bestAskGbp: 12.6,
      sourceAsOf: '2026-12-04T09:31:00.000Z',
      connectionStatus: 'live',
    });
});

test('does not backfill an empty snapshot execution from the legacy field', () => {
    const result = projectCoOwnMarket({
      snapshot: { lastExecutionPriceGbp: null, lastExecutionAt: null, connectionStatus: 'stale' },
      legacyLastTradePriceGbp: 12.4,
      unitPriceGbp: 10,
    });
    assert.equal(result.executionPriceGbp, null);
    assert.equal(result.executionAt, null);
    assert.equal(result.referencePriceGbp, 10);
});

test('uses the legacy value only when no snapshot exists and never invents its time', () => {
    assert.deepEqual(projectCoOwnMarket({ legacyLastTradePriceGbp: 12.4, unitPriceGbp: 10 }), {
      executionPriceGbp: 12.4,
      executionAt: null,
      executionSource: 'legacy',
      appraisalValueGbp: null,
      referencePriceGbp: 10,
      bestBidGbp: null,
      bestAskGbp: null,
      sourceAsOf: null,
      connectionStatus: null,
    });
});

test('rejects invalid prices and timestamps while preserving the server market state', () => {
    assert.deepEqual(projectCoOwnMarket({
      snapshot: {
        lastExecutionPriceGbp: Infinity,
        lastExecutionAt: 'not a timestamp',
        sourceAsOf: 'not a timestamp',
        connectionStatus: 'degraded',
        bestBidGbp: -1,
        bestAskGbp: 12,
      },
      appraisedValueGbp: 0,
      unitPriceGbp: 10,
    }), {
      executionPriceGbp: null,
      executionAt: null,
      sourceAsOf: null,
      connectionStatus: 'degraded',
      bestBidGbp: null,
      bestAskGbp: 12,
      referencePriceGbp: 10,
      executionSource: null,
      appraisalValueGbp: null,
    });
});

test('shared asset read contract accepts the degraded market verdict used by native and web', () => {
  const response = structuredClone(fixtures.validAssetDetail);
  response.item.marketSnapshot.connectionStatus = 'degraded';
  assert.equal(parseCoOwnAssetDetailResponse(response).item.marketSnapshot.connectionStatus, 'degraded');
});
