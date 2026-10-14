import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { setI18nLocale, t } from '../i18n/i18n';

/**
 * The two copy systems in this app held the same strings twice.
 *
 * src/i18n/index.ts keeps a flat table whose key names already carry a namespace -
 * 'listing.create.brand' - and src/i18n/locales/*.json keep the same copy under the
 * namespace and key it names (listing / create.brand). Both resolve. They are not
 * the same text in every language: the flat table is written for three locales and
 * is English in the other ten, while the namespaced catalogue is written in all
 * thirteen.
 *
 * So t('listing.create.brand') and t('listing:create.brand') are the same lookup in
 * English and a different one everywhere else. This is the acceptance test for
 * moving a file from the first form to the second.
 */

// The legacy helper's parameter type is the union of the keys in the flat table, so
// the namespaced form has to be called through a widening. That widening is the type
// half of the same split the audit counts.
const translate = t as unknown as (key: string, params?: Record<string, unknown>) => string;

const FRONTEND = new URL('../../', import.meta.url);

const CONVERTED = [
  'src/components/listing/EditListingDetailsSection.tsx',
  'src/components/listing/EditListingShippingSection.tsx',
  'src/components/listing/EditListingFieldChrome.tsx',
  'src/components/listing/EditListingStates.tsx',
  'src/components/listing/EditListingStatusStrip.tsx',
  'src/screens/EditListingScreen.tsx',
  'src/hooks/listing/useEditListingData.ts',
  'src/hooks/listing/useEditListingMedia.ts',
];

describe('a translation written as namespace:key', () => {
  it('comes from the catalogue written in the language the user chose', async () => {
    await setI18nLocale('en');
    expect(translate('listing:create.brand')).toBe('Brand');
    expect(translate('listing:create.category')).toBe('Category');

    await setI18nLocale('de');
    expect(translate('listing:create.brand')).toBe('Marke');
    expect(translate('listing:create.category')).toBe('Kategorie');

    await setI18nLocale('ja');
    expect(translate('listing:create.brand')).toBe('ブランド');
    expect(translate('listing:create.category')).toBe('カテゴリー');

    await setI18nLocale('en');
  });

  it('is the difference between the copy that is translated and the copy that is not', async () => {
    // The same string reached through the flat table. It resolves - that is why
    // these files never looked broken - but this table has no Japanese.
    await setI18nLocale('ja');
    expect(t('listing.create.brand')).toBe('Brand');
    expect(translate('listing:create.brand')).toBe('ブランド');

    // German is written into the flat table for a small part of it, which is why
    // the defect is invisible in the locales it happens to cover.
    await setI18nLocale('de');
    expect(t('listing.create.brand')).toBe('Marke');
    expect(translate('listing:create.brand')).toBe('Marke');

    await setI18nLocale('en');
  });
});

const WALLET_FILE = 'src/components/wallet/WalletSubBalanceSection.tsx';

describe('the edit-listing files that were moved', () => {
  it('read their copy from the listing namespace and not from the flat table', () => {
    for (const rel of CONVERTED) {
      const source = readFileSync(fileURLToPath(new URL(rel, FRONTEND)), 'utf8');
      expect(source, rel).toContain('i18n/useAppTranslation');
      expect(source, rel).toContain("useAppTranslation('listing')");
      expect(source, rel).not.toMatch(/from '\.\.\/(\.\.\/)?i18n'/);
      expect(source, rel).not.toMatch(/\bt\('listing\./);
    }
  });
});

/**
 * The same move where the strings are amounts of money, which is the place a wrong
 * language hurts most. WalletSubBalanceSection's six balance labels asked the flat
 * table, so in Japanese a person sees "Reserved for orders" over their own balance
 * while the app already holds 注文用に予約済み in the commerce catalogue.
 */
describe('the wallet balance labels', () => {
  it('come from the catalogue that is translated, not the half that is English', async () => {
    await setI18nLocale('ja');

    // What the file used to ask. It resolves - and resolves to English.
    expect(t('commerce.wallet.withdrawable')).toBe('Withdrawable');
    expect(t('commerce.wallet.reservedForOrders')).toBe('Reserved for orders');

    // The same wording, asked where it is maintained in thirteen languages.
    expect(translate('commerce:wallet.withdrawable')).toBe('出金可能');
    expect(translate('commerce:wallet.reservedForOrders')).toBe('注文用に予約済み');

    await setI18nLocale('de');
    expect(translate('commerce:wallet.withdrawable')).toBe('Abhebbar');
    expect(translate('commerce:wallet.reservedForOrders')).toBe('Für Bestellungen reserviert');
  });

  it('is written against the commerce namespace and not the flat table', () => {
    const source = readFileSync(fileURLToPath(new URL(WALLET_FILE, FRONTEND)), 'utf8');
    expect(source).toContain('i18n/useAppTranslation');
    expect(source).toContain("useAppTranslation('commerce')");
    expect(source).not.toMatch(/from '\.\.\/i18n'/);
    expect(source).not.toMatch(/\bt\('commerce\./);
  });
});
