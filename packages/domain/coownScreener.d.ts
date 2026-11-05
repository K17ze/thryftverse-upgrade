import type {CoOwnWindowInterval,CoOwnWindowMetricsPage} from '../contracts/coownWindow';
export interface CoOwnScreenerAsset {id:string}
export interface CoOwnScreenerPage<T extends CoOwnScreenerAsset> {items:T[];nextCursor?:string|null;windowMetrics?:unknown}
export function collectCoOwnScreenerPages<T extends CoOwnScreenerAsset>(
  fetchPage:(input:{limit:number;cursor?:string;priceInterval:CoOwnWindowInterval})=>Promise<CoOwnScreenerPage<T>>,
  options:{interval:CoOwnWindowInterval;limit?:number},
):Promise<{assets:T[];windowMetrics:CoOwnWindowMetricsPage}>;
