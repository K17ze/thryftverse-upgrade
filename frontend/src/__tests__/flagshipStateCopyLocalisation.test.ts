/**
 * flagshipStateCopyLocalisation.test.ts
 *
 * `FlagshipState` is the loading / empty / error / offline surface the app renders: 106 uses
 * across 53 files. Two things were wrong about its words.
 *
 *   1. The wording was hardcoded. `stateCopyRegistry.ts` held 21 generic strings and
 *      `FlagshipState.tsx` held 14 more of its own, so every language the app ships read
 *      English on every state screen - and the two sets did not even agree with each other
 *      ("Could not load this" in the registry, "Something went wrong" in the component).
 *   2. The catalogue namespace designed for exactly this copy (`stateCopy`) held English only,
 *      and no screen reached it.
 *
 * The generic variants now resolve from the catalogues at call time, through `namespaceT`, which
 * a plain module can use where a translation hook cannot: the language is read when the copy is
 * asked for, not when the module is imported. The English wording is unchanged - this was a move
 * of copy into the maintained catalogues, not a rewrite of it - and the strings written into the
 * other twelve languages reuse the phrasing those languages already have in the app's existing
 * state copy, so the same idea is not translated two different ways.
 *
 * @see docs/flagship-elevation/IMPLEMENTATION-LOG.md
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  genericStateCopy,
  getStateCopy,
  resolveStateCopy,
  type StateVariant,
} from '../components/flagship/stateCopyRegistry';
import { setI18nLocale } from '../i18n/i18n';
import type { SupportedLocale } from '../i18n/index';

const FRONTEND = new URL('../../', import.meta.url);
const CODES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];

const VARIANTS: StateVariant[] = ['loading', 'empty', 'error', 'offline', 'unavailable', 'partial', 'conflict'];
const VARIANT_KEYS = VARIANTS.flatMap((variant) => [
  `variants.${variant}.headline`,
  `variants.${variant}.body`,
]);
const ACTION_KEYS = ['actions.tryAgain', 'actions.refresh', 'actions.goBack', 'actions.browseListings', 'actions.addListing', 'actions.clearFilters'];
const ALL_KEYS = [...VARIANT_KEYS, ...ACTION_KEYS];

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, FRONTEND)), 'utf8');

function stateCopy(locale: SupportedLocale): Record<string, string> {
  const doc = JSON.parse(read(`src/i18n/locales/${locale}.json`));
  const namespace = doc.stateCopy;
  if (!namespace || typeof namespace !== 'object') throw new Error(`${locale}: no stateCopy namespace`);
  const flat: Record<string, string> = {};
  const walk = (node: Record<string, unknown>, prefix: string) => {
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (typeof value === 'string') flat[path] = value;
      else if (value && typeof value === 'object') walk(value as Record<string, unknown>, path);
    }
  };
  walk(namespace, '');
  return flat;
}

/**
 * The exact wording the registry held before it moved. If any of these changes, the copy was
 * rewritten under the cover of a localisation change, and that has to be said out loud instead
 * of slipped into a translation commit.
 */
const ENGLISH_BEFORE: Record<string, string> = {
  'variants.loading.headline': 'Loading',
  'variants.loading.body': 'One moment while this loads.',
  'variants.empty.headline': 'Nothing to show yet',
  'variants.empty.body': "Check back soon — there's always something new around the corner.",
  'variants.error.headline': 'Could not load this',
  'variants.error.body': 'Check your connection and try again.',
  'variants.offline.headline': 'You are offline',
  'variants.offline.body': 'Reconnect to load the latest content.',
  'variants.unavailable.headline': 'Not available',
  'variants.unavailable.body': "This isn't available right now.",
  'variants.partial.headline': 'Some items did not load',
  'variants.partial.body': 'You can still browse what loaded.',
  'variants.conflict.headline': 'This changed',
  'variants.conflict.body': 'This was updated elsewhere.',
};

