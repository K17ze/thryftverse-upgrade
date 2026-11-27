/**
 * i18next configuration for Thryftverse.
 *
 * Dual-resource architecture:
 *   1. Legacy `translation` namespace — flat-key system from `./index.ts`
 *      (EN_TRANSLATIONS + locale patches). Used by the backward-compatible
 *      `t(key)` export and ~8 files that haven't migrated yet.
 *   2. Structured namespaces — `common`, `home`, `search`, `settings`,
 *      `profile`, `listing`, `messaging`, `commerce`, `auction`, `coown`,
 *      `seller`, `trade`, `discovery`, `asset` from `./locales/en.json`.
 *      Used by `useAppTranslation(namespace)` which is the preferred hook
 *      for all new and migrated screens.
 *
 * Both systems coexist during the migration period. Once all screens
 * migrate to `useAppTranslation`, the legacy `translation` namespace and
 * `./index.ts` flat-key system will be removed.
 *
 * Key flattening:
 *   `keySeparator: false` — keys like `auctions.bid.current` are flat
 *   keys (dots are part of the name, not path separators). This applies
 *   to both the legacy `translation` namespace and the flattened namespace
 *   resources from `./locales/index.ts`.
 *
 * Namespace separation:
 *   `nsSeparator: ':'` — allows `t('common:buttons.close')` to resolve
 *   across namespaces. Legacy keys don't contain `:` so this is safe.
 *
 * @see https://www.i18next.com
 * @see https://react.i18next.com
 */
import 'intl-pluralrules';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as Localization from 'expo-localization';
import { I18nManager, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  EN_TRANSLATIONS,
  ES_TRANSLATION_PATCH,
  FR_TRANSLATION_PATCH,
  DE_TRANSLATION_PATCH,
  maintainedOverridesFor,
  type SupportedLocale,
  type TranslationKey,
} from './index';
import { localeResources, flattenedResources, type AppNamespace } from './locales';

// ── Locale constants ───────────────────────────────────────────────

export const SUPPORTED_LOCALES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];

const RTL_LOCALES: string[] = ['ar', 'he', 'fa', 'ur'];

/**
 * Dedicated AsyncStorage key for the persisted user locale choice.
 * Separate from the general settings preferences key so locale
 * hydration can happen early in app startup before the full
 * settings context is mounted.
 */
export const LOCALE_STORAGE_KEY = 'thryftverse:locale:v1';

// ── Resource construction ──────────────────────────────────────────

/**
 * Merge the English base with a locale patch, producing a complete
 * translation resource for the legacy `translation` namespace.
 * Missing keys fall through to English.
 *
 * `maintainedOverridesFor` is applied last on purpose. A key this namespace answers
 * in English while the namespace named in its own name holds that reader's language
 * gets the reader's language here too, so the half of the app still calling
 * `t('listing.create.brand')` and the half calling `t('listing:create.brand')` are
 * not two different products. See the note over `LOCALE_TRANSLATIONS` in ./index.ts
 * for the measured case and the precedence rule.
 */
function buildLegacyResource(
  patch: Partial<Record<TranslationKey, string>>,
  localeCode: string,
): Record<string, string> {
  return {
    ...EN_TRANSLATIONS,
    ...patch,
    ...maintainedOverridesFor(localeCode as SupportedLocale),
  };
}

type FlattenedNamespace = Record<string, Record<string, string>>;

/**
 * Fill a namespace's gaps in one language from copy this app already holds in that
 * language.
 *
 * `localeResources` fills every key a locale has not translated with the English
 * value, so `t('messaging:conversation.messageDeleted')` in Spanish finds a *valid
 * lookup* - the English one - and i18next never looks anywhere else. i18next cannot
 * be configured out of this: its `Translator.resolve` iterates namespaces outer and
 * the language hierarchy inner (`namespaces.forEach` → `codes.forEach`), so
 * `fallbackNS` would only add another namespace after `messaging` had already
 * returned its English copy. The ordering has to be fixed where the resources are
 * built, which is here.
 *
 * Only gaps are filled, and only from a copy that is actually in this language: a
 * value equal to the English one is the absence of a translation, and a namespace
 * that holds a real translation of its own is left exactly as it was written. The
 * 335 Spanish, 334 French and 335 German strings in the legacy table disagree with
 * the maintained catalogues on 64, 73 and 66 keys where both are real translations;
 * none of those 203 are touched. The 17 that are - `messaging:conversation
 * .messageDeleted`, `.youDeletedMessage`, `.edited`, `.editMessage` and
 * `listing:create.subcategory` / `.selectSubcategory` in those three languages -
 * were showing a Spanish, French and German reader English while the app already
 * held their language in the other half of the same system.
 */
