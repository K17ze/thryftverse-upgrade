import { beforeEach, describe, expect, it, vi } from 'vitest';
import sharedResponses from '../../../packages/contracts/coown.responses.json';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson }));
vi.mock('../constants/runtimeFlags',async importOriginal=>({...(await importOriginal<typeof import('../constants/runtimeFlags')>()),ENABLE_RUNTIME_MOCKS:false}));

import { createCoOwnAsset, fetchCoOwnPriceHistory, listCoOwnAssetsPage } from './marketApi';

describe('Co-Own price history cancellation', () => {
  beforeEach(() => fetchJson.mockReset());

  it('forwards the optional signal separately from query parameters', async () => {
    fetchJson.mockResolvedValue({ interval: '1h', candles: [] });
    const controller = new AbortController();

    await fetchCoOwnPriceHistory('asset / one', {
      interval: '1h',
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
      signal: controller.signal,
    });

    expect(fetchJson).toHaveBeenCalledWith(
      '/co-own/assets/asset%20%2F%20one/price-history?interval=1h&from=2026-01-01T00%3A00%3A00.000Z&to=2026-01-02T00%3A00%3A00.000Z',
      undefined,
      { signal: controller.signal },
    );
  });

  it('keeps the legacy two-argument fetch call when no signal is supplied', async () => {
    fetchJson.mockResolvedValue({ interval: '4h', candles: [] });

    await fetchCoOwnPriceHistory('asset-1', { interval: '4h' });

    expect(fetchJson).toHaveBeenCalledWith('/co-own/assets/asset-1/price-history?interval=4h');
  });
});

describe('createCoOwnAsset response contract', () => {
  beforeEach(() => fetchJson.mockReset());

  it('maps the backend asset.id and preserves the returned asset', async () => {
    fetchJson.mockResolvedValue(sharedResponses.validIssuance);
    const result = await createCoOwnAsset({
      listingId: 'listing-123', issuerId: 'user-123', totalUnits: 4,
      unitPriceGbp: 100, unitPriceStable: 130, settlementMode: 'ONEZE', legalVehicleType: 'spv',
    });
    expect(result.asset.id).toBe(sharedResponses.validIssuance.asset.id);
    expect(fetchJson).toHaveBeenCalledWith('/co-own/assets', expect.objectContaining({ method: 'POST' }));
  });

  it('rejects success payloads that omit the authoritative asset id', async () => {
    fetchJson.mockResolvedValue(sharedResponses.invalidIssuance);
    await expect(createCoOwnAsset({
      listingId: 'listing-123', issuerId: 'user-123', totalUnits: 4,
      unitPriceGbp: 100, unitPriceStable: 130, settlementMode: 'ONEZE', legalVehicleType: 'spv',
    })).rejects.toThrow('Invalid Co-Own issuance response');
  });
});

describe('paged Co-Own screener window contract',()=>{
  beforeEach(()=>fetchJson.mockReset());
  it('requests one page with a window projection and validates page-complete partial metrics',async()=>{
    const asset = { ...sharedResponses.validAssetPage.items[0], id: 'market-a' };
    fetchJson.mockResolvedValue({ok:true,items:[asset],nextCursor:'100',windowMetrics:{interval:'1h',items:[{assetId:'market-a',candles:[]}]}});
    const page=await listCoOwnAssetsPage({limit:100,cursor:'0',priceInterval:'1h'});
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(fetchJson.mock.calls[0][0]).toContain('/co-own/assets?');
    expect(fetchJson.mock.calls[0][0].split('?')[1]).toBe('limit=100&cursor=0&priceInterval=1h');
    expect(page.windowMetrics?.items).toEqual([{assetId:'market-a',candles:[]}]);
    fetchJson.mockResolvedValueOnce({ok:true,items:[{...asset,id:'market-b'}],windowMetrics:{interval:'1h',items:[]}});
    await expect(listCoOwnAssetsPage({priceInterval:'1h'})).rejects.toThrow('complete asset page');
  });
});
