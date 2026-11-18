export function nextCandleInspectionIndex(
  currentIndex: number | null,
  candleCount: number,
  actionName: string,
): number | null {
  if (candleCount <= 0 || (actionName !== 'increment' && actionName !== 'decrement')) return currentIndex;
  if (currentIndex == null) return 0;
  return actionName === 'increment'
    ? Math.min(candleCount - 1, currentIndex + 1)
    : Math.max(0, currentIndex - 1);
}

/** A rate needs a positive, finite opening price; zero is not a 0% change. */
export function candleChangeRatio(open: number, close: number): number | null {
  if (!Number.isFinite(open) || open <= 0 || !Number.isFinite(close)) return null;
  const ratio = (close - open) / open;
  return Number.isFinite(ratio) ? ratio : null;
}

export type CandleSummaryTranslate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

export interface CandleSummaryValues {
  range: string;
  count: number;
  opened: string;
  high: string;
  low: string;
  close: string;
  change: string;
  volume: string;
  age?: string;
}

/** Build localized screen-reader copy while leaving numeric formatting to callers. */
export function buildCandleChartSummary(
  values: CandleSummaryValues | null,
  t: CandleSummaryTranslate,
): string {
  if (!values) return t('chart.summary.noData');
  return t('chart.summary.template', {
    currency: 'GBP',
    range: values.range,
    count: values.count,
    opened: values.opened,
    high: values.high,
    low: values.low,
    close: values.close,
    change: values.change,
    volume: values.volume,
    age: values.age ? t('chart.summary.lastTrade', { age: values.age }) : '',
  });
}

/** Replace locale-specific percent symbols so assistive technology reads the unit as a word. */
export function speakFormattedPercent(formatted: string, percentWord: string): string {
  return formatted.replace(/[%٪％][\u061c\u200e\u200f]?/gu, (_symbol, offset: number) =>
    `${offset > 0 && !/\s/u.test(formatted[offset - 1]) ? ' ' : ''}${percentWord}`);
}
