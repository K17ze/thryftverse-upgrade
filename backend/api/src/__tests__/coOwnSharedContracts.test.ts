import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import responses from '../../../../packages/contracts/coown.responses.json' with { type: 'json' };
import {
  COOWN_DEFAULT_TIME_IN_FORCE,
  COOWN_ORDER_PRICE_SCALE,
  formatCoOwnOrderPrice,
  parseCoOwnAssetDetailResponse,
  parseCoOwnAssetPageResponse,
  parseCoOwnIssuanceResponse,
  parseCoOwnPolicyResponse,
  parseCoOwnSyndicatePageResponse,
  parseCoOwnSyndicateResponse,
} from '../../../../packages/contracts/coown.js';

describe('shared Co-Own contracts used by mobile, web, and API', () => {
  it('accepts the shared backend issuance response fixture and rejects the missing-id regression', () => {
    const parsed = parseCoOwnIssuanceResponse(responses.validIssuance);
    assert.equal(parsed.asset.id, 'coown_asset_contract_01');
    assert.throws(() => parseCoOwnIssuanceResponse(responses.invalidIssuance), /Invalid Co-Own issuance response/);
  });

  it('validates shared policy limits and order semantics', () => {
    assert.deepEqual(parseCoOwnPolicyResponse(responses.validPolicy), {
      version: 'coown-v1', maxIssuanceUnits: 20, maxOrderUnits: 20, maxBuyoutUnits: 100,
    });
    assert.throws(() => parseCoOwnPolicyResponse(responses.invalidPolicy), /maxOrderUnits/);
    assert.equal(COOWN_ORDER_PRICE_SCALE, 4);
    assert.equal(COOWN_DEFAULT_TIME_IN_FORCE, 'GTC90');
    assert.equal(formatCoOwnOrderPrice(1.2345), '1.2345');
  });

  it('validates asset page and detail wire projections without changing GBP major units', () => {
    const page = parseCoOwnAssetPageResponse(responses.validAssetPage);
    assert.equal(page.items[0]?.unitPriceGbp, 12.3456);
    assert.equal(page.items[0]?.volume24hGbp, 987.65);
    assert.equal(page.nextCursor, null);
    const detail = parseCoOwnAssetDetailResponse(responses.validAssetDetail);
    assert.equal(detail.item.unitPriceGbp, 12.3456);
    assert.equal((detail.item as unknown as { marketSnapshot: { lastExecutionPriceGbp: number } }).marketSnapshot.lastExecutionPriceGbp, 12.25);
    assert.equal((detail.item as unknown as { legacyProviderNote: string }).legacyProviderNote, 'forward-compatible extension');
    assert.equal(JSON.stringify(detail.item), JSON.stringify(responses.validAssetDetail.item));
    assert.throws(() => parseCoOwnAssetPageResponse(responses.invalidAssetPageMoney), /unitPriceGbp/);

    const legacy = parseCoOwnAssetPageResponse(responses.validLegacyAssetPage);
    assert.equal(legacy.items[0]?.id, 'asset_legacy_01');
    assert.equal((legacy.items[0] as unknown as { legacyMoneyLabel: string }).legacyMoneyLabel, 'GBP 1.2500');
    assert.equal(parseCoOwnAssetPageResponse(responses.validEmptyAssetPage).items.length, 0);
    assert.throws(() => parseCoOwnAssetDetailResponse({
      ...responses.validAssetDetail,
      item: { ...responses.validAssetDetail.item, marketSnapshot: { ...responses.validAssetDetail.item.marketSnapshot, connectionStatus: 'broken' } },
    }), /marketSnapshot connectionStatus/);

    // The legacy list/detail aliases and omitted optional fields remain valid.
    assert.equal(parseCoOwnAssetPageResponse({ ok: true, assets: page.items }).items.length, 1);
    assert.equal(parseCoOwnAssetDetailResponse({ ok: true, asset: detail.item }).item.id, 'asset_read_01');
  });

  it('validates shared syndicate page/detail fields and rejects coercible bad shapes', () => {
    const page = parseCoOwnSyndicatePageResponse(responses.validSyndicatePage);
    const item = page.items[0] as unknown as { minContributionGbp: number; members: Array<{ contributionGbp: number }>; executions: Array<{ units: number | null }> };
    assert.equal(item.minContributionGbp, 10.25);
    assert.equal(item.members[0]?.contributionGbp, 25.5);
    assert.deepEqual(item.executions[0]?.units, null);
    assert.throws(() => parseCoOwnSyndicateResponse(responses.invalidSyndicateStatus), /status/);
    assert.throws(() => parseCoOwnSyndicateResponse({
      ok: true,
      syndicate: { ...page.items[0], minContributionGbp: '10.25' },
    }), /minContributionGbp/);
  });
});