function seedNamespacedFromLegacy(
  namespaced: FlattenedNamespace,
  patch: Partial<Record<TranslationKey, string>>,
): FlattenedNamespace {
  const seeded: FlattenedNamespace = { ...namespaced };
  for (const [flatKey, value] of Object.entries(patch)) {
    const dot = flatKey.indexOf('.');
    if (dot <= 0) continue;
    const namespace = flatKey.slice(0, dot);
    const rest = flatKey.slice(dot + 1);
    const table = seeded[namespace];
    // A key whose prefix is not a namespace belongs to this namespace, not to one.
    if (!table) continue;
    const english = flattenedResources[namespace as AppNamespace]?.[rest];
    // The namespace does not hold this string in any language: not the same copy
    // written twice, so not a gap this can fill.
    if (english === undefined) continue;
    if (value === english) continue;
    const current = table[rest];
    if (current !== undefined && current !== english) continue;
    seeded[namespace] = { ...table, [rest]: value };
  }
  return seeded;
}

/**
 * Build the full resource bundle for a locale. Combines:
 *   - The legacy `translation` namespace (flat keys from index.ts, completed with
 *     the copy the maintained catalogues hold in this language)
 *   - The structured namespaces (common, home, search, etc. from locale JSON),
 *     completed the other way round from the legacy table's copy in this language
 *
 * Non-English locales get per-key fallback to English via `localeResources`
 * (which merges locale JSON over the English base at the flattened-key level) -
 * but only for a string no part of this system has in the reader's language.
 */
function buildLocaleResources(
  legacyPatch: Partial<Record<TranslationKey, string>>,
  localeCode: string,
): Record<string, Record<string, string>> {
  const namespaced = seedNamespacedFromLegacy(
    (localeResources[localeCode] ?? localeResources.en) as FlattenedNamespace,
    legacyPatch,
  );
  return {
    translation: buildLegacyResource(legacyPatch, localeCode),
    ...namespaced,
  };
}

const resources: Record<string, Record<string, Record<string, string>>> = {
  en: buildLocaleResources({}, 'en'),
  es: buildLocaleResources(ES_TRANSLATION_PATCH, 'es'),
  fr: buildLocaleResources(FR_TRANSLATION_PATCH, 'fr'),
  de: buildLocaleResources(DE_TRANSLATION_PATCH, 'de'),
  ar: buildLocaleResources({}, 'ar'),
  hi: buildLocaleResources({}, 'hi'),
  zh: buildLocaleResources({}, 'zh'),
  pt: buildLocaleResources({}, 'pt'),
  ja: buildLocaleResources({}, 'ja'),
  ru: buildLocaleResources({}, 'ru'),
  tr: buildLocaleResources({}, 'tr'),
  ko: buildLocaleResources({}, 'ko'),
  id: buildLocaleResources({}, 'id'),
};

// ── Device locale detection ────────────────────────────────────────

/**
 * Detect the best supported locale from the device's locale list.
 * Falls back to 'en' if no supported locale is found.
 */
export function detectDeviceLocale(): SupportedLocale {
  const deviceLocales = Localization.getLocales();
  for (const locale of deviceLocales) {
    const langCode = locale.languageCode?.toLowerCase();
    if (langCode && SUPPORTED_LOCALES.includes(langCode as SupportedLocale)) {
      return langCode as SupportedLocale;
    }
  }
  return 'en';
}

/**
 * The device's full language tag, region included.
 *
 * detectDeviceLocale() above reads `languageCode` and returns a bare SupportedLocale, which is right for
 * choosing copy and wrong for formatting: a reader in Birmingham, one in Dublin and one in Mumbai all
 * pick "English" and their numbers group differently. The region is already in the object this call
 * returns; until now nothing downstream was allowed to see it.
 *
 * eBay's shipped APK carries locale-qualified string tables for en-AU, en-CA, en-GB, en-IE, en-IN,
 * en-MY and en-SG, and Depop's carries nine. That is what honouring the region looks like in practice.
 *
 * Returns null when there is no usable tag, which is the honest answer rather than a guessed one.
 */
