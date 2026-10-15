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

/**
 * Files part-way through the move. The copy the maintained catalogues hold is read
 * through the namespace; the copy no catalogue holds is read through the flat-table
 * helper imported under a name that says what it is. A file mid-migration should be
 * finishable by someone who finds it later, and every remaining flat-table call has
 * to be visible as one.
 */
const MID_MIGRATION = [
  { rel: 'src/hooks/listing/useEditListingSave.ts', ns: 'listing' },
  { rel: 'src/components/listing/EditListingDescriptionSection.tsx', ns: 'listing' },
];

/**
 * WalletActivitySection was in that list until this round. It left it when its one
 * remaining flat-table ask - commerce.wallet.a11y.viewAllActivity - was given the copy
 * that namespace now holds. That is what ending a mid-migration actually takes: the
 * translation, not the rename. The rename is what makes the missing translation visible.
 */
const LEFT_MID_MIGRATION = ['src/components/wallet/WalletActivitySection.tsx'];

describe('files part-way onto the maintained catalogues', () => {
  it('marks every call still reading the flat table', () => {
    for (const { rel, ns } of MID_MIGRATION) {
      const source = readFileSync(fileURLToPath(new URL(rel, FRONTEND)), 'utf8');
      expect(source, rel).toContain("useAppTranslation('" + ns + "')");
      expect(source, rel).toContain('import { t as legacyT }');
      // No unmarked flat-table ask is left: an ask of that form through the hook would
      // not resolve at all, and the compile-time checked form would be the wrong one.
      expect(source, rel).not.toMatch(new RegExp("\\bt\\('" + ns + '\\.'));
      expect(source, rel).toMatch(/\blegacyT\('[a-zA-Z0-9_]+\./);
      // And the converted form is the namespaced one.
      expect(source, rel).toMatch(new RegExp("\\bt\\('" + ns + ':'));
    }
  });

  it('leaves the class only when the copy it was waiting for exists', () => {
    for (const rel of LEFT_MID_MIGRATION) {
      const source = readFileSync(fileURLToPath(new URL(rel, FRONTEND)), 'utf8');
      expect(source, rel).not.toMatch(/\blegacyT\(/);
      expect(source, rel).not.toMatch(/from '\.[./]*i18n'/);
      expect(source, rel).toMatch(/\bt\('commerce:wallet\.a11y\./);
    }
  });
});
