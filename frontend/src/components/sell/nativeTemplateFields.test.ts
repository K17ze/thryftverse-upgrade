import {describe,expect,it} from 'vitest';
import {normaliseNativeTemplateFields} from './nativeTemplateFields';
import type {TaxonomyNode} from '../../contracts/taxonomy';
const nodes=[
  {id:'women',name:'Women',type:'category',parentId:null} as TaxonomyNode,
  {id:'women-clothing',name:'Clothing',type:'category',parentId:'women'} as TaxonomyNode,
  {id:'condition-new',name:'New with tags',type:'condition',parentId:null} as TaxonomyNode,
];
describe('native listing template projection',()=>{
  it('keeps valid taxonomy, shipping and sustainability fields when applying a reusable draft',()=>{
    expect(normaliseNativeTemplateFields({category:'Women',subcategory:'Clothing',condition:'New with tags',shippingMethod:'express',shippingPayer:'seller',sustainabilityTags:['vintage'],tags:['vintage']},nodes)).toEqual({category:'Women',subcategory:'Clothing',condition:'New with tags',shippingMethod:'express',shippingPayer:'seller',sustainabilityTags:['vintage'],tags:['vintage']});
    expect(normaliseNativeTemplateFields({sustainabilityTags:['recycled']},nodes).sustainabilityTags).toEqual([]);
  });
  it('drops unsupported taxonomy and shipping values rather than injecting them into listing drafts',()=>{
    expect(normaliseNativeTemplateFields({category:'Bogus',subcategory:'Ghost',condition:'Unknown',shippingMethod:'bike',shippingPayer:'nobody'},nodes)).toEqual({sustainabilityTags:[]});
  });
});
