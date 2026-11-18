import { describe, expect, it } from 'vitest';
import { buildCandleChartSummary, candleChangeRatio, nextCandleInspectionIndex, speakFormattedPercent } from './candleChartAccessibility';
import en from '../../i18n/locales/en.json';
import es from '../../i18n/locales/es.json';
import fr from '../../i18n/locales/fr.json';
import de from '../../i18n/locales/de.json';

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