export function getDeviceLanguageTag(): string | null {
  try {
    const [first] = Localization.getLocales() as Array<
      Partial<{ languageCode: string; regionCode: string; languageTag: string }>
    >;
    if (!first) return null;
    const tag = typeof first.languageTag === 'string' ? first.languageTag.trim() : '';
    if (tag) return tag;
    const lang = typeof first.languageCode === 'string' ? first.languageCode.trim().toLowerCase() : '';
    const region = typeof first.regionCode === 'string' ? first.regionCode.trim().toUpperCase() : '';
    if (lang && region) return `${lang}-${region}`;
    return lang || null;
  } catch {
    return null;
  }
}

/**
 * Check if a locale is right-to-left.
 */
export function isRTL(locale: string): boolean {
  const langCode = locale.split('-')[0]?.toLowerCase();
  return RTL_LOCALES.includes(langCode);
}

/**
 * Update I18nManager for RTL support. Call this when changing locales.
 */
function applyRTLSupport(locale: string): void {
  if (Platform.OS === 'web') return;
  const shouldBeRTL = isRTL(locale);
  if (I18nManager.isRTL !== shouldBeRTL) {
    I18nManager.forceRTL(shouldBeRTL);
    // Note: I18nManager changes require an app restart to take full effect
    // on layout direction. This is a known React Native limitation.
  }
}

// ── i18next initialization ─────────────────────────────────────────

let initialized = false;

/**
 * Initialize i18next. Safe to call multiple times — subsequent calls are no-ops.
 * Called automatically on first import of this module.
 */
export function initI18n(initialLocale?: SupportedLocale): void {
  if (initialized) return;
  initialized = true;

  const locale = initialLocale ?? detectDeviceLocale();

  i18next.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: 'en',
    supportedLngs: SUPPORTED_LOCALES,
    // Load only the base language code (e.g. 'en' not 'en-US'),
    // so i18next matches our flat resource keys regardless of the
    // region tag returned by the device or AsyncStorage.
    load: 'languageOnly',
    // Use v4 plural compatibility for modern ICU plural rules
    // (required by intl-pluralrules polyfill for correct pluralisation)
    compatibilityJSON: 'v4',
    // Legacy `translation` namespace is the default so `t('auctions.bid.current')`
    // continues to work without specifying a namespace.
    defaultNS: 'translation',
    // Flat keys — don't split on dots (existing keys use dots as part of the key name)
    keySeparator: false,
    // Allow `t('common:buttons.close')` to resolve across namespaces.
    // Legacy keys don't contain `:` so this is safe.
    nsSeparator: ':',
    // Disable HTML escaping — React handles XSS prevention
    interpolation: {
      escapeValue: false,
      // The markers stay i18next's defaults. The catalogues are written with them: 1,845
      // strings across thirteen languages use {{value}}, and only fifteen use the flat table's
      // single-brace style — which is the style the legacy t() in src/i18n/index.ts substitutes
      // on its own. Changing the engine here would break the many to serve the few; the few are
      // corrected in the copy instead, where the mistake was made.
      // Support ICU-style plural syntax: {count, plural, one {item} other {items}}
      // i18next handles this natively when the polyfill is loaded
    },
    // Don't log missing key warnings in production
    saveMissing: __DEV__,
    missingKeyHandler: __DEV__
      ? (_lngs, _ns, key) => {
          console.warn(`[i18n] Missing translation key: "${key}"`);
        }
      : undefined,
    react: {
      // Bind to React state so components re-render on locale change
      useSuspense: false,
    },
  });

  applyRTLSupport(locale);
}

// ── Locale management ──────────────────────────────────────────────

/**
 * Hydrate the persisted locale from AsyncStorage on app startup.
 * Returns the persisted locale, or the device locale if no choice
 * has been saved yet (first launch). Falls back to 'en'.
 *
 * Call this early in app initialization, before the settings context
 * is mounted, so the correct locale is active from the first render.
 */
export async function hydratePersistedLocale(): Promise<SupportedLocale> {
  try {
    const stored = await AsyncStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored && SUPPORTED_LOCALES.includes(stored as SupportedLocale)) {
      return stored as SupportedLocale;
    }
  } catch {
    // AsyncStorage unavailable — fall through to device detection
  }
  return detectDeviceLocale();
}

/**
 * Change the active locale. Updates i18next, RTL support, and persists
 * the choice to AsyncStorage so it survives app restarts.
 */
