'use strict';
const {assertCoOwnWindowCoverage}=require('../contracts/coownWindow.js');

/** Fetch every page before exposing screener rows; a partial catalogue must
 * never be presented as a complete ranking. The caller supplies a one-page
 * transport, so HTTP cost is exactly O(pages), independent of asset count. */
async function collectCoOwnScreenerPages(fetchPage,{interval,limit=200}){
  if(typeof fetchPage!=='function'||!Number.isInteger(limit)||limit<1||limit>200)throw new TypeError('Invalid Co-Own screener pagination options');
  const assets=[],metrics=[],seenCursors=new Set(),seenAssets=new Set();
  let cursor;
  do{
    const page=await fetchPage({limit,cursor,priceInterval:interval});
    if(!page||!Array.isArray(page.items))throw new TypeError('Invalid Co-Own screener asset page');
    const parsed=assertCoOwnWindowCoverage(page.windowMetrics,page.items.map((asset)=>asset?.id),interval);
    for(const asset of page.items){
      if(!asset||typeof asset.id!=='string'||!asset.id||seenAssets.has(asset.id))throw new TypeError('Co-Own screener pagination repeated an asset');
      seenAssets.add(asset.id);assets.push(asset);
    }
    metrics.push(...parsed.items);
    const next=page.nextCursor??null;
    if(next!==null&&(typeof next!=='string'||!next||seenCursors.has(next)))throw new TypeError('Co-Own screener pagination cursor did not advance');
    if(next!==null)seenCursors.add(next);
    cursor=next??undefined;
  }while(cursor);
  return {assets,windowMetrics:{interval,items:metrics}};
}

exports.collectCoOwnScreenerPages=collectCoOwnScreenerPages;
