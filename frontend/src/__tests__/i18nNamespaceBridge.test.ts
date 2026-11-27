import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { setI18nLocale, t } from '../i18n/i18n';
import { setI18nLocale as setCatalogueLocale, t as catalogueT } from '../i18n';

/**
 * The two copy systems in this app held the same strings twice.
 *
 * src/i18n/index.ts keeps a flat table whose key names already carry a namespace -
 * 'listing.create.brand' - and src/i18n/locales/*.json keep the same copy under the
 * namespace and key it names (listing / create.brand). Both resolve. They were not
 * written to the same depth: the flat table was written for three locales and is
 * English in the other ten, while the namespaced catalogue is written in all
 * thirteen - and in the other direction, a handful of strings were written in three
 * languages only in the flat table.
 *
 * A reader should not find out which half of the system a file happened to be
 * written against. t('listing.create.brand') and t('listing:create.brand') are now
 * the same lookup in every language this app ships: the copy held in the reader's
 * language is used, whichever table wrote it, and a translation genuinely written in
 * that language is never overwritten. That completion is built once, where the
 * resources are assembled (src/i18n/index.ts, src/i18n/i18n.ts). This file is the
 * acceptance test for it, and for moving a file from the first form to the second.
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
  // The Sell tab, which is the same listing vocabulary arriving from the other
  // side of the counter. Twelve of these files used to bind a namespace *and*
  // read the flat table, so the copy they asked for could only ever be answered
  // in English — `maintainedCopyInLanguage` borrows from the catalogue, and the
  // catalogue had no `listing.create.*` entries to borrow.
  'src/screens/SellScreen.tsx',
  'src/components/sell/SellMediaSection.tsx',
  'src/components/sell/SellFieldChrome.tsx',
  'src/components/sell/SellDetailsSection.tsx',
  'src/components/sell/SellTitleSection.tsx',
  'src/components/sell/SellDescriptionSection.tsx',
  'src/components/sell/SellShippingSection.tsx',
  'src/components/sell/ShippingPickerSheet.tsx',
  'src/components/sell/SellEnhanceSection.tsx',
  'src/components/sell/SellQuickActionsRow.tsx',
  'src/components/sell/SellAssistSection.tsx',
  'src/components/sell/SellPricingSection.tsx',
  'src/components/sell/AuctionFieldsSection.tsx',
  'src/components/sell/SellCoOwnAuthSection.tsx',
  'src/components/sell/SellCoOwnFieldsSection.tsx',
  'src/hooks/sell/useListingPublishPipeline.ts',
  'src/hooks/sell/useSellScreenActions.ts',
  // The publish-success surface. Its copy lived in the flat table under two
  // families at once (`listing.success.*` and `listingSuccess.*`) — 58 keys, one
  // of them with no consumer at all — while the same file already bound the
  // `listing` and `inventory` namespaces for the verbs it shared with the manage
  // and inventory surfaces. One owner now: `listing.publish.*`.
  'src/screens/ListingSuccessScreen.tsx',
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

  it('answers the flat-table ask in the reader’s language too', async () => {
    // This case used to assert the opposite: that t('listing.create.brand') in
    // Japanese returned "Brand" while t('listing:create.brand') returned ブランド,
    // because the flat table has no Japanese of its own. That gap is closed at
    // src/i18n/index.ts - a key the flat table answers in English while the
    // namespace named in its own name holds the reader's language now takes the
    // reader's language. What this file exists to prove has not changed: the
    // namespaced form is the maintained one, and a file still written against the
    // flat table is no longer serving a different product to the same reader.
    await setI18nLocale('ja');
    expect(translate('listing:create.brand')).toBe('ブランド');
    expect(t('listing.create.brand')).toBe('ブランド');
    expect(translate('listing:create.category')).toBe('カテゴリー');
    expect(t('listing.create.category')).toBe('カテゴリー');

    // Where both halves were written in the same language, nothing moved.
    await setI18nLocale('de');
    expect(t('listing.create.brand')).toBe('Marke');
    expect(translate('listing:create.brand')).toBe('Marke');

    await setI18nLocale('en');
  });
});

const WALLET_FILE = 'src/components/wallet/WalletSubBalanceSection.tsx';

describe('the listing files that were moved — editing a listing and creating one', () => {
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
  it('come from the catalogue that is translated, on both paths', async () => {
    await setI18nLocale('ja');

    // The namespaced ask, which is where this copy is maintained in thirteen
    // languages.
    expect(translate('commerce:wallet.withdrawable')).toBe('出金可能');
    expect(translate('commerce:wallet.reservedForOrders')).toBe('注文用に予約済み');

    // And the flat-table ask the file used to make. It used to resolve to English -
    // "Withdrawable" over a Japanese reader's own balance - which is what this case
    // was written to record. The completion in src/i18n/index.ts is the fix; the
    // migration of the file is still what removes the second path for good.
    expect(t('commerce.wallet.withdrawable')).toBe('出金可能');
    expect(t('commerce.wallet.reservedForOrders')).toBe('注文用に予約済み');

    await setI18nLocale('de');
    expect(translate('commerce:wallet.withdrawable')).toBe('Abhebbar');
    expect(translate('commerce:wallet.reservedForOrders')).toBe('Für Bestellungen reserviert');
  });

  it('takes the maintained wording where the two catalogues disagree in the same language', async () => {
    // 'commerce.wallet.withdrawAmount' is written in German by both halves of the
    // system, and they do not say the same thing: the flat patch says
    // "Abhebebetrag", the commerce namespace says "Auszahlungsbetrag". The same
    // shape appears on 64 keys in Spanish, 73 in French and 66 in German, and every
    // sampled pair is the flat patch missing its diacritics or inventing a shorter
    // word - "Iniciar sesion" against "Iniciar sesión", "Methode de paiement"
    // against "Moyen de paiement". The maintained copy wins, on both paths.
    await setI18nLocale('de');
    expect(translate('commerce:wallet.withdrawAmount')).toBe('Auszahlungsbetrag');
    expect(t('commerce.wallet.withdrawAmount')).toBe('Auszahlungsbetrag');

    await setI18nLocale('en');
    expect(t('commerce.wallet.withdrawAmount')).toBe('Withdrawal amount');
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
  { rel: 'src/components/listing/EditListingDescriptionSection.tsx', ns: 'listing' },
];

/**
 * WalletActivitySection was in that list until this round. It left it when its one
 * remaining flat-table ask - commerce.wallet.a11y.viewAllActivity - was given the copy
 * that namespace now holds. That is what ending a mid-migration actually takes: the
 * translation, not the rename. The rename is what makes the missing translation visible.
 *
 * useEditListingSave.ts is in it for the same reason: the file now imports no legacy
 * helper and every ask in it is namespaced, so there is nothing left in it to finish.
 * Left in the list above, it would read as a file with work still owed to it.
 */