export async function setI18nLocale(locale: SupportedLocale): Promise<void> {
  if (!initialized) initI18n(locale);
  await i18next.changeLanguage(locale);
  applyRTLSupport(locale);
  // Persist the user's locale choice in a dedicated key so it can be
  // hydrated early on next launch, independent of the full settings context.
  try {
    await AsyncStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Best-effort persistence — don't block the locale change
  }
}

/**
 * Get the current active locale.
 */
export function getI18nLocale(): SupportedLocale {
  const lng = i18next.language;
  if (lng && SUPPORTED_LOCALES.includes(lng as SupportedLocale)) {
    return lng as SupportedLocale;
  }
  return 'en';
}

// ── Translation function (backward-compatible) ─────────────────────

type TranslationParams = Record<string, string | number | boolean>;

/**
 * Translate a key with optional interpolation parameters.
 *
 * Backward-compatible with the existing `t(key, params)` signature.
 * Uses i18next under the hood for ICU plural support and fallback.
 *
 * @example
 * t('auctions.bid.count', { count: 5 })
 *
 * A `{plural}` slot in legacy copy is filled from a `plural` argument the caller
 * computes. That is English grammar computed in app code, so copy being retired from
 * this table moves to i18next plural forms (`key_one` / `key_other`) in the
 * maintained namespaces instead. Only the legacy rows that still have live call
 * sites carry a `{plural}` slot; a `{plural}` row nobody reads is deleted, not
 * migrated.
 */
export function t(key: TranslationKey, params?: TranslationParams): string {
  if (!initialized) initI18n();
  // i18next's t() returns the key itself if not found, which matches
  // the legacy fallback behavior.
  return i18next.t(key, params as Record<string, unknown>);
}

// ── Namespace translation for code that is not a component ─────────

type NamespaceTranslator = (key: string, params?: TranslationParams) => string;

/**
 * Resolve copy from one maintained namespace, in code that cannot call a hook.
 *
 * A view model or a pure helper lives in a plain module: it has no component body to put
 * `useAppTranslation` in, so until now its only way to get words was the flat table in
 * src/i18n/index.ts - which is English for ten of the thirteen languages this app ships.
 * This binds the namespace instead, and resolves through the same catalogues the components
 * read.
 *
 * Call it where the copy is needed, not at module scope. A translator captured by a
 * module-level constant is evaluated once, when the module is first imported, and then keeps
 * answering in whatever language that happened to be - so a person who changes the language in
 * Settings would still be shown the old one until the app restarted.
 *
 * @example
 * // inside a function, not beside it:
 * const t = namespaceT('commerce');
 * t('wallet.depositPending', { amount: '12.50' });
 */
export function namespaceT(namespace: AppNamespace): NamespaceTranslator {
  if (!initialized) initI18n();
  const fixed = i18next.getFixedT(null, namespace);
  return (key, params) => fixed(key, params as Record<string, unknown>);
}

// ── React hook (for components that need reactivity) ───────────────

/**
 * React hook for translation. Re-renders the component when the locale changes.
 * Use this instead of `t()` in components that need to respond to locale changes.
 *
 * @example
 * const { t } = useTranslation();
 * <Text>{t('auctions.bid.current')}</Text>
 */
export { useTranslation } from 'react-i18next';

// ── Language option mapping (for settings UI) ──────────────────────

const LANGUAGE_TO_LOCALE_MAP: Record<string, SupportedLocale> = {
  'English (EN)': 'en',
  'Spanish (ES)': 'es',
  'French (FR)': 'fr',
  'German (DE)': 'de',
};

const LOCALE_TO_LANGUAGE_MAP: Record<SupportedLocale, string> =
  Object.fromEntries(
    Object.entries(LANGUAGE_TO_LOCALE_MAP).map(([k, v]) => [v, k]),
  ) as Record<SupportedLocale, string>;

export function mapLanguageOptionToLocale(languageOption: string): SupportedLocale {
  return LANGUAGE_TO_LOCALE_MAP[languageOption] ?? 'en';
}

export function mapLocaleToLanguageOption(locale: SupportedLocale): string {
  return LOCALE_TO_LANGUAGE_MAP[locale] ?? 'English (EN)';
}

// ── Auto-initialize on import ──────────────────────────────────────

// Initialize with device locale on module import. This runs once
// when the module is first loaded, typically during app startup.
initI18n();

// ── Re-export types ────────────────────────────────────────────────

export type { SupportedLocale, TranslationKey } from './index';
