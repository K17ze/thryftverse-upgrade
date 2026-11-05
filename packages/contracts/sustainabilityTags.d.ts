export interface SellerSustainabilityTag {id:'pre-loved'|'vintage'|'sustainable-brand'|'upcycled'|'plastic-free-packaging';label:string}
export const SELLER_SUSTAINABILITY_TAGS:readonly SellerSustainabilityTag[];
export function parseSellerSustainabilityTags(value:unknown):string[];
export function normaliseSellerSustainabilityTags(value:unknown):string[];
export function filterSellerSustainabilityTags(value:unknown):string[];
