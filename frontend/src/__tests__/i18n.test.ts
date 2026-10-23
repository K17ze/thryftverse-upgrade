import { describe, expect, it } from 'vitest';
import { getI18nLocale, mapLanguageOptionToLocale, setI18nLocale, t } from '../i18n';
import { namespaceT, setI18nLocale as setActiveLanguage, t as runtimeT } from '../i18n/i18n';

describe('i18n helper', () => {
  it('returns english strings for known keys', () => {
    setI18nLocale('en');

    expect(t('tradeHub.header.title')).toBe('Trade Hub');
    expect(t('tradeHub.tab.coOwn')).toBe('Co-Own');
  });

  it('interpolates template parameters', () => {
    const text = t('tradeHub.activity.bid', {
      amount: 'GBP 12.50',
      referenceId: 'asset_42',
    });

    expect(text).toBe('Bid GBP 12.50 on asset_42');
  });

  it('interpolates auctions-specific templates', () => {
    const bidMinText = t('auctions.bid.error.mustBeAbove', {
      amount: 'GBP 55.00',
    });
    const sellerText = t('auctions.seller.by', {
      seller: 'mariefullery',
    });

    expect(bidMinText).toBe('Bid must be above GBP 55.00');
    expect(sellerText).toBe('by mariefullery');
  });

  it('returns static auctions labels', () => {
    expect(t('auctions.header.myAuctions')).toBe('My Auctions');
    expect(t('auctions.cta.placeBid')).toBe('Place Bid');
    expect(t('auctions.empty.noActive')).toBe('No active auctions yet');
  });

  it('returns syndicate templates and labels', () => {
    const complianceSummary = t('syndicate.compliance.summary', {
      country: 'GB',
      kyc: 'on',
      disclosure: 'accepted',
    });

    expect(complianceSummary).toBe('Country GB · KYC on · Disclosure accepted.');
    expect(t('syndicate.header.myCoOwn')).toBe('My Co-Own');
    expect(t('syndicate.asset.pricePerUnit', { price: '1.00 1ze' })).toBe('1.00 1ze / unit');
  });

  it('returns settings and checkout templates and labels', () => {
    expect(t('settings.header.title')).toBe('Settings');
    expect(t('settings.push.subtitle', { enabled: 4, total: 7 })).toBe('4/7 types enabled');
    expect(t('checkout.payment.policyScope', { scope: 'GB-only' })).toBe('Policy scope: GB-only');
    expect(t('checkout.a11y.paySecurely', { amount: 'GBP 12.50' })).toBe('Pay GBP 12.50');
  });

  it('maps settings language labels to supported locales', () => {
    expect(mapLanguageOptionToLocale('English (EN)')).toBe('en');
    expect(mapLanguageOptionToLocale('Spanish (ES)')).toBe('es');
    expect(mapLanguageOptionToLocale('French (FR)')).toBe('fr');
    expect(mapLanguageOptionToLocale('German (DE)')).toBe('de');
    expect(mapLanguageOptionToLocale('Unknown locale')).toBe('en');
  });

  it('allows switching active locale to non-english fallback dictionaries', () => {
    setI18nLocale('es');

    expect(getI18nLocale()).toBe('es');
    // This used to assert "Configuracion" - this table's own Spanish, typed without
    // its accent, while the settings namespace held "Ajustes", the word every
    // Settings screen built on the maintained catalogue already showed. A label the
    // app maintains in the reader's language is the one the flat table now uses, so
    // the two halves of the copy system say the same thing to the same person.
    expect(t('settings.header.title')).toBe('Ajustes');
    expect(t('checkout.section.delivery')).toBe('Entrega');

    setI18nLocale('fr');
    expect(t('checkout.section.payment')).toBe('Paiement');

    setI18nLocale('de');
    expect(t('checkout.header.title')).toBe('Kasse');

    setI18nLocale('es');
    // Now fully translated (was previously falling back to EN)
    expect(t('tradeHub.header.title')).toBe('Centro de Intercambio');
  });

  it('a language applied the way Settings applies it answers in both halves', async () => {
    // SettingsPreferencesContext applies a chosen language to the flat catalogue and
    // to the i18next runtime, in that order, because the two keep their own reader
    // state. Driving them the same way here is the only way to compare the two paths
    // honestly: setting one alone leaves the other on the previous language, which is
    // how a screen written against the flat table used to end up in Spanish next to a
    // screen written against the namespaces still in English.
    setI18nLocale('es');
    await setActiveLanguage('es');

    expect(t('settings.header.title')).toBe('Ajustes');
    expect(namespaceT('settings')('header.title')).toBe('Ajustes');
    expect(namespaceT('settings')('header.title')).toBe(t('settings.header.title'));

    // 'tradeHub.header.title' exists in the flat table and in no namespace, which is
    // the case ChatCommerceCard's useTranslation() depends on: the copy reaches
    // i18next's default namespace through the same assembly, so a component using the
    // hook and a module using the legacy function read one language.
    expect(t('tradeHub.header.title')).toBe('Centro de Intercambio');
    expect(runtimeT('tradeHub.header.title')).toBe('Centro de Intercambio');

    await setActiveLanguage('en');
    setI18nLocale('en');
  });

  it('tracks the active locale', () => {
    setI18nLocale('en');

    expect(getI18nLocale()).toBe('en');
  });
});