const LEFT_MID_MIGRATION = [
  { rel: 'src/components/wallet/WalletActivitySection.tsx', ask: 'commerce:wallet.a11y.' },
  { rel: 'src/hooks/listing/useEditListingSave.ts', ask: 'listing:edit.' },
];

/**
 * The same split seen from the side that was not fixed before, because it looked
 * fine from here.
 *
 * t('messaging:conversation.messageDeleted') resolves in every language. In Spanish
 * it resolves to "This message was deleted", because localeResources fills a key a
 * locale has not translated with the English value, and i18next asks namespaces
 * before languages (its Translator.resolve walks namespaces outer, the language
 * hierarchy inner), so the English value it found is a valid lookup and nothing
 * else is consulted. Meanwhile src/i18n/index.ts - the half of the system that was
 * written for three locales - has held 'Este mensaje fue eliminado' in Spanish,
 * 'Ce message a été supprimé' in French and 'Diese Nachricht wurde gelöscht' in
 * German the whole time, unreachable from the key the chat screen asks.
 *
 * Seventeen of those were the copy a reader was being shown in English while the
 * app already had their language: the deleted-message tombstone, its "you deleted"
 * variant, 'edited' / 'editMessage', and the listing subcategory labels, in three
 * languages. They are completed where the resources are built - src/i18n/i18n.ts -
 * and only where a namespace's value for a locale is the inherited English: a
 * translation genuinely written in that language is left exactly as written, which
 * is why 'Message…' in the French composer is still the namespace's own ellipsis
 * and not the flat patch's three full stops.
 */
