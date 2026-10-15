/**
 * Compact number formatting for social/marketplace stats.
 *
 * Renders large counts the way flagship apps (Instagram, TikTok, Depop,
 * Vinted) do in profile stat rows and feed metrics:
 *
 *   0        → "0"
 *   999      → "999"
 *   1,200    → "1.2K"
 *   12,400   → "12.4K"
 *   999,999  → "999.9K"
 *   1,200,000→ "1.2M"
 *   3,400,000→ "3.4M"
 *
 * The full-precision value is preserved for accessibility labels so
 * VoiceOver/TalkBack users hear the exact count ("1,234 followers")
 * while sighted users get the scannable compact form.
 */

import { getI18nLocale } from '../i18n/i18n';

/**
 * Format a count using compact notation (K, M, B).
 *
 * @param value  The raw count (e.g. follower count, listing count).
 * @returns Compact string suitable for stat-row display ("1.2K", "3.4M").
 */
export function formatCompactCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0';
  if (value < 1000) return String(Math.floor(value));

  const units = [
    { threshold: 1_000_000_000, suffix: 'B' },
    { threshold: 1_000_000, suffix: 'M' },
    { threshold: 1_000, suffix: 'K' },
  ] as const;

  for (const { threshold, suffix } of units) {
    if (value >= threshold) {
      const scaled = value / threshold;
      // 1 decimal place, but drop trailing ".0" for clean integers
      // 12.0K → 12K, 1.2K stays 1.2K
      const rounded = Math.floor(scaled * 10) / 10;
      const hasDecimal = rounded % 1 !== 0;
      return `${hasDecimal ? rounded.toFixed(1) : String(rounded)}${suffix}`;
    }
  }

  return String(Math.floor(value));
}

/**
 * The language the reader is reading in. This is the one place that answers it for formatting.
 *
 * A device reports a region as well as a language, and this app resolves copy with i18next's
 * `load: 'languageOnly'`, so what reaches formatting is a language. Grouping still differs between
 * languages that share a script - de writes 1.234 and en writes 1,234 - so a hard-coded default is
 * somebody else's convention imposed on the reader. The fallback to English covers a context where the
 * i18n runtime is not initialised at all, such as a bare script; in the app and under the project's
 * Vitest harness, the language the user chose wins.
 */
export function readerLocale(): string {
  try {
    return getI18nLocale() || 'en';
  } catch {
    return 'en';
  }
}

/**
 * Format a count with full precision for accessibility labels.
 *
 * "1,234" — grouped thousands, no compact suffix.
 * Used in accessibilityLabel so screen readers announce the exact number.
 *
 * @param value   The raw count.
 * @param locale  Optional locale for grouping. Defaults to the language the reader is reading in: a
 *                reader on Deutsch sees 1.234 and a reader on English sees 1,234. It used to default
 *                to 'en-GB', which is one language's convention applied to thirteen.
 */
export function formatFullCount(value: number, locale: string = readerLocale()): string {
  if (!Number.isFinite(value) || value < 0) return '0';
  return Math.floor(value).toLocaleString(locale);
}
