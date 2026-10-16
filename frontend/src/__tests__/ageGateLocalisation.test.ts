/**
 * The age gate is the first screen every new user sees. It used to be hard-coded English inside the
 * screen file, so the app's first impression was English-only in thirteen of its fourteen markets.
 *
 * This test holds four things that are easy to break later:
 *   1. every catalogue declares the same twelve age-gate keys, so no locale falls back to English;
 *   2. no locale's age-gate copy is the English string passed through unchanged;
 *   3. the screen file contains no user-facing literal copy — no English value from the catalogue
 *      appears in the source, and the screen asks for the namespace it needs;
 *   4. every translation key the screen actually asks for exists in the English base, which is the
 *      fallback every other locale inherits.
 *
 * Rule 2 is the one that catches "translated" copy that was only copied.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'id', 'ja', 'ko', 'pt', 'ru', 'tr', 'zh'] as const;
const KEYS = [
  'statement', 'declaration', 'confirm', 'confirmLabel', 'confirmHint',
  'under', 'underLabel', 'underHint', 'deniedTitle', 'deniedBody', 'close', 'iosCloseHint',
] as const;

const LOCALE_DIR = path.resolve(__dirname, '../i18n/locales');
const SCREEN = path.resolve(__dirname, '../screens/AgeVerificationScreen.tsx');

const load = (locale: string) => JSON.parse(readFileSync(path.join(LOCALE_DIR, `${locale}.json`), 'utf8')) as Record<string, unknown>;

const ageGateOf = (locale: string): Record<string, string> => {
  const content = load(locale);
  const namespace = content.ageGate;
  expect(typeof namespace, `${locale}.json has no ageGate namespace`).toBe('object');
  return namespace as Record<string, string>;
};

describe('age gate copy contract', () => {
  const english = ageGateOf('en');

  it('declares the same twelve keys in every catalogue', () => {
    for (const locale of LOCALES) {
      const values = ageGateOf(locale);
      const keys = Object.keys(values).sort();
      expect(keys, `${locale}: age gate key set differs from English`).toEqual([...KEYS].sort());
      for (const key of KEYS) {
        expect(typeof values[key], `${locale}.${key} is not a string`).toBe('string');
        expect(values[key].trim().length, `${locale}.${key} is empty`).toBeGreaterThan(3);
      }
    }
  });

  it('is genuinely translated rather than English copy pasted into another file', () => {
    const copied: string[] = [];
    for (const locale of LOCALES) {
      if (locale === 'en') continue;
      const values = ageGateOf(locale);
      for (const key of KEYS) {
        if (values[key] === english[key]) copied.push(`${locale}.${key}`);
      }
    }
    expect(copied, `these values are identical to the English source: ${copied.join(', ')}`).toEqual([]);
  });

  it('states the age requirement and names the product in the required display form', () => {
    for (const locale of LOCALES) {
      const values = ageGateOf(locale);
      expect(values.statement, `${locale}.statement must mention 18`).toContain('18');
      expect(values.deniedTitle, `${locale}.deniedTitle must mention 18`).toContain('18');
      expect(values.confirm, `${locale}.confirm must mention 18`).toContain('18');
      // Where the sentence names the product, it must use the display form, not the banned one.
      for (const key of ['statement', 'deniedTitle'] as const) {
        if (values[key].toLowerCase().includes('thryftverse')) {
          expect(values[key], `${locale}.${key} uses a non-canonical brand spelling`).toContain('Thryftverse');
        }
      }
    }
  });
});

describe('age gate screen reads its copy from the catalogues', () => {
  const source = readFileSync(SCREEN, 'utf8');

  it('asks for the ageGate namespace through the app translation hook', () => {
    expect(source).toContain("useAppTranslation('ageGate')");
  });

  it('contains no user-facing English copy of its own', () => {
    const english = ageGateOf('en');
    const found = KEYS
      .filter((key) => source.includes(english[key]))
      .map((key) => `${key}: "${english[key]}"`);
    expect(found, `the screen still hard-codes: ${found.join(' | ')}`).toEqual([]);
    // The only literal copy the screen is allowed to own is the wordmark. A product name is not
    // translated copy; every other line of copy on this screen must come from a catalogue.
    const BANNED_EXEMPT = new Set(['Thryftverse']);
    const bareLiterals = source
      .split('\n')
      .filter((line) => /^\s{8,}[A-Z][A-Za-z’'.,%()-]{4,}\s*$/.test(line))
      .map((line) => line.trim())
      .filter((line) => !BANNED_EXEMPT.has(line));
    expect(bareLiterals, `unresolved literal copy in the screen: ${bareLiterals.join(' | ')}`).toEqual([]);
    expect(source, 'the wordmark is part of this screen’s identity').toContain('Thryftverse');
  });

  it('asks only for keys the app can actually resolve', () => {
    const requested = [...source.matchAll(/\bt\('([a-zA-Z]+)'\)/g)].map((m) => m[1]);
    expect(requested.length, 'no translation calls found — the copy wiring was removed').toBeGreaterThanOrEqual(KEYS.length);
    const missing = requested.filter((key) => !(key in ageGateOf('en')));
    expect([...new Set(missing)], `keys the screen asks for that no catalogue provides: ${missing.join(', ')}`).toEqual([]);
  });
});
