/**
 * i18nWalletAttentionCopy.test.ts
 *
 * The wallet describes each incoming position separately beside the spendable balance.
 * It is the most consequential sentence on a money screen - it is the one that tells a person
 * their money is not yet theirs - and until this round it existed in one language only, in
 * the flat table, reached from a plain module that no translation hook can be put inside.
 *
 * Two separate defects are held here, and both are testable:
 *
 *   1. the copy had no translation, so a Japanese user with a pending deposit read English;
 *   2. a view model that captures a translator at module scope evaluates it when the module
 *      is first imported, which is not when the sentence is shown, so changing the language in
 *      Settings would not change the sentence until the app restarted.
 *
 * The second is why `namespaceT` is called inside the function and why this test switches
 * language and reads the sentence again.
 *
 * @see docs/flagship-elevation/IMPLEMENTATION-LOG.md
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { formatWalletBalance, getWalletPendingBalanceRows } from '../components/wallet/walletViewModels';
import { namespaceT, setI18nLocale, t } from '../i18n/i18n';
import { t as legacyT } from '../i18n';
import type { SupportedLocale } from '../i18n/index';

const translate = t as unknown as (key: string, params?: Record<string, unknown>) => string;

const FRONTEND = new URL('../../', import.meta.url);
const CODES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];
const KEYS = ['depositPending', 'proceedsUnsettled'] as const;

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, FRONTEND)), 'utf8');

function catalogue(locale: SupportedLocale) {
  const doc = JSON.parse(read(`src/i18n/locales/${locale}.json`));
  return doc.commerce.wallet as Record<string, string>;
}

const placeholders = (value: string) =>
  [...value.matchAll(/\{\{?([A-Za-z0-9_]+)\}\}?/g)].map((match) => match[1]).sort();

const slotsBlinded = (value: string) => value.replace(/\{\{?[A-Za-z0-9_]+\}\}?/g, '\u00a7');

const fillSlot = (value: string, name: string, replacement: string) =>
  value.replace(new RegExp('\\{\\{?' + name + '\\}\\}?', 'g'), replacement);

const balanceWith = (pendingDeposit: number, unsettledSaleProceeds: number) =>
  ({ pendingDeposit, unsettledSaleProceeds }) as Parameters<typeof getWalletPendingBalanceRows>[0];

describe('the wallet attention titles are written in every language the app ships', () => {
  it('holds both strings in all thirteen catalogues, at the key the code asks for', async () => {
    for (const locale of CODES) {
      const wallet = await catalogue(locale);
      for (const key of KEYS) {
        expect(wallet[key], `${locale} is missing commerce.wallet.${key}`).toBeTypeOf('string');
      }
    }
  });

  it('carries exactly one amount slot in every language, because the sentence is about an amount', async () => {
    for (const locale of CODES) {
      const wallet = await catalogue(locale);
      for (const key of KEYS) {
        expect(placeholders(wallet[key]), `${locale}.${key} slots`).toEqual(['amount']);
      }
    }
  });

  it('is not the key, and not English wearing another language', async () => {
    const english = await catalogue('en');
    for (const locale of CODES.filter((code) => code !== 'en')) {
      const wallet = await catalogue(locale);
      for (const key of KEYS) {
        expect(wallet[key]).not.toBe(`commerce.wallet.${key}`);
        expect(wallet[key].length).toBeGreaterThan(2);
        expect(wallet[key]).not.toBe(english[key]);
      }
    }
  });

  it('says the same English sentence the flat table said, because a move must not reword the product', () => {
    const english = catalogue('en');
    for (const key of KEYS) {
      const amount = '7.00';
      // The sentence as the flat table's own helper renders it today.
      const legacy = legacyT(`commerce.wallet.${key}` as Parameters<typeof legacyT>[0], { amount });
      // The same sentence through the path the code now uses.
      const namespaced = translate(`commerce:wallet.${key}`, { amount });
      expect(namespaced, `the namespaced lookup of ${key} differs from what the product already said`).toBe(legacy);
      // And the catalogue holds the flat table's sentence with the slot written the way the
      // namespaced renderer fills it. Copy that moved here keeping the flat table's single-brace
      // syntax reached the screen with its braces showing.
      const legacyTemplate = legacyT(`commerce.wallet.${key}` as Parameters<typeof legacyT>[0]);
      expect(english[key], `en.json ${key} does not carry the slot the renderer can fill`).toContain('{{amount}}');
      expect(slotsBlinded(english[key]), `en.json reworded ${key}`).toBe(slotsBlinded(legacyTemplate));
    }
  });
});

describe('the view model resolves copy when the sentence is built, not when the module loads', () => {
  it('builds both status rows in the active locale', async () => {
    const amount = (value: number) => formatWalletBalance(value);
    try {
      await setI18nLocale('en');
      const english = getWalletPendingBalanceRows(balanceWith(12.5, 4));
      const en = await catalogue('en');
      expect(english.map((row) => row.key)).toEqual(['deposit', 'proceeds']);
      expect(english[0].accessibilityLabel).toBe(fillSlot(en.depositPending, 'amount', amount(12.5)));
      expect(english[1].accessibilityLabel).toBe(`${fillSlot(en.proceedsUnsettled, 'amount', amount(4))} · ${translate('coown:hub.title')}`);

      await setI18nLocale('ja');
      const japanese = getWalletPendingBalanceRows(balanceWith(12.5, 4));
      const wallet = await catalogue('ja');
      expect(japanese[0].label).toBe(wallet.pendingDeposit);
      expect(japanese[0].accessibilityLabel).toBe(fillSlot(wallet.depositPending, 'amount', amount(12.5)));
      expect(japanese[1].accessibilityLabel).toBe(`${fillSlot(wallet.proceedsUnsettled, 'amount', amount(4))} · ${translate('coown:hub.title')}`);
      expect(japanese).not.toEqual(english);
    } finally {
      await setI18nLocale('en');
    }
  });

  it('shows only positions with funds and identifies proceeds as Co-Own', async () => {
    try {
      await setI18nLocale('de');
      const depositOnly = getWalletPendingBalanceRows(balanceWith(3, 0));
      const proceedsOnly = getWalletPendingBalanceRows(balanceWith(0, 7));
      const wallet = await catalogue('de');
      expect(depositOnly).toEqual([{
        key: 'deposit',
        label: wallet.pendingDeposit,
        amount: formatWalletBalance(3),
        accessibilityLabel: fillSlot(wallet.depositPending, 'amount', formatWalletBalance(3)),
      }]);
      expect(proceedsOnly).toHaveLength(1);
      expect(proceedsOnly[0].label).toBe(`${wallet.unsettledSaleProceeds} · ${translate('coown:hub.title')}`);
      expect(getWalletPendingBalanceRows(balanceWith(0, 0))).toEqual([]);
    } finally {
      await setI18nLocale('en');
    }
  });

  it('preserves a positive pending position below the display precision of the hero', async () => {
    await setI18nLocale('en');
    expect(getWalletPendingBalanceRows(balanceWith(0.000001, 0))[0].amount).toBe('0.000001');
  });

  it('namespaceT answers in the language the app is in, at the moment it is called', async () => {
    const english = namespaceT('commerce');
    expect(english('wallet.depositPending', { amount: '3.00' })).toContain('deposit pending');

    try {
      await setI18nLocale('ko');
      const korean = namespaceT('commerce');
      const wallet = await catalogue('ko');
      expect(korean('wallet.proceedsUnsettled', { amount: '7.00' })).toBe(fillSlot(wallet.proceedsUnsettled, 'amount', '7.00'));
    } finally {
      await setI18nLocale('en');
    }
  });
});

describe('copy that reaches a component through a namespace interpolates its slots', () => {
  // The catalogues are rendered by i18next, whose markers are {{value}}. 1,845 strings in the
  // thirteen catalogues are written that way. 243 of them - across Home, Search, Settings,
  // Profile and the wallet - were written with the flat table's single-brace style instead,
  // which only the flat table's own helper substitutes, so on screen they showed their own
  // placeholders: a Home badge read "{count} new", a profile header read "{name}'s profile",
  // Settings read "{count} failed", the wallet read "{amount} 1ZE deposit pending".
  // Copy that moves has to arrive in the syntax the renderer reads.

  const leafStrings = (doc: unknown, path = ''): Array<[string, string]> => {
    const out: Array<[string, string]> = [];
    for (const [key, value] of Object.entries(doc as Record<string, unknown>)) {
      const at = path ? path + '.' + key : key;
      if (value !== null && typeof value === 'object') out.push(...leafStrings(value, at));
      else if (typeof value === 'string') out.push([at, value]);
    }
    return out;
  };

  for (const locale of CODES) {
    it(`${locale}'s catalogue holds no slot the renderer cannot fill`, () => {
      const offenders = leafStrings(JSON.parse(read(`src/i18n/locales/${locale}.json`)))
        .filter(([, value]) => /(^|[^{])\{[A-Za-z0-9_]+\}(?!\})/.test(value))
        .map(([key]) => key);
      expect(offenders, `${locale} has single-brace slots the namespaced renderer cannot fill`).toEqual([]);
    });
  }

  it('fills the wallet money strings in every language, with the values in them', async () => {
    for (const locale of CODES) {
      try {
        await setI18nLocale(locale);
        const value = translate('commerce:wallet.depositPending', { amount: '3.00' });
        expect(value).not.toContain('{');
        expect(value).toContain('3.00');
        const earnings = translate('commerce:wallet.a11y.sellerEarnings', { available: '120.00', pending: '12.00' });
        expect(earnings).not.toContain('{');
        expect(earnings).toContain('120.00');
        expect(earnings).toContain('12.00');
      } finally {
        await setI18nLocale('en');
      }
    }
  });

  it('fills the Home and Search strings that were written the other way', async () => {
    try {
      await setI18nLocale('en');
      const badge = translate('home:newListings.badgeNew', { count: 4 });
      expect(badge).not.toContain('{');
      expect(badge).toContain('4');
      const profile = translate('profile:userProfile', { name: 'Rae' });
      expect(profile).not.toContain('{');
      expect(profile).toContain('Rae');
    } finally {
      await setI18nLocale('en');
    }
  });
});

describe('the files that show these states reach the maintained catalogues', () => {
  it('the wallet view model reads the commerce catalogue and not the flat table', () => {
    const src = read('src/components/wallet/walletViewModels.ts');
    expect(src).toContain("namespaceT('commerce')");
    expect(src).toContain("t('commerce:wallet.depositPending'");
    expect(src).toContain("t('commerce:wallet.proceedsUnsettled'");
    expect(src).not.toMatch(/\bt\('commerce\.wallet\./);
    expect(src).not.toMatch(/import \{[^}]*\bt\b[^}]*\}\s*from\s*'\.\.\/\.\.\/i18n'/);
  });

  it('the wallet loading, error and empty screens translate through the namespaces they own', async () => {
    const src = await read('src/components/wallet/WalletStates.tsx');
    expect(src).toContain("useAppTranslation('commerce')");
    for (const key of [
      'commerce:wallet.title',
      'commerce:wallet.noBalanceYet',
      'commerce:wallet.addMoneyToStart',
      'commerce:wallet.addMoney',
      'common:buttons.retry',
    ]) {
      expect(src, `WalletStates no longer asks ${key}`).toContain(`t('${key}')`);
    }
    expect(src).not.toMatch(/from '\.\.\/\.\.\/i18n'/);
    expect(src).not.toContain('legacyT(');
  });

  it('the retry the wallet offers is the retry the rest of the app offers, in thirteen languages', () => {
    for (const locale of CODES) {
      const doc = JSON.parse(read(`src/i18n/locales/${locale}.json`));
      const retry = doc.common?.buttons?.retry;
      expect(retry, `${locale} has no shared retry label for the wallet to use`).toBeTypeOf('string');
      expect(retry).not.toBe('buttons.retry');
    }
  });

  it('a plain module reaches namespaceT from the runtime module, and the catalogue no longer forwards it', async () => {
    // This view model cannot hold a translation hook, so it imports the bound
    // translator directly - which is what the case above proves still answers in the
    // language the app is in, at the moment the sentence is built.
    //
    // It used to be able to get namespaceT from src/i18n/index.ts, because that file
    // re-exported the runtime. That is also what made the two halves of the copy
    // system import each other, and src/i18n/i18n.ts assembles its i18next resources
    // the first time it is loaded: with a cycle between them, the resources are
    // assembled from whatever the catalogue had assigned by then. The runtime is
    // imported directly now, and the flat catalogue does not forward it.
    const viewModel = await read('src/components/wallet/walletViewModels.ts');
    expect(viewModel).toMatch(/import \{ namespaceT \} from '\.\.\/\.\.\/i18n\/i18n';/);

    const catalogue = await read('src/i18n/index.ts');
    expect(catalogue).not.toMatch(/\} from '\.\/i18n';/);
  });
});
