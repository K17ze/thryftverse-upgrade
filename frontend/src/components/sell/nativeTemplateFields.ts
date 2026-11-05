import type {TemplateFields} from '../../services/listingTemplatesApi';
import type {TaxonomyNode} from '../../contracts/taxonomy';
import {normaliseSellerSustainabilityTags} from '../../../../packages/contracts/sustainabilityTags';

/** Project a stored reusable template through the same taxonomy and choice
 * values that the native editor can actually submit. Unsupported stale
 * values are omitted instead of being written into the listing draft. */
export function normaliseNativeTemplateFields(fields:TemplateFields,nodes:readonly TaxonomyNode[]):TemplateFields {
  const result:TemplateFields={...fields};
  try { result.sustainabilityTags=normaliseSellerSustainabilityTags(fields.sustainabilityTags??[]); }
  catch { result.sustainabilityTags=[]; }
  const categories=nodes.filter(node=>node.type==='category');
  if(fields.category!==undefined){
    const root=categories.find(node=>node.parentId===null&&node.name===fields.category);
    if(root){result.category=root.name;
      if(fields.subcategory!==undefined){
        const child=categories.find(node=>node.parentId===root.id&&node.name===fields.subcategory);
        if(child)result.subcategory=child.name;else delete result.subcategory;
      }
    }else {delete result.category;delete result.subcategory;}
  }
  if(fields.condition!==undefined&&!nodes.some(node=>node.type==='condition'&&node.name===fields.condition))delete result.condition;
  if(fields.brand!==undefined&&!nodes.some(node=>node.type==='brand'&&node.name===fields.brand))delete result.brand;
  if(fields.size!==undefined&&!nodes.some(node=>node.type==='size'&&node.name===fields.size))delete result.size;
  if(fields.category===undefined)delete result.subcategory;
  if(fields.shippingMethod!==undefined&&fields.shippingMethod!=='standard'&&fields.shippingMethod!=='express')delete result.shippingMethod;
  if(fields.shippingPayer!==undefined&&fields.shippingPayer!=='buyer'&&fields.shippingPayer!=='seller')delete result.shippingPayer;
  return result;
}
