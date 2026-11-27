import { describe, expect, it } from 'vitest';
import { buildCandleChartSummary, candleChangeRatio, nextCandleInspectionIndex, speakFormattedPercent } from './candleChartAccessibility';
import en from '../../i18n/locales/en.json';
import es from '../../i18n/locales/es.json';
import fr from '../../i18n/locales/fr.json';
import de from '../../i18n/locales/de.json';
import { candleAxisPosition, candleRuns, candleTimeAxis, nearestCandleIndex } from './candleTimeAxis';

describe('candle time axis', () => {
  it('keeps an inactive period visible and scrubs to the nearest real candle', () => {
    const { centers, bodyWidth } = candleTimeAxis([0, 10, 90], 8, 200);
    expect(centers[2] - centers[1]).toBeCloseTo(8 * (centers[1] - centers[0]));
    expect(nearestCandleIndex(centers, centers[2] - 25)).toBe(2);
    expect(bodyWidth).toBeLessThan(centers[1] - centers[0]);
  });

  it('centers a single observation and returns no selection for an empty range', () => {
    expect(candleTimeAxis([10], 8, 200).centers).toEqual([108]);
    expect(nearestCandleIndex([], 10)).toBeNull();
  });

  it('preserves quiet time on both edges of a requested window', () => {
    const window = { from: 0, to: 100, bucketMs: 10 };
    const { centers } = candleTimeAxis([25, 65], 8, 200, window);
    expect(centers[0]).toBeGreaterThan(55);
    expect(centers[1]).toBeLessThan(144);
    expect(nearestCandleIndex(centers, 142)).toBe(1);
  });

  it('positions a clipped bucket using either the current or legacy wire shape', () => {
    const window = { from: 14, to: 32, bucketMs: 10 };
    expect(candleAxisPosition({ t: 10 }, window)).toBe(17);
    expect(candleAxisPosition({ t: 30, periodStart: 30, periodEnd: 32 }, window)).toBe(31);
  });

  it('ends line and area runs where a bucket is missing', () => {
    expect(candleRuns([0, 10, 40, 60, 70], 10)).toEqual([[0, 1], [2], [3, 4]]);
  });
});

describe('candle chart accessibility navigation', () => {
  it('starts at the first candle and moves one candle in either direction', () => {
    expect(nextCandleInspectionIndex(null, 3, 'increment')).toBe(0);
    expect(nextCandleInspectionIndex(0, 3, 'increment')).toBe(1);
    expect(nextCandleInspectionIndex(1, 3, 'decrement')).toBe(0);
  });

  it('does not move past either end of the available candles', () => {
    expect(nextCandleInspectionIndex(0, 2, 'decrement')).toBe(0);
    expect(nextCandleInspectionIndex(1, 2, 'increment')).toBe(1);
  });

  it('ignores unsupported actions and an empty candle set', () => {
    expect(nextCandleInspectionIndex(1, 2, 'activate')).toBe(1);
    expect(nextCandleInspectionIndex(null, 0, 'increment')).toBeNull();
  });
});

describe('candle percentage change', () => {
  it('returns no rate without a positive finite opening price', () => {
    expect(candleChangeRatio(0, 10)).toBeNull();
    expect(candleChangeRatio(-1, 10)).toBeNull();
    expect(candleChangeRatio(Number.NaN, 10)).toBeNull();
    expect(candleChangeRatio(10, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('preserves real unchanged, rising and falling rates', () => {
    expect(candleChangeRatio(10, 10)).toBe(0);
    expect(candleChangeRatio(10, 12)).toBeCloseTo(0.2);
    expect(candleChangeRatio(10, 8)).toBeCloseTo(-0.2);
  });
});

describe('localized candle chart summary', () => {
  const translate = (key: string, options?: Record<string, string | number>) => {
    const copy: Record<string, string> = {
      'chart.summary.noData': 'Aucune donnée de bougie.',
      'chart.summary.lastTrade': ', dernière transaction {{age}}',
      'chart.summary.template': '{{currency}} {{range}} : {{count}} bougies, ouverture {{opened}}, haut {{high}}, bas {{low}}, clôture {{close}}, {{change}}, volume {{volume}}{{age}}.',
    };
    return (copy[key] ?? key).replace(/{{(\w+)}}/g, (_match, name: string) => String(options?.[name] ?? ''));
  };

  it('uses localized no-data copy', () => {
    expect(buildCandleChartSummary(null, translate)).toBe('Aucune donnée de bougie.');
  });

  it('preserves caller-formatted numbers and adds localized context', () => {
    expect(buildCandleChartSummary({
      range: 'une semaine', count: 2, opened: '1 234,50', high: '1 250,00', low: '1 220,00',
      close: '1 245,00', change: 'en hausse 0,9 pour cent', volume: '12 500', age: '3 minutes',
    }, translate)).toBe('GBP une semaine : 2 bougies, ouverture 1 234,50, haut 1 250,00, bas 1 220,00, clôture 1 245,00, en hausse 0,9 pour cent, volume 12 500, dernière transaction 3 minutes.');
  });

  it('speaks localized percent symbols as a unit without changing the formatted number', () => {
    expect(speakFormattedPercent('12,5 %', 'pour cent')).toBe('12,5 pour cent');
    expect(speakFormattedPercent('١٢٫٥٪؜', 'percent')).toBe('١٢٫٥ percent');
  });

  it('provides chart copy in the four maintained co-own locales', () => {
    expect(es.coOwn.chart.summary.template_other).not.toBe(en.coOwn.chart.summary.template_other);
    expect(fr.coOwn.chart.crosshair.previous).not.toBe(en.coOwn.chart.crosshair.previous);
    expect(de.coOwn.chart.range['1D']).not.toBe(en.coOwn.chart.range['1D']);
  });
});
