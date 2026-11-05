export type CoOwnWindowInterval='1h'|'4h'|'1d'|'1w';
export interface CoOwnWindowCandle {
  timestamp:string;
  openGbpMinor:number;
  highGbpMinor:number;
  lowGbpMinor:number;
  closeGbpMinor:number;
  volumeUnits:number;
  tradeCount:number;
}
export interface CoOwnWindowMetricsRow {assetId:string;candles:CoOwnWindowCandle[]}
export interface CoOwnWindowMetricsPage {interval:CoOwnWindowInterval;items:CoOwnWindowMetricsRow[]}
export const COOWN_WINDOW_INTERVALS:readonly CoOwnWindowInterval[];
export function parseCoOwnWindowMetricsPage(value:unknown):CoOwnWindowMetricsPage;
export function assertCoOwnWindowCoverage(value:unknown,assetIds:readonly string[],expectedInterval:CoOwnWindowInterval):CoOwnWindowMetricsPage;
