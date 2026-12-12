import {beforeEach,describe,expect,it,vi} from 'vitest';
const {fetchJson}=vi.hoisted(()=>({fetchJson:vi.fn()}));
vi.mock('../lib/apiClient',()=>({fetchJson,ApiRequestError:class extends Error{constructor(message:string,public status:number,public details:unknown){super(message);}}}));
import {reorderCollectionItems} from '../services/collectionsApi';
import {createListingOnApi, patchListingOnApi} from '../services/listingsApi';
import {mapBackendListingToListing} from '../services/listingMapper';
import {applyListingTemplate,createListingTemplate,listListingTemplates} from '../services/listingTemplatesApi';
import {createTransfer,cancelTransfer} from '../services/transfersApi';
import { cancelCoOwnOrder } from '../services/marketApi';
const template={id:'t',name:'Vintage',fields:{brand:'Brand',tags:['vintage']},useCount:0,lastUsedAt:null,createdAt:'2026-10-30',updatedAt:'2026-10-30'};
const transfer={id:'x',userId:'u',walletId:'w',fxQuoteId:null,beneficiaryId:'b',sourceCurrency:'GBP',sourceAmountMinor:'9007199254740993',targetCurrency:'GBP',targetAmountMinor:'9007199254740993',state:'PROCESSING',rail:null,railRef:null,uetr:null,failureCode:null,failureMessage:null,idempotencyKey:'immutable',txId:null,fundedAt:null,completedAt:null,createdAt:'2026-10-30T00:00:00.000Z',updatedAt:'2026-10-30T00:00:00.000Z'};
beforeEach(()=>fetchJson.mockReset());
describe('native feature parity services',()=>{
  it('writes the full stored collection order then reads authoritative membership',async()=>{
    fetchJson.mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({ok:true,collection:{id:'c',itemIds:['b','a']}});
    expect((await reorderCollectionItems('c',['b','a'])).itemIds).toEqual(['b','a']);
    expect(fetchJson.mock.calls[0][0]).toBe('/collections/c/items/reorder');
    expect(JSON.parse(fetchJson.mock.calls[0][1].body)).toEqual({orderedListingIds:['b','a']});
    expect(fetchJson.mock.calls[1][0]).toBe('/collections/c');
  });
  it('validates template response and never submits item media/title',async()=>{
    fetchJson.mockResolvedValueOnce({ok:true,template});
    await createListingTemplate('Vintage',{brand:'Brand',tags:['vintage']});
    expect(JSON.parse(fetchJson.mock.calls[0][1].body).fields).toEqual({brand:'Brand',tags:['vintage']});
    await expect(createListingTemplate('Bad',{title:'Private item'} as never)).rejects.toThrow('Unsupported template field');
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });
  it('rejects a successful transport carrying an invalid template contract',async()=>{
    fetchJson.mockResolvedValueOnce({ok:true,templates:[{...template,fields:{photos:['private']}}]});
    await expect(listListingTemplates()).rejects.toThrow('Unsupported template field');
  });
  it('applies a persisted sustainability template field set without item identity or media',async()=>{
    const applied={...template,fields:{sustainabilityTags:['vintage','upcycled']}};
    fetchJson.mockResolvedValueOnce({ok:true,template:applied});
    const result=await applyListingTemplate('t');
    expect(fetchJson.mock.calls[0][0]).toBe('/listing-templates/t/apply');
    expect(result.fields.sustainabilityTags).toEqual(['vintage','upcycled']);
    expect(result.fields).not.toHaveProperty('title');
    expect(result.fields).not.toHaveProperty('photos');
  });
  it('preserves exact transfer minor-unit strings and caller replay key without automatic retries',async()=>{
    fetchJson.mockResolvedValueOnce({ok:true,replayed:true,transfer});
    await createTransfer({beneficiaryId:'b',sourceCurrency:'GBP',sourceAmountMinor:'9007199254740993',idempotencyKey:'immutable'});
    expect(JSON.parse(fetchJson.mock.calls[0][1].body)).toEqual({beneficiaryId:'b',sourceCurrency:'GBP',sourceAmountMinor:'9007199254740993',idempotencyKey:'immutable'});
    expect(fetchJson.mock.calls[0][2]).toEqual({maxRetries:0});
  });
  it('retains recovery when a successful transport returns a malformed transfer receipt',async()=>{
    fetchJson.mockResolvedValueOnce({ok:true,replayed:true,transfer:{id:'x'}});
    await expect(createTransfer({beneficiaryId:'b',sourceCurrency:'GBP',sourceAmountMinor:'10',idempotencyKey:'immutable'})).rejects.toThrow('Invalid transfer response');
  });
  it('does not report a domain-failed cancellation as success',async()=>{
    fetchJson.mockResolvedValueOnce({ok:false,error:'Not cancellable'});
    await expect(cancelTransfer('x')).rejects.toThrow();
  });
  it('requires an exact Co-Own cancel receipt and excludes the native offline write queue', async () => {
    const order = { id: 41, status: 'cancelled', filledUnits: 2, remainingUnits: 0 };
    fetchJson
      .mockResolvedValueOnce({ ok: true, order: { ...order, id: 42 } })
      .mockResolvedValueOnce({ ok: true, order });
    await expect(cancelCoOwnOrder('asset-1', 41, 'owner-1')).rejects.toMatchObject({
      details: { code: 'WRITE_RESULT_UNKNOWN' },
    });
    await expect(cancelCoOwnOrder('asset-1', 41, 'owner-1')).resolves.toEqual({ ok: true, order });
    expect(fetchJson.mock.calls[1]).toEqual([
      '/co-own/assets/asset-1/orders/41/cancel',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 'owner-1' }) },
      { immediateWrite: true },
    ]);
  });
  it('publishes and patches seller-declared tags as separate validated listing fields',async()=>{
    fetchJson.mockResolvedValueOnce({ok:true,listingId:'listing'}).mockResolvedValueOnce({ok:true,listingId:'listing'});
    const tags=['vintage','upcycled'];
    await createListingOnApi({id:'listing',sellerId:'seller',title:'Coat',description:'A great coat',priceGbp:25,category:'Clothing',condition:'Good',sustainabilityTags:tags});
    await patchListingOnApi('listing',{sustainabilityTags:tags});
    expect(JSON.parse(fetchJson.mock.calls[0][1].body)).toMatchObject({id:'listing',sustainabilityTags:tags});
    expect(JSON.parse(fetchJson.mock.calls[1][1].body)).toEqual({sustainabilityTags:tags});
    await expect(createListingOnApi({id:'bad',sellerId:'seller',title:'Coat',description:'A great coat',priceGbp:25,category:'Clothing',condition:'Good',sustainabilityTags:['verified-carbon-neutral']} as never)).rejects.toThrow('Unsupported seller sustainability tag');
  });
  it('reads seller-declared tags into the canonical listing independently of verified grade',()=>{
    const listing=mapBackendListingToListing({id:'l',sellerId:'s',title:'Coat',description:'A coat',priceGbp:25,condition:'Good',category:'Clothing',createdAt:'2026-10-30T00:00:00Z',sustainabilityGrade:'B',sustainabilityTags:['vintage','untrusted-value']});
    expect(listing?.sustainabilityGrade).toBe('B');
    expect(listing?.sustainabilityTags).toEqual(['vintage']);
  });
});
