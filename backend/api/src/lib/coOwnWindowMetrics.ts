import type {Pool, PoolClient} from 'pg';
import type {CoOwnWindowInterval,CoOwnWindowMetricsPage,CoOwnWindowMetricsRow} from '../../../../packages/contracts/coownWindow.js';

type Queryable=Pick<Pool|PoolClient,'query'>;

const BUCKET_SIZE: Record<CoOwnWindowInterval, { sql: string; hours: number }> = {
  '1h': { sql: '1 hour', hours: 1 },
  '4h': { sql: '4 hours', hours: 4 },
  '1d': { sql: '1 day', hours: 24 },
  '1w': { sql: '7 days', hours: 168 },
};
const DEFAULT_LIMIT:Record<CoOwnWindowInterval,number>={'1h':24,'4h':42,'1d':30,'1w':52};

// A Monday at midnight UTC anchors every interval regardless of session timezone.
function bucketExpression(interval: CoOwnWindowInterval) {
  return `date_bin(INTERVAL '${BUCKET_SIZE[interval].sql}', t.created_at, TIMESTAMPTZ '1970-01-05 00:00:00+00')`;
}

const SETTLED_CANDLE_AGGREGATES = `
  (array_agg(ROUND(t.unit_price_gbp * 100) ORDER BY t.created_at ASC, t.id ASC))[1] AS open_gbp_minor,
  MAX(ROUND(t.unit_price_gbp * 100)) AS high_gbp_minor,
  MIN(ROUND(t.unit_price_gbp * 100)) AS low_gbp_minor,
  (array_agg(ROUND(t.unit_price_gbp * 100) ORDER BY t.created_at DESC, t.id DESC))[1] AS close_gbp_minor,
  SUM(t.units)::bigint AS volume_units,
  COUNT(*)::bigint AS trade_count
`;

interface CandleRow {
  bucket_start: Date | string;
  open_gbp_minor: string | number;
  high_gbp_minor: string | number;
  low_gbp_minor: string | number;
  close_gbp_minor: string | number;
  volume_units: string | number;
  trade_count: string | number;
}

function toPriceCandle(row: CandleRow) {
  const candle = {
    timestamp: new Date(row.bucket_start).toISOString(),
    openGbpMinor: Number(row.open_gbp_minor),
    highGbpMinor: Number(row.high_gbp_minor),
    lowGbpMinor: Number(row.low_gbp_minor),
    closeGbpMinor: Number(row.close_gbp_minor),
    volumeUnits: Number(row.volume_units),
    tradeCount: Number(row.trade_count),
  };
  const { timestamp: _timestamp, ...amounts } = candle;
  if (!Object.values(amounts).every(Number.isSafeInteger)) {
    throw new Error('Co-Own candle exceeds safe integer precision');
  }
  return candle;
}

/** Return settled bars for the exact half-open window. Pending and reversed trades never enter the plot. */
export async function loadCoOwnPriceHistory(
  db: Queryable,
  assetId: string,
  interval: CoOwnWindowInterval,
  limit: number,
  from: Date | null,
  to: Date | null,
) {
  const result = await db.query<CandleRow>(`
    SELECT ${bucketExpression(interval)} AS bucket_start, ${SETTLED_CANDLE_AGGREGATES}
      FROM coOwn_trades t
     WHERE t.asset_id = $1 AND t.settlement_status = 'settled'
       AND t.created_at >= COALESCE($2::timestamptz, '-infinity'::timestamptz)
       AND t.created_at < COALESCE($3::timestamptz, 'infinity'::timestamptz)
     GROUP BY 1
     ORDER BY bucket_start DESC
     LIMIT $4
  `, [assetId, from, to, limit]);

  return result.rows.reverse().map((row) => {
    const candle = toPriceCandle(row);
    const start = Date.parse(candle.timestamp);
    const end = start + BUCKET_SIZE[interval].hours * 3_600_000;
    return {
      ...candle,
      periodStart: new Date(Math.max(start, from?.getTime() ?? start)).toISOString(),
      periodEnd: new Date(Math.min(end, to?.getTime() ?? end)).toISOString(),
    };
  });
}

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
  const bucket=bucketExpression(interval);
  const result=await db.query<CandleRow & { asset_id: string }>(`
    WITH buckets AS (
      SELECT t.asset_id, ${bucket} AS bucket_start, ${SETTLED_CANDLE_AGGREGATES}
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
    item.candles.push(toPriceCandle(row));
  }
  return {interval,items:assetIds.map((id)=>rowsById.get(id)!).filter(Boolean)};
}
