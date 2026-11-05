'use strict';

const COOWN_WINDOW_INTERVALS=Object.freeze(['1h','4h','1d','1w']);

function parseCoOwnWindowMetricsPage(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||!COOWN_WINDOW_INTERVALS.includes(value.interval)||!Array.isArray(value.items)){
    throw new TypeError('Invalid Co-Own window metrics page');
  }
  const seen=new Set();
  const items=value.items.map((row)=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.assetId!=='string'||!row.assetId.trim()||!Array.isArray(row.candles)||seen.has(row.assetId)){
      throw new TypeError('Invalid Co-Own window metrics row');
    }
    seen.add(row.assetId);
    const candles=row.candles.map((candle)=>{
      if(!candle||typeof candle!=='object'||Array.isArray(candle)||typeof candle.timestamp!=='string'||!Number.isFinite(Date.parse(candle.timestamp))){
        throw new TypeError('Invalid Co-Own window candle timestamp');
      }
      for(const key of ['openGbpMinor','highGbpMinor','lowGbpMinor','closeGbpMinor','volumeUnits','tradeCount']){
        if(!Number.isSafeInteger(candle[key])||candle[key]<0)throw new TypeError(`Invalid Co-Own window candle ${key}`);
      }
      if(candle.lowGbpMinor>candle.highGbpMinor||candle.openGbpMinor>candle.highGbpMinor||candle.openGbpMinor<candle.lowGbpMinor||candle.closeGbpMinor>candle.highGbpMinor||candle.closeGbpMinor<candle.lowGbpMinor){
        throw new TypeError('Inconsistent Co-Own window candle range');
      }
      return {...candle};
    });
    for(let i=1;i<candles.length;i++)if(Date.parse(candles[i-1].timestamp)>=Date.parse(candles[i].timestamp))throw new TypeError('Co-Own window candles must be strictly chronological');
    return {assetId:row.assetId,candles};
  });
  return {interval:value.interval,items};
}

function assertCoOwnWindowCoverage(value,assetIds,expectedInterval){
  const page=parseCoOwnWindowMetricsPage(value);
  if(!Array.isArray(assetIds)||page.interval!==expectedInterval||page.items.length!==assetIds.length){
    throw new TypeError('Co-Own window metrics do not cover the complete asset page');
  }
  const expected=new Set(assetIds);
  if(expected.size!==assetIds.length||page.items.some((row)=>!expected.delete(row.assetId))||expected.size!==0){
    throw new TypeError('Co-Own window metrics do not cover the complete asset page');
  }
  return page;
}

exports.COOWN_WINDOW_INTERVALS=COOWN_WINDOW_INTERVALS;
exports.parseCoOwnWindowMetricsPage=parseCoOwnWindowMetricsPage;
exports.assertCoOwnWindowCoverage=assertCoOwnWindowCoverage;