describe('the generic state copy lives in the catalogues in every language the app ships', () => {
  it.each(CODES)('%s carries all fourteen generic variant strings', (locale) => {
    const flat = stateCopy(locale);
    for (const key of VARIANT_KEYS) {
      expect(flat[key], `${locale} is missing stateCopy.${key}`).toBeTypeOf('string');
      expect(flat[key].trim().length, `${locale} stateCopy.${key} is blank`).toBeGreaterThan(1);
    }
  });

  it.each(CODES)('%s carries the state action labels', (locale) => {
    const flat = stateCopy(locale);
    for (const key of ACTION_KEYS) {
      expect(flat[key], `${locale} is missing stateCopy.${key}`).toBeTypeOf('string');
      expect(flat[key].trim().length, `${locale} stateCopy.${key} is blank`).toBeGreaterThan(0);
    }
  });

  it('keeps state copy free of the single-brace form the namespaced renderer cannot fill', () => {
    for (const locale of CODES) {
      const flat = stateCopy(locale);
      const broken = ALL_KEYS
        .filter((key) => typeof flat[key] === 'string')
        .filter((key) => /(^|[^{])\{[A-Za-z0-9_]+\}(?!\})/.test(flat[key]))
        .map((key) => `${locale}: stateCopy.${key} = ${flat[key]}`);
      expect(broken).toEqual([]);
    }
  });

  it.each(CODES.filter((locale) => locale !== 'en'))('%s does not fall back to the English wording', (locale) => {
    const english = stateCopy('en');
    const other = stateCopy(locale);
    const untranslated = ALL_KEYS
      .filter((key) => typeof other[key] === 'string')
      .filter((key) => other[key] === english[key])
      .map((key) => `${locale}: stateCopy.${key} = ${other[key]}`);
    expect(untranslated).toEqual([]);
  });

  it('moved the English wording rather than rewriting it', () => {
    const english = stateCopy('en');
    for (const [key, previous] of Object.entries(ENGLISH_BEFORE)) {
      expect(english[key], `stateCopy.${key} changed wording during the move`).toBe(previous);
    }
  });

  it('no longer leaves the generic wording hardcoded in the component or the registry', () => {
    const registry = read('src/components/flagship/stateCopyRegistry.ts');
    const component = read('src/components/flagship/FlagshipState.tsx');
    // The component held its own fallback wording, and it disagreed with the registry's
    // ("Could not load this" there, "Something went wrong" here). Both sets are gone; the
    // generic path is the resolver, and the resolver reads the catalogues.
    expect(component).not.toContain('DEFAULT_TITLES');
    expect(component).not.toContain('DEFAULT_SUBTITLES');
    expect(component).not.toContain('Something went wrong');
    expect(component).not.toContain('One moment while we get this ready');
    expect(component).toContain('genericStateCopy');
    expect(registry).not.toContain('const GENERIC_COPY');
    expect(registry).toContain('export function genericStateCopy');
    expect(registry).toContain("namespaceT('stateCopy')");
  });
});

