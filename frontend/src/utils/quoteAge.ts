/**
 * Canonical relative-age label for market data (quote age, mark age, book age).
 *
 * Every surface that shows "how old is this number" previously carried its own
 * ladder — two spelled-out variants in the chart/order-book components, a
 * compact inline variant in AssetDetailScreen, and four English-hardcoded
 * copies in the position card, value strip, price chart and portfolio insights.
 * All of them encoded the same 60s → 60m → 24h ladder with different copy, so
 * the same age could read as "5 minutes ago" on the chart and "5m ago" on the
 * card next to it. This module owns the ladder once and both copy registers.
 *
 * Copy lives in the `coOwn.quoteAge` namespace (13 locales); this file owns the
 * threshold logic only. `t` is passed in so the helper stays a pure formatter
 * usable from any component's own translation hook.
 */

/** Structural shape of the translator the app's hooks return. */
type Translate = (key: string, options?: Record<string, string | number>) => string;

/**
 * 'long' — spelled-out register ("5 minutes ago") used where the label is read
 *          aloud with the number it qualifies (chart crosshair, depth rows).
 * 'compact' — abbreviated register ("5m ago") used inside dense money rows where
 *          the label competes with prices for horizontal space.
 */
export type QuoteAgeStyle = 'long' | 'compact';

const BOUNDARIES = { minutes: 60, hours: 3600, days: 86400 } as const;

type AgeUnit = keyof typeof BOUNDARIES;

/**
 * Turn a market timestamp into the age the ladder needs. The clock belongs here:
 * a surface that subtracts `Date.now()` itself cannot be checked for the unit it
 * assumes, and one copy of the portfolio helper read the timestamp as if it were
 * already an age in seconds.
 *
 * Returns null when the timestamp is absent or unreadable. Callers render nothing
 * for null rather than an age that is not true.
 */
export function ageSecondsFromTimestamp(
  isoTimestamp: string | null | undefined,
): number | null {
  if (!isoTimestamp) return null;
  const at = new Date(isoTimestamp).getTime();
  if (!Number.isFinite(at)) return null;
  return Math.max(0, (Date.now() - at) / 1000);
}

export function formatQuoteAge(
  ageSeconds: number,
  t: Translate,
  style: QuoteAgeStyle = 'compact',
): string {
  if (!Number.isFinite(ageSeconds) || ageSeconds < 0) return t('quoteAge.unavailable');
  if (ageSeconds < BOUNDARIES.minutes) return t('quoteAge.now');
  if (ageSeconds < BOUNDARIES.hours) return ageLabel('minutes', ageSeconds, t, style);
  if (ageSeconds < BOUNDARIES.days) return ageLabel('hours', ageSeconds, t, style);
  return ageLabel('days', ageSeconds, t, style);
}

function ageLabel(
  unit: AgeUnit,
  ageSeconds: number,
  t: Translate,
  style: QuoteAgeStyle,
): string {
  // i18next resolves the _one/_other plural pair from `count` for the spelled-out
  // register; the abbreviated register carries its own per-locale suffix.
  const count = Math.max(1, Math.floor(ageSeconds / BOUNDARIES[unit]));
  return style === 'long'
    ? t(`quoteAge.${unit}`, { count })
    : t(`quoteAge.${unit}Short`, { count });
}
