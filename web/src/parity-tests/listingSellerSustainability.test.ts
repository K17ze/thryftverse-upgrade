import {describe,expect,it,vi} from 'vitest';
const {fetchJson}=vi.hoisted(()=>({fetchJson:vi.fn()}));
vi.mock('../lib/api/http',()=>({fetchJson,getAuthSession:vi.fn()}));
import {createListing,patchListing} from '@/lib/api/services/listings';
import {mapBackendListingToListing} from '@/lib/api/mappers';
import {draftPatchFromTemplate,normaliseTemplateFields} from '@/components/sell/model/listingTemplate';

describe('seller-declared sustainability tags',()=>{
  it('writes validated tags through publish and edit and preserves them on client readback',async()=>{
    fetchJson.mockResolvedValueOnce({ok:true,listingId:'l'}).mockResolvedValueOnce({ok:true,listingId:'l'});
    const tags=['pre-loved','plastic-free-packaging'];
    await createListing({id:'l',sellerId:'s',title:'Coat',description:'Warm coat',priceGbp:20,category:'Clothing',condition:'Good',sustainabilityTags:tags});
    await patchListing('l',{sustainabilityTags:tags});
    expect(JSON.parse(fetchJson.mock.calls[0][1].body).sustainabilityTags).toEqual(tags);
    expect(JSON.parse(fetchJson.mock.calls[1][1].body)).toEqual({sustainabilityTags:tags});
    await expect(createListing({id:'bad',sellerId:'s',title:'Coat',description:'Warm coat',priceGbp:20,category:'Clothing',condition:'Good',sustainabilityTags:['platform-verified']})).rejects.toThrow('Unsupported seller sustainability tag');
    const row={id:'l',sellerId:'s',title:'Coat',description:'Warm coat',priceGbp:20,category:'Clothing',condition:'Good',images:[],sustainabilityGrade:'B' as const,sustainabilityTags:tags};
    const mapped=mapBackendListingToListing(row);
    expect(mapped?.sustainabilityTags).toEqual(tags);
    expect(mapped?.sustainabilityGrade).toBe('B');
  });
  it('carries the same allowlisted value through stored-template normalization and draft application',()=>{
    const fields=normaliseTemplateFields({sustainabilityTags:['vintage','upcycled'],title:'item-only'});
    const patch=draftPatchFromTemplate(fields);
    expect(fields.sustainabilityTags).toEqual(['vintage','upcycled']);
    expect(patch.sustainabilityTags).toEqual(['vintage','upcycled']);
    expect(patch).not.toHaveProperty('title');
    expect(patch).not.toHaveProperty('photos');
  });
});
