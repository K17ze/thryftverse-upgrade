/**
 * Which locale a number or a date should be written in, for the reader this app is currently serving.
 *
 * This lives on its own, next to nothing else, because three different formatters ask the same question
 * and the answers had started to diverge: a currency amount, a count of ownership units and a market
 * timestamp each had their own idea of who the reader is. One question, one answer.
 *
 * Two decisions, and they are deliberately not the same one:
 *
 * - A currency's convention belongs to the currency. JPY has no minor unit, INR groups in lakhs, GBP
 *   writes £1,234.56. `formatFiatAmount` and `formatUsd` keep that, and nothing here overrides it.
 * - The reader's language - and, when the device supplies one that belongs to that language, its region
 *   - decides how a number or a date they are meant to read as their own is written. 1ZE is the
 *   platform's own unit and has no national convention to inherit. A date is read, not owned.
 *
 * The reference apps are the reason the region half exists: eBay's shipped APK carries locale-qualified
 * string tables for en-AU, en-CA, en-GB, en-IE, en-IN, en-MY and en-SG, and Depop's carries nine
 * including en-XC. This app resolves copy with i18next's `load: 'languageOnly'` and does not change
 * that - there is no en-IN translation to fall into - but formatting is where the region belongs.
 */
import { getI18nLocale, getDeviceLanguageTag } from '../i18n/i18n';

/**
 * The region is used only when it belongs to the language being read. An English reader on an en-IN
 * device gets en-IN. A Hindi reader on the same device gets hi - borrowing India's conventions for text
 * they are not reading in India's language would be a guess. A reader who picked Deutsch on a de-AT
 * phone writes dates and numbers the way their neighbour does.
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
 * The locale the current reader is actually reading in.
 *
 * The fallback to a bare language covers a context where the i18n runtime or the device is unavailable
 * at all - a bare script, a tool run outside the app. Inside the app, and under the project's Vitest
 * harness, the reader's language plus their region wins.
 */
export function readerLocale(): string {
  try {
    return formattingLocaleFor(getI18nLocale(), getDeviceLanguageTag());
  } catch {
    return 'en';
  }
}
