import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { SupportedLocale } from '../i18n';
import { namespaceT, setI18nLocale } from '../i18n/i18n';

/**
 * The auction creation flow, taken off the legacy flat table and put into a namespace the screen can
 * reach, in all thirteen languages.
 *
 * What was wrong before: the screen imported `t` from src/i18n, which reaches the legacy
 * `translation` namespace - a table with no other language. Its eleven sentences existed there in
 * English only, so a seller in Berlin, Osaka or Riyadh met "Enter a valid starting bid",
 * "Reserve price must be at least the starting bid" and "Failed to launch auction. Try again." in
 * English, on the two screens where a mistranslated money rule costs the most.
 *
 * This holds: the sentences exist in every catalogue, in the namespace the call site can reach; the
 * flat table no longer holds them, so there is no second copy of one idea; the screen no longer
 * reads the legacy path; and the wording that was moved is the wording the app already used, not a
 * paraphrase of it.
 */

const LANGUAGES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];
const TRANSLATIONS = LANGUAGES.filter((l) => l !== 'en');

const NAMESPACE = 'commerce';
const GROUP = ['auction', 'create'];

// The English text is the text the legacy table already held, copied unchanged. A migration that
// rewrites copy while it moves it is a copy decision, and it belongs in its own changeset.
const EXPECTED_ENGLISH: Record<string, string> = {
  emptyTitle: 'No listings available',
  emptySubtitle: 'Create a listing first to launch an auction.',
  emptyCta: 'Create Listing',
  selectListingError: 'Select a listing to launch',
  invalidStartingBid: 'Enter a valid starting bid',
  invalidReserve: 'Enter a valid reserve price',
  reserveBelowBid: 'Reserve price must be at least the starting bid',
  buyNowBelowBid: 'Buy now must be greater than starting bid',
  live: 'Auction is now live',
  scheduled: 'Auction scheduled successfully',
  launchFailed: 'Failed to launch auction. Try again.',
};

const KEY_NAMES = Object.keys(EXPECTED_ENGLISH);

const readCatalogue = (lang: SupportedLocale) =>
  JSON.parse(readFileSync(new URL(`../i18n/locales/${lang}.json`, import.meta.url), 'utf8')) as Record<string, unknown>;

const groupAt = (catalogue: Record<string, unknown>) => {
  let node: unknown = catalogue[NAMESPACE];
  for (const part of GROUP) {
    if (!node || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node && typeof node === 'object' ? (node as Record<string, unknown>) : undefined;
};

const slots = (value: string) => [...value.matchAll(/\{\{([A-Za-z0-9_]+)\}\}/g)].map((m) => m[1]).sort();

const screenSource = readFileSync(new URL('../screens/CreateAuctionScreen.tsx', import.meta.url), 'utf8');
const legacyTable = readFileSync(new URL('../i18n/index.ts', import.meta.url), 'utf8');

describe('the auction creation flow answers in all thirteen languages', () => {
  it.each(LANGUAGES)('%s holds every sentence the screen asks for', (lang) => {
    const group = groupAt(readCatalogue(lang));
    expect(group, lang + ' has no ' + NAMESPACE + '.' + GROUP.join('.') + ' group').toBeTruthy();
    const missing = KEY_NAMES.filter((k) => typeof group![k] !== 'string');
    expect(missing, lang + ' missing: ' + missing.join(', ')).toEqual([]);
  });

  it('carries the English wording the app already used, unchanged', () => {
    const group = groupAt(readCatalogue('en'))!;
    for (const key of KEY_NAMES) expect(group[key]).toBe(EXPECTED_ENGLISH[key]);
  });

  it.each(TRANSLATIONS)('%s says each one in its own language', (lang) => {
    const group = groupAt(readCatalogue(lang))!;
    for (const key of KEY_NAMES) {
      const value = group[key] as string;
      expect(value.trim().length, lang + ' ' + key + ' is empty').toBeGreaterThan(0);
      expect(value, lang + ' ' + key + ' echoes the English').not.toBe(EXPECTED_ENGLISH[key]);
    }
  });

  it('no sentence carries a placeholder the runtime would have to fill', () => {
    for (const lang of LANGUAGES) {
      const group = groupAt(readCatalogue(lang))!;
      for (const key of KEY_NAMES) {
        const value = group[key] as string;
        expect(slots(value), lang + ' ' + key + ' has slots: ' + value).toEqual([]);
        expect(value).not.toContain('${');
        expect(value).not.toMatch(/\{\{/);
      }
    }
  });

  it('and the runtime resolves them in the namespace the screen reaches', async () => {
    for (const lang of LANGUAGES) {
      await setI18nLocale(lang);
      try {
        const t = namespaceT(NAMESPACE);
        const key = GROUP.join('.') + '.';
        for (const name of KEY_NAMES) {
          const value = t(key + name);
          expect(value, lang + ' could not resolve ' + key + name).not.toBe(key + name);
          expect(value.trim().length).toBeGreaterThan(0);
          if (lang === 'en') expect(value).toBe(EXPECTED_ENGLISH[name]);
        }
      } finally {
        await setI18nLocale('en');
      }
    }
  });
});

describe('the migration is a move, not a duplicate', () => {
  it('the screen reaches a namespace instead of the flat table', () => {
    expect(screenSource).toContain("useAppTranslation('commerce')");
    expect(screenSource).not.toMatch(/import\s*\{\s*t\s*\}\s*from\s*'\.\.\/i18n'/);
  });

  it('the screen asks for the keys it now has', () => {
    const asked = [...screenSource.matchAll(/\bt\('([A-Za-z0-9_.]+)'/g)].map((m) => m[1]);
    for (const name of KEY_NAMES) expect(asked).toContain(GROUP.join('.') + '.' + name);
    // Anything the screen asks for must exist in the namespace it reaches, or in common.
    const catalogue = readCatalogue('en');
    for (const key of asked) {
      const parts = key.split('.');
      let node: unknown = (catalogue as Record<string, unknown>)[NAMESPACE];
      for (const part of parts) {
        if (node && typeof node === 'object') node = (node as Record<string, unknown>)[part];
        else { node = undefined; break; }
      }
      if (typeof node !== 'string') {
        let fallback: unknown = (catalogue as Record<string, unknown>).common;
        for (const part of parts) {
          if (fallback && typeof fallback === 'object') fallback = (fallback as Record<string, unknown>)[part];
          else { fallback = undefined; break; }
        }
        expect(typeof fallback, 'the screen asks for ' + key + ' and neither ' + NAMESPACE + ' nor common has it').toBe('string');
      }
    }
  });

  it('the flat table no longer holds a second copy of any of them', () => {
    for (const name of KEY_NAMES) {
      expect(legacyTable, 'legacy table still holds auction.create.' + name).not.toContain("'auction.create." + name + "'");
    }
  });

  it('and none of the migrated sentences is still written inline in the screen', () => {
    for (const name of KEY_NAMES) {
      expect(screenSource, 'the screen still writes ' + EXPECTED_ENGLISH[name] + ' inline').not.toContain("'" + EXPECTED_ENGLISH[name] + "'");
    }
    // Recorded, not asserted: this screen still writes its duration and start-window presets,
    // its header ("LAUNCH AUCTION DROP") and a bid-step validation message as literals. Those
    // belong to the round that translates the auction creator's visible copy as one unit, because
    // a field label and the error for that field cannot be translated apart from each other.
    const inlinePresets = [...screenSource.matchAll(/\{\s*label:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(inlinePresets.length).toBeGreaterThanOrEqual(9);
  });
});
