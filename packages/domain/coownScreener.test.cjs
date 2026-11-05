'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {collectCoOwnScreenerPages}=require('./coownScreener.js');

function candle(start,end){return [
  {timestamp:'2026-10-29T10:00:00.000Z',openGbpMinor:start,highGbpMinor:Math.max(start,end),lowGbpMinor:Math.min(start,end),closeGbpMinor:start,volumeUnits:1,tradeCount:1},
  {timestamp:'2026-10-29T11:00:00.000Z',openGbpMinor:end,highGbpMinor:Math.max(start,end),lowGbpMinor:Math.min(start,end),closeGbpMinor:end,volumeUnits:1,tradeCount:1},
];}

test('paged screener loads every page, keeps explicit partial marks, and preserves cross-page rankings',async()=>{
  const assets=Array.from({length:205},(_,i)=>({id:`asset-${i}`,volume:205-i}));
  const calls=[];
  const fetchPage=async({limit,cursor,priceInterval})=>{
    calls.push({limit,cursor,priceInterval});
    const offset=cursor?Number(cursor):0;
    const items=assets.slice(offset,offset+limit);
    const metricRows=items.map(({id})=>({assetId:id,candles:id==='asset-4'?candle(10_000,12_000):id==='asset-203'?candle(10_000,9_000):[]}));
    return {items,nextCursor:offset+limit<assets.length?String(offset+limit):null,windowMetrics:{interval:priceInterval,items:metricRows}};
  };
  const result=await collectCoOwnScreenerPages(fetchPage,{interval:'1h',limit:100});
  assert.equal(calls.length,3,'three page calls replace 205 single-asset calls');
  assert.deepEqual(calls.map((call)=>call.cursor),[undefined,'100','200']);
  assert.equal(result.assets.length,205);
  assert.equal(result.windowMetrics.items.length,205);
  assert.equal(result.windowMetrics.items.filter((row)=>row.candles.length===0).length,203);
  const move=(row)=>row.candles.length>=2?(row.candles.at(-1).closeGbpMinor/row.candles[0].openGbpMinor-1)*100:null;
  const ranked=result.windowMetrics.items.map((row)=>({assetId:row.assetId,move:move(row)})).filter((row)=>row.move!==null).sort((a,b)=>b.move-a.move);
  assert.deepEqual(ranked.map((row)=>row.assetId),['asset-4','asset-203']);
  assert.ok(Math.abs(ranked[0].move-20)<1e-10);
  assert.ok(Math.abs(ranked[1].move+10)<1e-10);
});

test('rejects incomplete metrics and cursor cycles instead of publishing partial rankings',async()=>{
  await assert.rejects(()=>collectCoOwnScreenerPages(async()=>({items:[{id:'asset'}],nextCursor:null,windowMetrics:{interval:'1h',items:[]}}),{interval:'1h'}),/complete asset page/);
  let page=0;
  await assert.rejects(()=>collectCoOwnScreenerPages(async({priceInterval})=>{
    page++;return {items:[{id:`asset-${page}`}],nextCursor:'same',windowMetrics:{interval:priceInterval,items:[{assetId:`asset-${page}`,candles:[]}]}};
  },{interval:'1h'}),/cursor did not advance/);
});
