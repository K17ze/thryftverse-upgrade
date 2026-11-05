'use strict';
const SELLER_SUSTAINABILITY_TAGS=Object.freeze([
  Object.freeze({id:'pre-loved',label:'Pre-loved'}),
  Object.freeze({id:'vintage',label:'Vintage'}),
  Object.freeze({id:'sustainable-brand',label:'Sustainable brand'}),
  Object.freeze({id:'upcycled',label:'Upcycled'}),
  Object.freeze({id:'plastic-free-packaging',label:'Plastic-free packaging'}),
]);
const allowed=new Set(SELLER_SUSTAINABILITY_TAGS.map(tag=>tag.id));
function parseSellerSustainabilityTags(value){
  if(!Array.isArray(value)||value.length>SELLER_SUSTAINABILITY_TAGS.length)throw new TypeError('Seller sustainability tags must be an array of supported tags');
  const seen=new Set();
  for(const tag of value){
    if(typeof tag!=='string'||!allowed.has(tag))throw new TypeError('Unsupported seller sustainability tag');
    if(seen.has(tag))throw new TypeError('Seller sustainability tags cannot repeat');
    seen.add(tag);
  }
  return [...value];
}
function normaliseSellerSustainabilityTags(value){
  if(!Array.isArray(value))return [];
  return parseSellerSustainabilityTags(value);
}
function filterSellerSustainabilityTags(value){
  if(!Array.isArray(value))return [];
  const seen=new Set(),result=[];
  for(const tag of value){
    if(typeof tag==='string'&&allowed.has(tag)&&!seen.has(tag)&&result.length<SELLER_SUSTAINABILITY_TAGS.length){seen.add(tag);result.push(tag);}
  }
  return result;
}
exports.SELLER_SUSTAINABILITY_TAGS=SELLER_SUSTAINABILITY_TAGS;
exports.parseSellerSustainabilityTags=parseSellerSustainabilityTags;
exports.normaliseSellerSustainabilityTags=normaliseSellerSustainabilityTags;
exports.filterSellerSustainabilityTags=filterSellerSustainabilityTags;
