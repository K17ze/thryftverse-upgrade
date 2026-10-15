/**
 * The money flow's screen-reader copy
 * --------------------------------------------------------------------
 * On the wallet, the copy a person sees has been translated for months. The copy a screen
 * reader says was not: sixteen accessibility labels lived only in the flat table in
 * src/i18n/index.ts, where ten of thirteen locales render English. They now live in
 * `commerce`, the namespace the wallet already uses.
 *
 * Three separate things are checked, because each is a distinct way this could be wrong:
 *   - the namespaced strings are the wording the app already had, not new copy;
 *   - no supported locale is left falling back to English or echoing the key;
 *   - an interpolated label still carries the values it fills in.
 * A fourth check is mechanical only where a language allows it: Korean, Japanese and
 * Chinese write a noun the same way whatever its role in a sentence, so those labels can
 * be compared against the word the screen itself uses for the wallet. German, Russian,
 * Arabic, Portuguese and Hindi change that word with its role, so for those the test
 * requires only that the label is not English - and says so, so that the absence of a
 * check is not mistaken for a pass.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { setI18nLocale, SUPPORTED_LOCALES, t } from '../i18n/i18n';
import type { SupportedLocale } from '../i18n/index';

// Same widening as the other i18n tests: the helper's parameter type is the union of the
// keys in the flat table, so the namespaced form needs the type half of the bridge.
const translate = t as unknown as (key: string, params?: Record<string, unknown>) => string;

const FRONTEND = new URL('../../', import.meta.url);
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, FRONTEND)), 'utf8');
const catalogue = (locale: string) => JSON.parse(read('src/i18n/locales/' + locale + '.json')) as Record<string, unknown>;

const walletA11y = (locale: string) =>
  (catalogue(locale).commerce as Record<string, Record<string, Record<string, string>>>).wallet.a11y;

/**
 * Compare two strings as the same words regardless of which slot syntax they carry.
 * The flat table's helper fills {name}; the namespaced renderer fills {{name}}.
 */
const slotsBlinded = (value: string) => value.replace(/\{\{?[A-Za-z0-9_]+\}\}?/g, '\u00a7');

const A11Y = [
  'addMoneyToWallet',
  'withdrawFromWallet',
  'convert1zeToFiat',
  'viewAllActivity',
  'viewAllWalletActivity',
  'viewSafeguardingEvidence',
  'viewSafeguardingTerms',
  'viewSellerEarnings',
  'togglesPrivacy',
  'activateEyeToReveal',
  'opensExternalBrowser',
  'opensAddMoneyFlow',
  'opensWithdrawFlow',
  'opensConvertScreen',
  'pendingAttention',
  'sellerEarnings',
];

const placeholders = (value: string) => (value.match(/\{[A-Za-z0-9_]+\}/g) ?? []).sort();
const english = walletA11y('en');

describe('the wallet screen-reader strings are the wording the app already had', () => {
  it('holds every label the wallet asks for', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const group = walletA11y(locale);
      for (const name of A11Y) {
        expect(typeof group[name], locale + ' ' + name).toBe('string');
        expect((group[name] ?? '').trim().length, locale + ' ' + name).toBeGreaterThan(3);
      }
    }
  });

  it('resolves through the namespace to the strings the flat table holds', async () => {
    await setI18nLocale('en');
    for (const name of A11Y) {
      const key = 'commerce:wallet.a11y.' + name;
      const throughNamespace = translate(key);
      expect(throughNamespace, key).not.toBe(key);
      // A rename writes no copy. Whatever the product already said is what resolves now,
      // so the namespace value must be the same string the legacy table already renders.
      // The comparison ignores the slot markers on purpose: the flat table's own helper fills
      // {available} and the namespaced renderer fills {{available}}, and a string that reached
      // the screen with its braces showing was filling nothing at all. The words have to match;
      // the markers have to suit the renderer that is reading them.
      expect(slotsBlinded(throughNamespace), key).toBe(slotsBlinded(translate('commerce.wallet.a11y.' + name)));
      expect(slotsBlinded(throughNamespace), key).toBe(slotsBlinded(english[name]));
    }
  });
});

describe('no supported locale is left speaking English on the wallet', () => {
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === 'en') continue;

    it(`${locale} renders its own copy for every wallet screen-reader string`, async () => {
      await setI18nLocale(locale);
      try {
        for (const name of A11Y) {
          const key = 'commerce:wallet.a11y.' + name;
          const value = translate(key);
          expect(value, key).not.toBe(key);
          expect(value.trim().length, key).toBeGreaterThan(2);
          expect(value, key).not.toBe(english[name]);
        }
      } finally {
        await setI18nLocale('en');
      }
    });

    it(`${locale} keeps every value an interpolated wallet label fills in`, async () => {
      await setI18nLocale(locale);
      try {
        for (const name of A11Y) {
          const wanted = placeholders(english[name]);
          if (wanted.length === 0) continue;
          expect(placeholders(translate('commerce:wallet.a11y.' + name)), name).toEqual(wanted);
        }
      } finally {
        await setI18nLocale('en');
      }
    });
  }
});

describe('the label names the wallet the way the wallet names itself', () => {
  // Only languages that write a noun unchanged. In an inflecting language the same word
  // changes shape with its role in the sentence, so a substring comparison would report a
  // finding that is not one. Term agreement in those languages was checked by reading the
  // copy against the screen, not by this test.
  const NON_INFLECTING: SupportedLocale[] = ['ko', 'ja', 'zh'];
  const MENTIONS_WALLET = ['addMoneyToWallet', 'withdrawFromWallet', 'viewAllWalletActivity', 'togglesPrivacy'];

  for (const locale of NON_INFLECTING) {
    it(`${locale} uses the screen's own word for the wallet inside the label`, async () => {
      await setI18nLocale(locale);
      try {
        const noun = translate('commerce:wallet.title');
        expect(noun).not.toBe('commerce:wallet.title');
        expect(noun.trim().length).toBeGreaterThan(1);
        for (const name of MENTIONS_WALLET) {
          const label = translate('commerce:wallet.a11y.' + name);
          expect(label, name).not.toBe(name);
          expect(label, name).toContain(noun);
        }
      } finally {
        await setI18nLocale('en');
      }
    });
  }
});

describe('the wallet files read this copy from the namespace, not from the legacy table', () => {
  for (const rel of [
    'src/components/wallet/WalletActionRow.tsx',
    'src/components/wallet/WalletBalanceHero.tsx',
    'src/components/wallet/WalletActivitySection.tsx',
  ]) {
    it(`${rel} carries no legacy import at all`, () => {
      const source = read(rel);
      expect(source, rel).toContain("useAppTranslation('commerce')");
      expect(source, rel).toMatch(/\bt\('commerce:wallet\.a11y\./);
      expect(source, rel).not.toMatch(/\blegacyT\(/);
      expect(source, rel).not.toMatch(/from '\.[./]*i18n'/);
    });
  }

  it('leaves the strings the namespace does not hold marked rather than silent', () => {
    // Paragraph copy in the disclosure section is a longer-form translation job. It stays
    // visible as legacyT until that copy is written, instead of sitting as an unmarked
    // flat-table ask beside a hook bound as t, where it would resolve to nothing.
    const rel = 'src/components/wallet/WalletDisclosureSection.tsx';
    const source = read(rel);
    expect(source, rel).toContain("import { t as legacyT } from '../../i18n'");
    expect(source, rel).toMatch(/\blegacyT\('commerce\.wallet\./);
    expect(source, rel).toMatch(/\bt\('commerce:wallet\.a11y\./);
  });
});
