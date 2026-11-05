import assert from 'node:assert/strict';
import {after,before,describe,it} from 'node:test';
import type {FastifyInstance} from 'fastify';
import {Pool} from 'pg';
import {assertCoOwnWindowCoverage} from '../../../../packages/contracts/coownWindow.js';
import {registerCoOwnRoutes} from '../routes/coOwn.js';
import {closeBackgroundQueues} from '../lib/queues.js';
import {closeRedis} from '../lib/redis.js';
import {closeRedisClient} from '../lib/redisClient.js';

const pool=new Pool({connectionString:process.env.DATABASE_URL??'postgresql://thryftverse:thryftverse@localhost:5432/thryftverse',max:2});
const suffix=`${Date.now()}_${Math.floor(Math.random()*1_000_000)}`;
const ownerId=`screener_owner_${suffix}`;
const assetIds=Array.from({length:201},(_,i)=>`screener_asset_${suffix}_${String(i).padStart(3,'0')}`);
const listingIds=Array.from({length:201},(_,i)=>`screener_listing_${suffix}_${String(i).padStart(3,'0')}`);

function assetListRoute(){
  const routes=new Map<string,(request:any,reply:any)=>Promise<any>>();
  const app={
    get(path:string,handler:(request:any,reply:any)=>Promise<any>){routes.set(`GET ${path}`,handler);},
    post(){},patch(){},put(){},delete(){},log:{error(){},warn(){}},
  } as unknown as FastifyInstance;
  registerCoOwnRoutes({
    app,db:pool,
    resolveAuthenticatedUserId:(request:any)=>request.authUser?.userId,
    ensureUserExists:async()=>{},
    createApiError:(code:string,message:string)=>Object.assign(new Error(message),{code}),
    getApiError:()=>null,
    createRuntimeId:(prefix:string)=>`${prefix}_${suffix}`,
    toJsonString:(value:unknown)=>JSON.stringify(value),
    roundTo:(value:number,decimals:number)=>Math.round(value*10**decimals)/10**decimals,
    parseQueryBoolean:()=>false,
    appendComplianceAuditSafe:async()=>{},
    queueUserNotification:async()=>null,
    getOnezeMintBurnHaltState:async()=>({halted:false}),
    ledgerTablesAvailable:async()=>false,
    ensureLedgerAccount:async()=>1,
    appendLedgerEntry:async()=>{},
  });
  const route=routes.get('GET /co-own/assets');
  assert.ok(route);
  return route;
}

describe('paged Co-Own screener window projection',()=>{
  before(async()=>{
    await pool.query('INSERT INTO users(id,username) VALUES($1,$2)',[ownerId,`screener_${suffix}`]);
    await pool.query(`INSERT INTO listings(id,seller_id,title,description,price_gbp,status)
      SELECT listing_id,$1,'Screener market '||ordinal,'Screener window regression',25,'active'
      FROM unnest($2::text[]) WITH ORDINALITY AS source(listing_id,ordinal)`,[ownerId,listingIds]);
    await pool.query(`INSERT INTO coOwn_assets(id,listing_id,issuer_id,title,total_units,available_units,unit_price_gbp,unit_price_stable,settlement_mode,volume_24h_gbp,is_open)
      SELECT asset_id,listing_id,$1,'Screener market '||ordinal,20,20,10,10,'ONEZE',202-ordinal,TRUE
      FROM unnest($2::text[],$3::text[]) WITH ORDINALITY AS source(asset_id,listing_id,ordinal)`,[ownerId,assetIds,listingIds]);
    const timestamps=[new Date(Date.now()-4*60*60_000),new Date(Date.now()-3*60*60_000)];
    await pool.query(`INSERT INTO coOwn_trades(asset_id,buyer_id,seller_id,units,unit_price_gbp,notional_gbp,settlement_status,created_at)
      VALUES($1,$2,$2,1,100,100,'settled',$3),($1,$2,$2,1,120,120,'settled',$4),
            ($5,$2,$2,1,100,100,'settled',$3),($5,$2,$2,1,90,90,'settled',$4)`,
    [assetIds[0],ownerId,timestamps[0],timestamps[1],assetIds[200]]);
  });
  after(async()=>{
    await pool.query('DELETE FROM coOwn_trades WHERE asset_id=ANY($1::text[])',[assetIds]);
    await pool.query('DELETE FROM users WHERE id=$1',[ownerId]);
    await pool.end();
    await closeBackgroundQueues();await closeRedis();await closeRedisClient();
  });

  it('serves complete, partial-mark metrics in one request per catalogue page and ranks after gathering all pages',async()=>{
    const route=assetListRoute();
    const assets:any[]=[];
    const metricRows:any[]=[];
    const seen=new Set<string>();
    let cursor:string|undefined;
    let calls=0;
    do{
      calls++;
      const response=await route({query:{issuerId:ownerId,limit:100,cursor,priceInterval:'1h'},params:{}},{code(){return this;}});
      assert.equal(response.ok,true);
      assets.push(...response.items);
      const metrics=assertCoOwnWindowCoverage(response.windowMetrics,response.items.map((item:any)=>item.id),'1h');
      metricRows.push(...metrics.items);
      cursor=response.nextCursor??undefined;
      if(cursor&&seen.has(cursor))assert.fail('page cursor repeated');
      if(cursor)seen.add(cursor);
    }while(cursor);

    assert.equal(calls,3,'201 markets use three 100-row paged requests, not one request per market');
    assert.equal(assets.length,201);
    assert.deepEqual(assets.map((asset)=>asset.id),assetIds,'server ordering is applied before page slicing');
    assert.equal(metricRows.length,201);
    assert.equal(metricRows.filter((row)=>row.candles.length===0).length,199,'empty histories remain explicit partial marks');
    assert.throws(()=>assertCoOwnWindowCoverage({interval:'1h',items:metricRows.slice(1)},assetIds,'1h'),/complete asset page/);

    const moves=metricRows.flatMap((row)=>row.candles.length>=2&&row.candles[0]!.openGbpMinor>0
      ?[{assetId:row.assetId,move:(row.candles.at(-1)!.closeGbpMinor/row.candles[0]!.openGbpMinor-1)*100}]:[]);
    moves.sort((a,b)=>b.move-a.move);
    assert.equal(moves[0]?.assetId,assetIds[0],'the highest positive window return ranks first across page boundaries');
    assert.ok(Math.abs((moves[0]?.move??0)-20)<1e-10);
    assert.equal(moves[1]?.assetId,assetIds[200]);
    assert.ok(Math.abs((moves[1]?.move??0)+10)<1e-10);
  });
});
