/**
 * coownStateCopyVocabulary.test.ts
 *
 * The coown canvas adds four states the rest of the app does not have: stale, halted, restricted,
 * thin. Their wording was English text inside the component. It is now in the same `stateCopy`
 * namespace as every other state surface, written in the words this app already uses in each
 * language for that idea - the region wording from commerce.checkout.cardsUnavailableRegion, the
 * trading verbs from commerce.wallet.addMoneyToStart, the quote term each catalogue already
 * translates.
 *
 * The English strings are asserted to be the ones the component held before. A localisation change
 * is not allowed to rewrite product copy on the way through.
 *
 * @see docs/flagship-elevation/IMPLEMENTATION-LOG.md
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const FRONTEND = fileURLToPath(new URL('../../', import.meta.url));
const CODES = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'] as const;
type SupportedLocale = (typeof CODES)[number];

function stateCopy(locale: SupportedLocale): Map<string, string> {
  const doc = JSON.parse(readFileSync(`${FRONTEND}src/i18n/locales/${locale}.json`, 'utf8')) as { stateCopy?: unknown };
  const out = new Map<string, string>();
  const walk = (node: unknown, prefix: string) => {
    if (typeof node === 'string') { out.set(prefix, node); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) walk(value, prefix ? `${prefix}.${key}` : key);
  };
  walk(doc.stateCopy, '');
  return out;
}

/** The wording CoOwnStateCanvas held in code before this change, verbatim. */
const ENGLISH_BEFORE: Record<string, string> = {
  'variants.stale.headline': 'Showing older data',
  'variants.stale.body': 'Showing the last reliable data. Reconnecting…',
  'variants.stale.bodyWithData': 'Last reliable data: {{timestamp}}. Reconnecting…',
  'variants.halted.headline': 'Trading halted',
  'variants.halted.body': 'Trading is temporarily suspended.',
  'variants.halted.bodyWithReason': 'Trading halted: {{reason}}',
  'variants.restricted.headline': 'Not eligible in your region',
  'variants.restricted.body': 'This instrument is not available for trading in your jurisdiction.',
  'variants.thin.headline': 'Thin market',
  'variants.thin.body': 'No active orders on one side. Use limit orders or request a quote.',
};

/** The states the canvas shares with FlagshipState, which must now read one vocabulary. */
const SHARED_KEYS = ['loading', 'empty', 'error', 'offline', 'unavailable'].flatMap((variant) => [
  `variants.${variant}.headline`,
  `variants.${variant}.body`,
]);

const NEW_KEYS = Object.keys(ENGLISH_BEFORE);
const ALL_KEYS = [...NEW_KEYS, ...SHARED_KEYS];

describe('the exchange states have wording in every language the app ships', () => {
  it.each<SupportedLocale>(CODES)('%s carries the state wording the coown canvas resolves', (locale) => {
    const copy = stateCopy(locale);
    for (const key of ALL_KEYS) {
      expect(copy.get(key), `${locale} is missing ${key}`).toBeTypeOf('string');
      expect((copy.get(key) ?? '').trim().length).toBeGreaterThan(0);
    }
  });

  it.each<SupportedLocale>(CODES)('%s writes English state copy out, not in', (locale) => {
    const copy = stateCopy(locale);
    for (const key of NEW_KEYS) {
      const value = copy.get(key) ?? '';
      if (locale === 'en') expect(value).toBe(ENGLISH_BEFORE[key]);
      else expect(value, `${locale}.${key} repeats the English string`).not.toBe(ENGLISH_BEFORE[key]);
    }
  });

  it.each<SupportedLocale>(CODES.filter((code) => code !== 'en') as SupportedLocale[])('%s answers the shared states in its own language', (locale) => {
    const copy = stateCopy(locale);
    const english = stateCopy('en');
    for (const key of SHARED_KEYS) {
      expect(copy.get(key), `${locale}.${key} is missing`).toBeTruthy();
      expect(copy.get(key)).not.toBe(english.get(key));
    }
  });

  it('uses double-brace slots, which is what this app\u2019s i18next runtime interpolates', () => {
    for (const locale of CODES) {
      const copy = stateCopy(locale);
      for (const key of NEW_KEYS) {
        const value = copy.get(key) ?? '';
        expect(value.match(/(^|[^{])\{[A-Za-z0-9_]+\}(?!\})/g) ?? [], `${locale}.${key} has a single-brace slot`).toEqual([]);
      }
    }
  });

  it('keeps exactly one slot in each templated sentence, under the name the component passes', () => {
    const slots = (value: string) => [...value.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)].map((m) => m[1]);
    for (const locale of CODES) {
      const copy = stateCopy(locale);
      expect(slots(copy.get('variants.stale.bodyWithData') ?? ''), locale).toEqual(['timestamp']);
      expect(slots(copy.get('variants.halted.bodyWithReason') ?? ''), locale).toEqual(['reason']);
      for (const key of NEW_KEYS) {
        if (key.endsWith('bodyWithData') || key.endsWith('bodyWithReason')) continue;
        expect(slots(copy.get(key) ?? ''), `${locale}.${key}`).toEqual([]);
      }
    }
  });

  it('the canvas resolves those slot names, and only those', () => {
    const source = readFileSync(`${FRONTEND}src/components/coown/CoOwnStateCanvas.tsx`, 'utf8');
    expect(source).toContain('{ timestamp: staleTimestamp }');
    expect(source).toContain('{ reason: haltReason }');
    for (const key of ALL_KEYS) expect(source, `the canvas does not resolve ${key}`).toContain(`'${key}'`);
    expect(source).not.toContain('`Last reliable data:');
    expect(source).not.toContain('`Trading halted:');
  });

  it('no language leaves the exchange wording out of the shared namespace', () => {
    const counts = CODES.map((locale) => ALL_KEYS.filter((key) => stateCopy(locale).has(key)).length);
    for (const count of counts) expect(count).toBe(ALL_KEYS.length);
  });
});
