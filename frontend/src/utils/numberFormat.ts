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

import { getI18nLocale, getDeviceLanguageTag } from '../i18n/i18n';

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
 * Which locale a number should be written in.
 *
 * The language the reader chose decides what they read. The device's region decides how a number is
 * written - and only when that region belongs to the language being read. A reader who picks Deutsch on
 * a de-AT phone writes 1.234 like the person next to them. A reader who picks English on the same
 * phone does not borrow Austria's conventions, because English is what they are reading.
 *
 * This is the whole reason it exists: eBay's shipped APK carries locale-qualified string tables for
 * en-AU, en-CA, en-GB, en-IE, en-IN, en-MY and en-SG and Depop's carries nine, while this app resolves
 * copy with i18next's `load: 'languageOnly'` and had no path from the device to a number at all.
 * Copy lookup stays language-only on purpose - there is no en-IN translation to fall into. Formatting
 * is where the region belongs.
 */
export function formattingLocaleFor(chosenLanguage: string, deviceTag: string | null): string {
  const language = (chosenLanguage || 'en').trim().toLowerCase();
  if (!deviceTag) return language;

  const tag = deviceTag.trim();
  // Anything Intl would reject outright, and anything whose language is not the one being read.
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-[A-Za-z]{2}|\d{3})?(?:-[A-Za-z0-9]{1,8})*$/.test(tag)) {
    return language;
  }
  if (tag.split('-')[0].toLowerCase() !== language.split('-')[0].toLowerCase()) return language;
  return tag;
}

/**
 * The language the reader is reading in, with its region when the device supplies one that belongs to
 * it. This is the one place that answers it for formatting.
 *
 * Grouping differs between locales that share a language, not just between languages: en-GB writes
 * 123,456, en-IN writes 1,23,456, pt-BR writes 1.234.567. A hard-coded default is somebody else's
 * convention imposed on the reader. The fallback to a bare language covers a context where the i18n
 * runtime or the device is unavailable at all, such as a bare script; in the app and under the
 * project's Vitest harness, the reader's language plus their region wins.
 */
export function readerLocale(): string {
  try {
    return formattingLocaleFor(getI18nLocale(), getDeviceLanguageTag());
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
