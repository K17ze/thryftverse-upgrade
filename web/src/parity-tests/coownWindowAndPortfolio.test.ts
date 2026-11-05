import {describe,expect,it,vi} from 'vitest';
import sharedResponses from '../../../packages/contracts/coown.responses.json';
import {mapCoOwnPortfolioHolding} from '@/lib/api/mappers';
import {portfolioRows,portfolioTotals} from '@/components/coown/portfolio/portfolioViewModel';
const {fetchJson}=vi.hoisted(()=>({fetchJson:vi.fn()}));
vi.mock('@/lib/api/http',()=>({fetchJson,ApiRequestError:class extends Error{}}));
import {fetchCoOwnAssets} from '@/lib/api/services/coown';

describe('Co-Own realized P&L projection parity',()=>{
  it('uses reported settled holding-ledger realized P&L and preserves unknown as unknown',()=>{
    const reported=mapCoOwnPortfolioHolding({assetId:'asset-a',title:'Market A',totalUnits:2,costBasisGbp:20,unitPriceGbp:15,realizedPnlGbp:3.5,unrealisedPnlGbp:10});
    const unknown=mapCoOwnPortfolioHolding({assetId:'asset-b',title:'Market B',totalUnits:1,costBasisGbp:10,unitPriceGbp:null,realizedPnlGbp:null});
    expect(reported.realizedProfitGbp).toBe(3.5);
    expect(unknown.realizedProfitGbp).toBeNull();
    expect(portfolioTotals(portfolioRows([reported],[],true),[reported],true).realized).toBe(3.5);
    expect(portfolioTotals(portfolioRows([unknown],[],true),[unknown],true).realized).toBeNull();
  });
});

describe('paged Co-Own window service',()=>{
  it('requests the selected interval with the asset page and validates complete partial metrics',async()=>{
    const asset = { ...sharedResponses.validAssetPage.items[0], id: 'a' };
    fetchJson.mockReset().mockResolvedValueOnce({ok:true,items:[asset],nextCursor:'next',windowMetrics:{interval:'4h',items:[{assetId:'a',candles:[]}]}});
    const page=await fetchCoOwnAssets({limit:100,priceInterval:'4h'});
    expect(fetchJson.mock.calls[0][0]).toBe('/co-own/assets?limit=100&priceInterval=4h');
    expect(page.windowMetrics?.items).toEqual([{assetId:'a',candles:[]}]);
    fetchJson.mockResolvedValueOnce({ok:true,items:[{...asset,id:'b'}],windowMetrics:{interval:'4h',items:[]}});
    await expect(fetchCoOwnAssets({priceInterval:'4h'})).rejects.toThrow('complete asset page');
  });
});