describe('the strings only the flat table has in a reader’s language', () => {
  it('reaches the reader who was being served English', async () => {
    await setI18nLocale('es');
    expect(translate('messaging:conversation.messageDeleted')).toBe('Este mensaje fue eliminado');
    expect(translate('messaging:conversation.youDeletedMessage')).toBe('Eliminaste este mensaje');

    await setI18nLocale('fr');
    expect(translate('messaging:conversation.editMessage')).toBe('Modifier le message');

    await setI18nLocale('de');
    expect(translate('messaging:conversation.messageDeleted')).toBe('Diese Nachricht wurde gelöscht');

    await setI18nLocale('en');
  });

  it('does not overwrite a translation this app already wrote in that language', async () => {
    // The flat French patch holds 'messaging.compose.placeholder' as "Message..."
    // with three full stops; the messaging namespace holds the typographic ellipsis.
    // The gap-fill sees a value that is not the English one and leaves it alone.
    await setI18nLocale('fr');
    expect(translate('messaging:compose.placeholder')).toBe('Message…');

    await setI18nLocale('en');
  });

  it('leaves English where no part of the system has the reader’s language', async () => {
    // 'offers.action.decline' has no Japanese anywhere - not in the flat table, not
    // in the offers namespace, in none of the thirteen locale files. Inventing one
    // here would be the same lie as inventing a translation, so the answer stays
    // English and stays honest. The label beside it is the opposite case, and it
    // changed while this test was watching: ja.json now holds withdraw, so a
    // Japanese reader is served Japanese rather than the flat table's English.
    await setI18nLocale('ja');
    expect(translate('offers:action.decline')).toBe('Decline');
    expect(translate('offers:action.withdraw')).toBe('出金');

    await setI18nLocale('en');
    expect(translate('offers:action.decline')).toBe('Decline');
  });
});
/**
 * The half the unmigrated files read.
 *
 * `t` imported above from src/i18n/i18n.ts is the i18next-backed one. The files the
 * audit reports as legacy-catalogue-only call the function in src/i18n/index.ts,
 * which answers from its own reader state and its own table. Measured on the same
 * pair of catalogues, in the opposite direction from the case above: 2,228 to 2,334
 * keys per locale sit in that table as English while the namespace named by their
 * own key holds the reader's language. A Japanese reader of the listing editor and
 * the wallet balance sections was shown "Brand", "Withdrawal amount" and "Reserved
 * for orders" where ブランド, 出金額 and 注文用に予約済み were already in the app.
 *
 * The completion is in how that table is built, not in the call sites, because the
 * point of it is that no file has to know which half it is standing in.
 */
describe('the flat table the unmigrated files read', () => {
  it('answers in the language the reader chose', () => {
    setCatalogueLocale('ja');
    expect(catalogueT('listing.create.brand')).toBe('ブランド');
    expect(catalogueT('commerce.wallet.withdrawAmount')).toBe('出金額');
    expect(catalogueT('commerce.wallet.reservedForOrders')).toBe('注文用に予約済み');

    // 'offers.action.withdraw' is in the reader's language now: ja.json holds it.
    // The bridge serves that instead of the flat table's English. 'offers.action.decline'
    // is still English in every part of the system, so that one stays English.
    expect(catalogueT('offers.action.withdraw')).toBe('出金');
    expect(catalogueT('offers.action.decline')).toBe('Decline');

    // Where the flat table was written in the reader's language, it is still used.
    setCatalogueLocale('de');
    expect(catalogueT('listing.create.brand')).toBe('Marke');

    setCatalogueLocale('en');
    expect(catalogueT('listing.create.brand')).toBe('Brand');
  });

  it('moves with the i18next runtime when a language is chosen', async () => {
    // SettingsPreferencesContext applies a chosen language to both halves, in that
    // order: the table first because it is synchronous, then the runtime whose
    // language change re-renders the namespaced screens. A file still reading the
    // flat table and a file reading the namespace then show the same language.
    setCatalogueLocale('de');
    await setI18nLocale('de');
    expect(catalogueT('messaging.conversation.messageDeleted')).toBe(
      'Diese Nachricht wurde gelöscht',
    );
    expect(t('messaging.conversation.messageDeleted')).toBe('Diese Nachricht wurde gelöscht');
    expect(translate('messaging:conversation.messageDeleted')).toBe('Diese Nachricht wurde gelöscht');

    await setI18nLocale('en');
    setCatalogueLocale('en');
  });
});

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
    for (const { rel, ask } of LEFT_MID_MIGRATION) {
      const source = readFileSync(fileURLToPath(new URL(rel, FRONTEND)), 'utf8');
      expect(source, rel).not.toMatch(/\blegacyT\(/);
      expect(source, rel).not.toMatch(/from '\.[./]*i18n'/);
      expect(source, rel).toMatch(new RegExp("\\bt\\('" + ask.replaceAll('.', '\\.')));
    }
  });
});

