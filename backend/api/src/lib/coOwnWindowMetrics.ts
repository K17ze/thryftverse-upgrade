import type {Pool, PoolClient} from 'pg';
import type {CoOwnWindowInterval,CoOwnWindowMetricsPage,CoOwnWindowMetricsRow} from '../../../../packages/contracts/coownWindow.js';

type Queryable=Pick<Pool|PoolClient,'query'>;

const BUCKET_EXPRESSION:Record<CoOwnWindowInterval,string>={
  '1h':"date_trunc('hour', created_at)",
  '4h':"date_trunc('hour', created_at) - (EXTRACT(HOUR FROM created_at)::int % 4) * INTERVAL '1 hour'",
  '1d':"date_trunc('day', created_at)",
  '1w':"date_trunc('week', created_at)",
};
const DEFAULT_LIMIT:Record<CoOwnWindowInterval,number>={'1h':24,'4h':42,'1d':30,'1w':52};

/** One bounded DB read for all instruments in an asset page. The leaderboard
 * still requests every asset page and ranks the complete universe client-side;
 * this replaces one HTTP call per asset with one history batch per page. */
export async function loadCoOwnWindowMetricsPage(
  db:Queryable,
  assetIds:readonly string[],
  interval:CoOwnWindowInterval,
):Promise<CoOwnWindowMetricsPage>{
  if(!assetIds.length)return {interval,items:[]};
  const limit=DEFAULT_LIMIT[interval];
  const bucket=BUCKET_EXPRESSION[interval];
  const result=await db.query<{
    asset_id:string;bucket_start:Date|string;open_gbp_minor:string|number;high_gbp_minor:string|number;
    low_gbp_minor:string|number;close_gbp_minor:string|number;volume_units:string|number;trade_count:string|number;
  }>(`
    WITH buckets AS (
      SELECT t.asset_id, ${bucket} AS bucket_start,
        (array_agg(ROUND(t.unit_price_gbp * 100) ORDER BY t.created_at ASC,t.id ASC))[1] AS open_gbp_minor,
        MAX(ROUND(t.unit_price_gbp * 100)) AS high_gbp_minor,
        MIN(ROUND(t.unit_price_gbp * 100)) AS low_gbp_minor,
        (array_agg(ROUND(t.unit_price_gbp * 100) ORDER BY t.created_at DESC,t.id DESC))[1] AS close_gbp_minor,
        SUM(t.units)::bigint AS volume_units,
        COUNT(*)::bigint AS trade_count
      FROM coOwn_trades t
      WHERE t.asset_id=ANY($1::text[]) AND t.settlement_status='settled'
      GROUP BY t.asset_id,${bucket}
    ), ranked AS (
      SELECT buckets.*,row_number() OVER(PARTITION BY asset_id ORDER BY bucket_start DESC) AS rank
      FROM buckets
    )
    SELECT asset_id,bucket_start,open_gbp_minor,high_gbp_minor,low_gbp_minor,
      close_gbp_minor,volume_units,trade_count
    FROM ranked WHERE rank <= $2 ORDER BY asset_id,bucket_start ASC
  `,[assetIds,limit]);

  const rowsById=new Map<string,CoOwnWindowMetricsRow>(assetIds.map((assetId)=>[assetId,{assetId,candles:[]}]));
  for(const row of result.rows){
    const item=rowsById.get(row.asset_id);
    if(!item)continue;
    const candle={
      timestamp:row.bucket_start instanceof Date?row.bucket_start.toISOString():new Date(row.bucket_start).toISOString(),
      openGbpMinor:Number(row.open_gbp_minor),highGbpMinor:Number(row.high_gbp_minor),
      lowGbpMinor:Number(row.low_gbp_minor),closeGbpMinor:Number(row.close_gbp_minor),
      volumeUnits:Number(row.volume_units),tradeCount:Number(row.trade_count),
    };
    if(Object.values(candle).some((value)=>typeof value==='number'&&!Number.isSafeInteger(value))){
      throw new Error(`Co-Own window metric for ${row.asset_id} exceeds safe integer precision`);
    }
    item.candles.push(candle);
  }
  return {interval,items:assetIds.map((id)=>rowsById.get(id)!).filter(Boolean)};
}