describe('the state surfaces read that copy in the language the app is running in', () => {
  it.each<SupportedLocale>(CODES)('%s resolves every variant to its own catalogue strings', async (locale) => {
    await setI18nLocale(locale);
    const flat = stateCopy(locale);
    for (const variant of VARIANTS) {
      const copy = genericStateCopy(variant);
      expect(copy.headline, `${locale} ${variant} headline`).toBe(flat[`variants.${variant}.headline`]);
      expect(copy.body, `${locale} ${variant} body`).toBe(flat[`variants.${variant}.body`]);
      expect(typeof copy.headline).toBe('string');
    }
  });

  it('keeps the recovery action and its icon concept for each variant', async () => {
    await setI18nLocale('en');
    const flat = stateCopy('en');
    const expectations: Array<[StateVariant, string | undefined, string | undefined]> = [
      ['loading', undefined, undefined],
      ['empty', flat['actions.refresh'], 'refresh'],
      ['error', flat['actions.tryAgain'], 'wifi'],
      ['offline', flat['actions.tryAgain'], 'wifi'],
      ['unavailable', flat['actions.goBack'], 'back'],
      ['partial', flat['actions.tryAgain'], 'refresh'],
      ['conflict', flat['actions.refresh'], 'refresh'],
    ];
    for (const [variant, actionLabel, actionIcon] of expectations) {
      const copy = genericStateCopy(variant);
      expect(copy.actionLabel, `${variant} action label`).toBe(actionLabel);
      expect(copy.actionIcon, `${variant} icon concept`).toBe(actionIcon);
    }
  });

  it('answers in the language that was asked for, at the time the copy is asked for', async () => {
    await setI18nLocale('de');
    const german = genericStateCopy('error');
    expect(german.headline).toBe('Das konnte nicht geladen werden');
    expect(german.body).toBe('Prüfe deine Verbindung und versuche es erneut.');
    expect(german.actionLabel).toBe('Erneut versuchen');

    await setI18nLocale('ja');
    const japanese = genericStateCopy('error');
    expect(japanese.headline).toBe('読み込めませんでした');
    expect(japanese.actionLabel).toBe('再試行');

    await setI18nLocale('zh');
    expect(genericStateCopy('offline').headline).toBe('您已离线');
  });

  it('falls back to the same copy when a surface supplies a context it cannot match', async () => {
    await setI18nLocale('fr');
    const contextual = resolveStateCopy('error', {});
    const generic = genericStateCopy('error');
    expect(contextual.headline).toBe(generic.headline);
    expect(contextual.headline).toBe('Impossible de charger');
    expect(contextual.actionLabel).toBe('Réessayer');
  });

  it('still lets a surface name its own words when it has better ones', async () => {
    await setI18nLocale('ko');
    const withOverride = resolveStateCopy('error', {}, { headline: '구매 내역을 불러올 수 없습니다' });
    expect(withOverride.headline).toBe('구매 내역을 불러올 수 없습니다');
    expect(withOverride.body).toBe(stateCopy('ko')['variants.error.body']);
  });
});

describe('the contextual state copy resolves through the same catalogues', () => {
  it('answers domain copy from stateCopy.contextual.domains in English', async () => {
    await setI18nLocale('en');
    const copy = getStateCopy('inbox', 'empty');
    expect(copy.headline).toBe('No conversations');
    expect(copy.body).toBe('Start chatting with a seller from any listing.');
    expect(copy.actionLabel).toBe('Browse listings');
    expect(copy.actionIcon).toBe('chat');
    // A variant the domain does not name falls back to the generic variant copy.
    const fallback = getStateCopy('inbox', 'loading');
    expect(fallback.headline).toBe(stateCopy('en')['variants.loading.headline']);
  });

  it('answers screen first-use and cleared copy with the same field subset', async () => {
    await setI18nLocale('en');
    const firstUse = resolveStateCopy('empty', { screen: 'watchlist', emptyReason: 'firstUse' });
    expect(firstUse.headline).toBe('No saved items');
    expect(firstUse.actionIcon).toBe('bookmark');
    const cleared = resolveStateCopy('empty', { screen: 'watchlist', emptyReason: 'cleared' });
    expect(cleared.headline).toBe('All saved items removed');
    expect(cleared.secondaryAction).toBeUndefined();
  });

  it('interpolates the working context the old string surgery produced', async () => {
    await setI18nLocale('en');
    const searched = resolveStateCopy('empty', { screen: 'searchResults', emptyReason: 'cleared', query: 'denim jacket' });
    expect(searched.headline).toBe('No results for "denim jacket"');
    const permitted = resolveStateCopy('error', { errorReason: 'permission', permission: 'photos', feature: 'the camera' });
    expect(permitted.headline).toBe('Allow photos access');
    expect(permitted.body).toBe('Grant access to see the camera.');
    const networked = resolveStateCopy('offline', { errorReason: 'network', screenLabel: 'Orders' });
    expect(networked.headline).toBe("Couldn't load Orders");
  });

  it('keeps contextual copy honest in a non-English locale: catalogue keys resolve or fall back, never render as keys', async () => {
    await setI18nLocale('de');
    const domain = getStateCopy('orders', 'empty');
    expect(domain.headline).toBeTruthy();
    expect(domain.headline).not.toContain('contextual.');
    const screen = resolveStateCopy('empty', { screen: 'inbox', emptyReason: 'cleared' });
    expect(screen.headline).toBeTruthy();
    expect(screen.headline).not.toContain('contextual.');
    await setI18nLocale('en');
  });
});