/**
 * The strings utils/chatActivityLine.ts words a chat header from.
 *
 * The resolver takes the surface's translate function and names its namespace on every key it
 * asks for - `messaging:conversation.lastActive`, `groups:members.totalCount` - because the
 * member count is one claim this app already words correctly in
 * screens/GroupMembersScreen.tsx, and a chat header has no business wording the same count a
 * different way. Here the ask goes through the real i18next runtime rather than a mock: copy
 * authored into a locale file has to reach a reader through the system that actually serves
 * them, and a plural family has to be selected by their grammar.
 */
describe('the strings a chat header states about the people in it', () => {
  const catalogue = (lng: string) =>
    JSON.parse(readFileSync(fileURLToPath(new URL(`src/i18n/locales/${lng}.json`, FRONTEND)), 'utf8'));

  it('are held in the language the reader chose, across the namespaces a resolver addresses', async () => {
    for (const lng of ['en', 'es', 'de', 'ar', 'ja', 'ru'] as const) {
      await setI18nLocale(lng);
      const held = catalogue(lng);
      expect(translate('messaging:common.thryftUser'), lng).toBe(held.messaging.common.thryftUser);
      expect(translate('messaging:common.untitledGroup'), lng).toBe(held.messaging.common.untitledGroup);
      expect(translate('messaging:conversation.lastActive', { time: '12m' }), lng).toBe(
        held.messaging.conversation.lastActive.replace('{{time}}', '12m'),
      );
      // The activity line asks for these two as well, and they were already written in every
      // language this app ships.
      expect(translate('messaging:conversation.onlineNow'), lng).toBe(held.messaging.conversation.onlineNow);
      expect(translate('messaging:conversation.typingIndicator'), lng).toBe(
        held.messaging.conversation.typingIndicator,
      );
    }

    // The header no longer reaches for any of the flat table's chat labels, and the neutral
    // label it used to fall back to is not drawn anywhere.
    await setI18nLocale('en');
    const source = readFileSync(fileURLToPath(new URL('src/hooks/chat/useChatHeaderData.ts', FRONTEND)), 'utf8');
    expect(source).not.toMatch(/marketplaceChatLabel|groupChatLabel|chat\.presence\./);
    expect(source).toContain('describeChatActivityLine');
  });

  it('selects the plural form the reader’s grammar has a word for', async () => {
    await setI18nLocale('en');
    // One is not the other. The single string this surface used to read said "1 members".
    expect(translate('groups:members.totalCount', { count: 1 })).toBe('1 member');
    expect(translate('groups:members.totalCount', { count: 4 })).toBe('4 members');

    await setI18nLocale('ar');
    // Two has its own word in Arabic and seven another; neither is reachable by joining a number
    // onto a noun.
    expect(translate('groups:members.totalCount', { count: 2 })).toBe('عضوان');
    expect(translate('groups:members.totalCount', { count: 7 })).toBe('7 أعضاء');

    await setI18nLocale('ru');
    expect(translate('groups:members.totalCount', { count: 1 })).toBe('1 участник');
    expect(translate('groups:members.totalCount', { count: 3 })).toBe('3 участника');
    expect(translate('groups:members.totalCount', { count: 5 })).toBe('5 участников');

    await setI18nLocale('ja');
    // A language with one form gets one form, in the order that language puts it.
    expect(translate('groups:members.totalCount', { count: 4 })).toBe('メンバー4人');

    await setI18nLocale('en');
  });
});
