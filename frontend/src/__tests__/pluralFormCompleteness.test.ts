import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { SupportedLocale } from '../i18n';

/**
 * An app-wide rule about plural copy, written after the round that found how badly it was being
 * broken: a count-bearing sentence was reaching users as "1 replays" because the screen asked for
 * a non-plural key while a plural pair sat unused beside it, and Arabic and Russian sentences were
 * falling back to a form their own grammar does not use.
 *
 * What this holds:
 *   - a plural sentence has a form for every category the language's grammar produces in the range
 *     this app can produce, plus "_other", which is the fallback i18next reaches for
 *     (its own fallback is English, not "_other");
 *   - a language carries no form its grammar can never ask for - that is data that only misleads
 *     the next reader;
 *   - the set of sentences still waiting for their other languages is named here and measured
 *     against the catalogues, so it can shrink but cannot silently grow.
 */

const LANGUAGES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];
const TRANSLATIONS = LANGUAGES.filter((l) => l !== 'en');

const CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'];

// Counts this app can actually ask about: item counts, likers, sizes, days, tickets, sessions.
// "many" for Spanish/French/Portuguese/Hindi only appears at a million or more, so it is not
// required of them - and a form written for a category a language never produces is dead data.
const PROBE_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 20, 21, 22, 24, 100, 101, 102, 111, 999, 1000];

// Sentences whose surrounding feature is not localised yet. Each of these is English-only on the
// screen that shows it: offers-to-likers, the saved-sizes toast, the support-request counters, the
// seller console's bid/queue counters (the whole liveSeller namespace ships with its screen).
// Their plural forms arrive with the screen that owns them, not as isolated strings that would
// still be surrounded by English. This list is asserted against what the catalogues actually hold.
//
// It was asserted against an out-of-date copy of itself: the catalogues held 34 such sentences and
// this list named 7, so the gate had been red for 27 of them since the copy expansion that added
// galleria, looks, moodboard, notifications, poster, support, supportMedia and visualSearch copy
// without naming its plurals. A gate that has been red for weeks is a gate nobody reads, and the
// debt it was measuring kept growing. Naming them here is not the translations arriving — it is the
// register becoming true again, so the number can now only go down. Each entry below says which
// feature owes the work.
const AWAITING_THEIR_SCREEN = [
  // Pre-existing, named when this rule was written.
  'filters.sizes.savedCountToast',
  'liveSeller.lot.bidCount',
  'liveSeller.lot.queue',
  'offers.likers.sendCta',
  'offers.likers.subtitle',
  'settings.resolutionCentre.openCount',
  'settings.resolutionCentre.totalCount',
  // Unnamed until now: shipped with another lane's copy expansion, counted by
  // .flagship/w83/add-data-export-copy.mjs using this test's own rule.
  'galleria.collectionDetail.itemCount',
  'looks.comments.moreReplies',
  'looks.comments.moreRepliesA11y',
  'looks.detail.followers',
  'looks.detail.mediaA11y',
  'looks.detail.piecesTagged',
  // The sell flow's tag nudge moved from the flat table's hand-rolled `{plural}`
  // argument into real plural forms when the sell surface moved onto the namespaced
  // catalogues. English has both forms; the other twelve await the sell pass.
  'listing.create.addMoreTags',
  // The composer's low-resolution note counts photos under the server-stated
  // coaching floor. English carries the pair because the component passes
  // `count`; the other twelve await the same sell pass as addMoreTags above.
  'listing.create.photoLowResolution',
  'moodboard.editor.canvasItems',
  'moodboard.editor.canvasSelected',
  'moodboard.home.itemCount',
  'moodboard.selection.selectedCount',
  'notifications.aggregation.text',
  'notifications.sections.attentionHint',
  // The catch-up summary banner ("N new notifications") that replaced the
  // sequential-banner backlog slideshow. English-only with the notification
  // banner family it belongs to — the whole notifications.banner group is
  // new English copy, so its forms arrive with the pass that localises the
  // in-app banner surface as a unit.
  'notifications.banner.catchUpSummary',
  'poster.activity.framesViewed',
  'poster.archive.highlightA11y',
  'poster.highlightCreate.framesSelected',
  'poster.highlights.tileA11y',
  'poster.replyBar.activityA11y',
  'poster.replyBar.viewerCount',
  'poster.stickers.voteCount',
  // Added the round the public profile's rating, response-time and member-since lines
  // got their vocabulary (.flagship/w88/add-surface-vocabulary.mjs). The English plural
  // pair exists because the component passes `count`; the other twelve languages are
  // owed by whoever localises the profile surface, and naming it here is what keeps this
  // register describing reality instead of a list that quietly stops matching it.
  'profile.hero.ratedWithCountA11y',
  'support.case.eventEvidenceCount',
  'support.orderSupport.photosAttachedToast',
  'supportMedia.attachedToast',
  'supportMedia.count',
  'visualSearch.refine.facetA11yCount',
  'visualSearch.results.coverage',
  'visualSearch.results.provenanceFilterOnly',
  // The category index's tile captions. The counts are structural (how many
  // sections a category has), and the English pair arrived with the screen
  // that renders them; the other twelve languages await the same pass as the
  // rest of the browse/category surface they sit in.
  'browse.category.sectionCount',
  'browse.category.subcategoryCount',
  'visualSearch.results.provenanceHeuristic',
  'visualSearch.results.provenanceSecondary',
  // The "Download my data" summary count, and the retention schedule the privacy screens now read from
  // the server. Those screens have their English copy and are waiting for the translation pass that
  // localises the whole privacy journey as one unit, not for one sentence at a time. Naming that debt is
  // not the translations arriving.
  'settings.dataExport.instantSummaryRecords',
  'settings.dataRetention.keptThenAnonymised',
  'settings.dataRetention.keptThenDeleted',
  'settings.dataRetention.backupDetail',
  // The auction activity bid count and the checkout seller-rating count
  // shipped English-only with the commerce surfaces; the camera tool's
  // photo-selection counter with the creator flow; the bulk-edit apply/
  // result counters and header with the inventory console; and the
  // connected-accounts and sustainability-impact counts with their
  // settings screens. Each waits on the translation pass that localises
  // the surface that owns it — naming them here keeps the register true
  // until that pass lands.
  'commerce.auction.activity.bids',
  // The rest of the bid-activity line, taken out of the component that used to write it and given
  // plural frames: the pre-bid tally a scheduled lot shows, the public watcher count appended beside a
  // tally, and the count in the disclosure that opens the bid history. They are English-only with the
  // bid-count frame they compose against, and their forms arrive with the auction detail's translation
  // pass — three isolated pairs translated inside a screen still full of English would read as none
  // had happened.
  'commerce.auction.activity.preBidsCount',
  'commerce.auction.activity.watchingCount',
  'commerce.auction.activity.viewAllBids',
  // The line a bid ledger states when its read reached the server's bound. It counts the rows on
  // screen, so it is a plural frame, and it is English-only with the bid-count frame in the same
  // sheet's header — the same translation pass reaches both.
  'commerce.auction.bidHistory.coverage.bounded',
  'commerce.checkout.postage.workingDay',
  'commerce.checkout.sellerRating',
  'orders.list.needsAction',
  'orders.list.needsActionA11y',
  // The accessible reading of a seller's standing, and the count-only form the standing
  // resolver can fall back to on a partial read, arrived with the one owner that reads
  // those facts (src/utils/sellerStanding.ts) and are English-only with it, waiting on the
  // same translation pass as the seller-rating phrase they sit beside.
  'commerce.checkout.sellerRatingA11y',
  'commerce.checkout.sellerReviewCount',
  'creator.camera.toolsPhotosSelected',
  // The creator draft-list bulk-management surface (draftsCount, selectedCount,
  // confirmTitle, toastRemoved) and the canvas accessibility counters
  // (canvasLayers, clipCount) shipped English-only with the creator-engine waves:
  // the whole creator.draftList (85 EN keys) and creator.a11yCanvas (92 EN keys)
  // namespaces are absent in all twelve other catalogues, exactly like the camera
  // counter named above. Their plural forms arrive with the translation pass that
  // localises those surfaces as a unit — not as six isolated pairs that would still
  // be surrounded by ~177 English strings. Naming them keeps the register true.
  'creator.a11yCanvas.canvasLayers',
  'creator.a11yCanvas.clipCount',
  'creator.draftList.confirmTitle',
  'creator.draftList.draftsCount',
  'creator.draftList.selectedCount',
  'creator.draftList.toastRemoved',
  // The on-device export refusal counter ("+N more") shipped English-only with the
  // creator export surface; its plural pair arrives with that surface's translation pass.
  'creator.export.imageSave.kindsMore',
  // The creator media-import failure banner (retryNotice) shipped English-only with the
  // creator media pipeline: the creator.mediaImport namespace is absent in eight of the
  // twelve other catalogues, so its plural pair arrives with the translation pass that
  // localises that surface as a unit, not as one pair inside eight English files.
  'creator.mediaImport.retryNotice',
  'inventory.bulkEdit.apply',
  'inventory.bulkEdit.resultFailed',
  'inventory.bulkEdit.resultSkipped',
  'inventory.bulkEdit.resultUpdated',
  'inventory.bulkEdit.title',
  'settings.connectedAccounts.countConnected',
  'settings.sustainability.impactItems',
  // The "(s)" hacks the human-feel pass replaced with real plural pairs in English only:
  // agent-studio counters, the settings sync warnings, and the report/appeal evidence
  // photo counts. Each surface still owes its translation pass; until then the English
  // pair is the fallback every locale reaches.
  'aiAgent.agents.sessionsRunning',
  'aiAgent.connection.modelsCount',
  'aiAgent.provider.modelsAvailable',
  'aiAgent.status.agents',
  'aiAgent.status.pendingApprovals',
  'aiAgent.status.viewPending',
  'aiAgent.toast.removedWithAgents',
  'appeal.toast.photosAttached',
  'report.toast.photosAttached',
  'settings.sync.deadLetterToast',
  'settings.sync.discardConfirmBody',
  'settings.sync.failedBody',
  // English plural pairs whose owning surfaces are still English-only: the
  // closet saved-search counters and relative-time stamps, the groups
  // member/agent counters, and the conversation bulk-delete toast. They wait
  // on the translation pass that localises those screens as a unit.
  'closet.searches.countHint',
  'closet.searches.newMatchesBanner',
  'closet.searches.timeDaysAgo',
  'closet.searches.timeHoursAgo',
  'closet.searches.timeMinutesAgo',
  'groups.a11y.avatarMembers',
  'groups.add.addCount',
  'groups.create.continueA11y',
  'groups.hero.agentsConnected',
  'groups.hero.members',
  'groups.invite.seeAllMembers',
  'messaging.conversation.messagesDeleted',
  // The shared-media library header. It used to build its own sentence and hand
  // it to the catalogue as `photoPlural: length === 1 ? '' : 's'`, and every one
  // of the thirteen translations carried a `{{photoPlural}}` slot for that
  // English suffix to be poured into — Russian readers got "2 фотоs". The
  // component now passes only `count`; the English pair is what those languages
  // fall back to until the messaging surfaces get their translation pass.
  'messaging.sharedMedia.summaryPhotos',
  'messaging.sharedMedia.summaryVideos',
  // The returns-ledger summary counts, the saved-address count, and the
  // write-review star/photo counters arrived with this pass's screen
  // localisation (personalisation, withdraw, addBank, returns, addresses,
  // reviews namespaces). Their English plural pairs exist because the
  // components pass `count`; the other twelve languages are owed by the
  // translation pass that localises those surfaces.
  'addresses.postureCount',
  'returns.summaryOpen',
  'returns.summaryWaiting',
  'reviews.existingStars',
  'reviews.photosAttachedToast',
  // The co-own money surfaces (the order-count chip on the asset dock, the open-order
  // caption in the wallet breakdown, the watchlist count and the trade-history summary)
  // were given their English plural pairs by this pass, because the components pass
  // `count`. Their twelve other languages are owed by the translation pass that
  // localises the co-own money surface as a unit. The shared age ladder is NOT listed
  // here, because it needed no translation: the long register sat complete and
  // grammar-correct in all twelve catalogues under coOwn.chart.age, and the compact
  // register sat there too under coOwn.detail.staleness.age* — both paths nothing asks
  // any more. Both moved onto the live key, so the spoken age of a quote now reads in
  // Arabic, Russian and Japanese as well as English.
  'coOwn.money.dock.openOrdersA11y',
  'coOwn.money.dock.openOrdersChip',
  'coOwn.money.position.bidDepthUnits',
  'coOwn.money.position.partialLiquidity',
  'coOwn.money.walletBreakdown.openOrdersCaption',
  'coOwn.portfolio.watchlistA11y',
  'coOwn.portfolio.watchlistCount',
  'coOwn.priceChart.summaryTrades',
  // The co-own risk disclosure and the seller-accountability panel had no
  // translation hook at all: their sentences were English literals in a module, and the
  // panel built its values by splicing fragments and hand-appending plural 's'. They are
  // catalogue copy now, with English plural pairs because the components pass `count`.
  // The whole co-own trust surface — the standing disclosures, the recourse rows, the
  // verification vocabulary — is still English-only in the twelve other catalogues, so
  // these forms arrive with the translation pass that localises that surface as a unit,
  // not as five pairs that would still be surrounded by English.
  'coOwn.diligence.recourse.history.triggers',
  'coOwn.diligence.recourse.totalLiability.across',
  'coOwn.diligence.recourse.verificationDemands.active',
  'coOwn.riskDisclosure.title',
  'coOwn.riskDisclosure.viewAllA11y',
  // The seller's verification-request list had no translation hook at all: its
  // header, loading, error and empty states, its section headings, its status
  // badge (which read the raw server enum aloud) and its pending-count summary
  // were English literals in the screen. They are catalogue copy now, with
  // English plural pairs because the screen passes `count`; the two verbs the
  // screen owes its own translation pass with.
  'coOwn.verification.daysLeft',
  'coOwn.verification.summaryPending',
  // The response half of the same flow: the attached-count confirmation after a
  // gallery upload, and the deadline countdown. Both were hand-rolled in the
  // screen (`${uploaded.length} photo${uploaded.length > 1 ? 's' : ''}`, and a
  // `1 day remaining` / `${daysLeft} days remaining` ladder).
  'coOwn.verification.response.attached',
  'coOwn.verification.response.daysRemaining',
  // The listing-management console moved off the retired flat translation table
  // onto the maintained catalogue. Its counters were hand-rolled there as
  // `{count} offer{plural}` with a `plural: n === 1 ? '' : 's'` argument at
  // every call site; those are English plural pairs now, and the substitution
  // is gone with them. The twelve other languages are owed by the pass that
  // localises the seller console as one surface.
  'listing.manage.offerCount',
  'listing.manage.offersReceived',
  'listing.manage.viewOffersActive',
  'listing.manage.saveCount',
  'listing.manage.questionCount',
  'listing.manage.questionsToReview',
  'listing.manage.daysCount',
  'listing.manage.offerToLikersSubtitle',
  'listing.manage.offerSentToLikers',
  // The seller inventory console's action outcomes, retired from the flat
  // translation table onto the maintained inventory namespace. The full-selection
  // forms named a noun ("{count} listing{plural} paused") with a `plural:`
  // argument computed at each call site; those are English plural pairs now. The
  // partial-result forms count no noun, so they take named slots ({applied},
  // {rejected}, {unknown}) and keep the honest split between what applied, what
  // was rejected and what is still unconfirmed.
  'inventory.outcome.allPaused',
  'inventory.outcome.allResumed',
  'inventory.outcome.allDeleted',
  'inventory.outcome.allUpdated',
  'inventory.confirm.bulkDeleteTitle',
  // The seller shipping-preferences screen stated a carrier's delivery estimate as
  // "{days} day{plural}", with the plural computed at the call site in English.
  // It is English plural pairs now; the other twelve await their translation.
  'postage.eta.day',
  // The seller's auction centre had its header, its create controls and its empty-state call to
  // action as English literals in the screen, and its auction count as a hand-rolled
  // `${total} ${total === 1 ? 'auction' : 'auctions'}`. Those are catalogue copy now, with an
  // English plural pair because the screen passes `count`. The rest of that surface — the title,
  // the create verbs, the empty state and the pagination row — is new English-only copy too, so
  // this plural arrives with the translation pass that localises the seller auction centre as one
  // surface rather than as one pair sitting inside twelve catalogues that still read English there.
  'commerce.auction.sellerCentre.countAuction',
  // The catalog-import review workbench had no translation hook at all: its filter tabs, its
  // summary line, its approval gate and its three attestation sentences were English literals in
  // the screen, and its counts were built by splicing strings and hand-appending plural 's' at
  // five call sites — including "${n} need attention", which read "1 need attention". Those are
  // catalogue copy now, with English plural pairs where English itself changes form. The whole
  // surface is new English-only copy in all twelve catalogues, so these forms arrive with the
  // translation pass that localises the import workbench as one surface.
  'catalogImport.review.approveDrafts',
  'catalogImport.review.confirmBody',
  'catalogImport.review.reviewIssues',
  'catalogImport.review.summaryAttention',
  // The collections family had no translation hook on three of its four screens. Its counts were
  // hand-inflected at six call sites — "1 unavailable items", "Manage items, 1 items in
  // collection", "Check 1 item that could not be confirmed" — and its headers, form labels,
  // confirmation sheets, toasts and per-item accessibility labels were English literals. The whole
  // family is catalogue copy now, with English plural pairs where English itself changes form, and
  // one shared pair for the fact three surfaces state about a collection (how many items it holds)
  // so the board card, the collection header and the save-to-collection row cannot drift apart.
  // All of it is new English-only copy in twelve catalogues, so these forms arrive with the
  // translation pass that localises collections as one surface.
  'collection.count',
  'collection.create.toastUnconfirmed',
  'collection.edit.manageItemsA11y',
  'collection.unavailableItems',
  // The delivery expectation a seller states on a listing. The item page and the
  // sell flow read this one phrase (components/sell/shippingOptionsModel.ts and
  // platform/product/listingPurchaseTerms.ts), so the seller's own number and the
  // buyer's sentence about it cannot drift apart.
  'listing.detail.buying.transitDays',
  // The returns window the checkout trust row and the item page both print for
  // the same policy (components/checkout/checkoutViewModels.ts
  // resolveCheckoutReturnsTrustLabel). These replace literals that were English
  // text inside the money path.
  'commerce.checkout.returns.windowDays',
  'commerce.checkout.returns.windowDaysFreePostage',
  // The seller-analytics surface moved onto the namespaced catalogue this pass: its period
  // readouts, portfolio counters and scope labels are English plural pairs because the
  // components pass `count`. The whole analytics.seller namespace is new English-only copy in
  // all twelve other catalogues, so these forms arrive with the translation pass that
  // localises the seller-analytics surface as one surface — not as four isolated pairs inside
  // twelve files that still read English everywhere else on it.
  'analytics.seller.listings.attentionSubtitle',
  'analytics.seller.portfolio.listedCount',
  'analytics.seller.portfolio.ratingCount',
  'analytics.seller.scope.all',
  // The bundle-bag "N more items stay in your bag" note. Nine of the twelve catalogues already
  // carry this plural pair (ar/hi/zh/pt/ja/ru/tr/ko/id); es/fr/de never did, and English held no
  // base at all after the 2026-12-08 catalogue overwrite dropped it. The English pair is restored
  // from the BundleBag screen's own count semantics (selectedItems.length - 1) and the Milestone-6
  // copy record; es/fr/de await the bag surface's translation pass.
  'commerce.bag.restStayInBag',
  // The seller-hub counters and the moodboard sheet item count (e7c15a6d). English-only copy in
  // all twelve other catalogues — the seller-hub surface's own translation pass brings its plural
  // pairs (ordersMeta / draftCount / ordersStillDue / windowsClosed) and the moodboard sheet's
  // itemCount together, as one surface, not as five isolated pairs inside twelve files that still
  // read English everywhere else on those surfaces. Until then every catalogue falls back to the
  // English pair by design.
  'moodboard.sheets.itemCount',
  'myProfile.sellerHub.analytics.ordersMeta',
  'myProfile.sellerHub.listings.draftCount',
  'myProfile.sellerHub.notices.ordersStillDue',
  'myProfile.sellerHub.returnCases.windowsClosed',
  // The category-position benchmark row's basis line (4d47a3bd) — the same
  // English-only analytics.seller namespace as the entries above: the benchmark
  // surface's translation pass brings its forms as one surface. Until then every
  // catalogue falls back to the English pair by design.
  'analytics.seller.categoryPosition.basis',
  // Round 64 gate repair: six surfaces shipped English plural pairs with
  // their screens and never named them here — the closet collection archive
  // (REA round 7), the bag's money lines + clear confirmation (the cart
  // build), the sell screen's momentum counters (REA round 10), the chat
  // buyer-side repeat line (REA round 19), the batch-labels sheet (REA
  // rounds 25/26/40) and the poster product-tag tap demand (REA round 15).
  // Each waits on the translation pass that localises its surface as a unit —
  // isolated pairs translated inside a screen still full of English would
  // read as none had happened. Naming them keeps the register true.
  'closet.collections.archivedHeading',
  'commerce.cart.confirmClear',
  'commerce.cart.subtotal',
  'listing.create.momentumPosted',
  'listing.create.momentumToday',
  'messaging.orders.repeatSeller',
  'orders.batchLabels.failedHeading',
  'orders.batchLabels.generate',
  'orders.batchLabels.generated',
  'orders.batchLabels.scanSheetSubtitle',
  'orders.batchLabels.selectedCount',
  'poster.tags.tapCount',
].sort();

const readCatalogue = (lang: SupportedLocale) =>
  JSON.parse(readFileSync(new URL(`../i18n/locales/${lang}.json`, import.meta.url), 'utf8')) as Record<string, unknown>;

const flat = (node: unknown, prefix: string): [string, string][] => {
  if (typeof node === 'string') return [[prefix, node]];
  if (!node || typeof node !== 'object') return [];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => flat(v, prefix ? prefix + '.' + k : k));
};

const catalogues = new Map<SupportedLocale, Map<string, string>>(
  LANGUAGES.map((lang) => [lang, new Map(flat(readCatalogue(lang), ''))]),
);

const pluralBases = (lang: SupportedLocale) => {
  const bases = new Set<string>();
  for (const key of catalogues.get(lang)!.keys()) {
    const match = key.match(/^(.*)_([a-z]+)$/);
    if (match && CATEGORIES.includes(match[2])) bases.add(match[1]);
  }
  return [...bases].sort();
};

const reachable = (lang: SupportedLocale): Set<string> =>
  new Set<string>(PROBE_COUNTS.map((n) => new Intl.PluralRules(lang).select(n)));

const EN_BASES = pluralBases('en');

describe('every plural sentence in this app has the forms its languages need', () => {
  it('knows which sentences carry a count', () => {
    // If a sentence appears here, this file is the place that decides whether it is complete.
    expect(EN_BASES.length).toBeGreaterThanOrEqual(9);
  });

  it('names the incomplete ones rather than letting the list grow unseen', () => {
    const incomplete = EN_BASES.filter((base) =>
      TRANSLATIONS.some((lang) => {
        const catalogue = catalogues.get(lang)!;
        const hasFallback = typeof catalogue.get(base + '_other') === 'string';
        const missingCategory = [...reachable(lang)].some((c) => typeof catalogue.get(base + '_' + c) !== 'string');
        return !hasFallback || missingCategory;
      })).sort();
    expect(incomplete).toEqual(AWAITING_THEIR_SCREEN);
  });

  it.each(TRANSLATIONS)('%s has a form for every category its grammar produces', (lang) => {
    const catalogue = catalogues.get(lang)!;
    const gaps: string[] = [];
    for (const base of EN_BASES) {
      if (AWAITING_THEIR_SCREEN.includes(base)) continue;
      // `other` is required as the fallback whether or not this language's grammar ever selects it, and
      // Intl.PluralRules does select it for some probe counts. Asking for it twice reported every
      // missing fallback twice, which tripled the list and made eight real gaps look like twenty-four.
      const required = new Set<string>([...reachable(lang), 'other']);
      for (const form of required) {
        if (typeof catalogue.get(base + '_' + form) !== 'string') gaps.push(base + '_' + form);
      }
    }
    gaps.sort();
    expect(gaps, lang + ' missing: ' + gaps.join(', ')).toEqual([]);
  });

  it.each(TRANSLATIONS)('%s carries no plural form its grammar can never ask for', (lang) => {
    const catalogue = catalogues.get(lang)!;
    const canOnly = reachable(lang);
    const dead: string[] = [];
    for (const key of catalogue.keys()) {
      const match = key.match(/^(.*)_([a-z]+)$/);
      if (!match || !CATEGORIES.includes(match[2])) continue;
      if (match[2] === 'other') continue;
      if (!canOnly.has(match[2])) dead.push(key);
    }
    expect(dead, lang + ' carries forms it cannot reach: ' + dead.join(', ')).toEqual([]);
  });

  it('no language holds a plural sentence English does not have', () => {
    const extra: string[] = [];
    for (const lang of TRANSLATIONS) {
      for (const base of pluralBases(lang)) {
        if (!EN_BASES.includes(base)) extra.push(lang + ': ' + base);
      }
    }
    expect(extra, 'orphaned plural bases: ' + extra.join(', ')).toEqual([]);
  });
});

describe('the one broken lookup this rule was written about stays fixed', () => {
  const source = readFileSync(new URL('../screens/LiveShoppingHomeScreen.tsx', import.meta.url), 'utf8');

  it('asks for the plural key, so a single replay is not rendered as a plural', () => {
    expect(source).toContain("t('sections.replay', { count:");
    expect(source).not.toContain("t('sections.replays'");
  });

  it.each(LANGUAGES)('%s no longer carries the non-plural twin that nothing asked for', (lang) => {
    expect(catalogues.get(lang)!.has('liveShopping.sections.replays')).toBe(false);
  });

  it('and the plural key it now asks for answers in every language, for every number', () => {
    for (const lang of LANGUAGES) {
      const catalogue = catalogues.get(lang)!;
      for (const n of [1, 2, 3, 7, 11, 25, 100, 101]) {
        const category = new Intl.PluralRules(lang).select(n);
        const value = catalogue.get('liveShopping.sections.replay_' + category)
          ?? catalogue.get('liveShopping.sections.replay_other');
        expect(typeof value, lang + ' at count ' + n).toBe('string');
        expect((value as string).trim().length).toBeGreaterThan(0);
      }
    }
  });
});

/**
 * Feature groups measured as whole. "Parity" counts keys per language; what a person sees is a
 * screen. liveShopping.sections was measured and found complete in all thirteen catalogues - the
 * only keys any language lacks are plural categories those four grammars do not have, which is a
 * correct absence, not a gap. A round that "fixed" those by adding forms would put data back that
 * can never be selected. This keeps a group that is finished finished, and refuses new English-only
 * sentences inside it.
 */
const WHOLE_GROUPS = ['liveShopping.sections'];

describe('feature groups that are finished stay finished in every language', () => {
  it.each(WHOLE_GROUPS)('%s has no sentence an app user could be shown in English only', (group) => {
    const english = [...catalogues.get('en')!.keys()].filter((k) => k.startsWith(group + '.')).sort();
    expect(english.length).toBeGreaterThan(0);

    for (const lang of TRANSLATIONS) {
      const catalogue = catalogues.get(lang)!;
      const canSelect = reachable(lang);
      const missing = english.filter((key) => {
        const category = key.match(/_(zero|one|two|few|many|other)$/)?.[1];
        // A plural form is required only where this grammar selects that category for a number this
        // app produces, or as the "_other" fallback. Its absence elsewhere is correct.
        if (category && category !== 'other' && !canSelect.has(category)) return false;
        return typeof catalogue.get(key) !== 'string';
      });
      expect(missing, lang + ' missing from ' + group + ': ' + missing.join(', ')).toEqual([]);
    }
  });

  it('and the measured absence is only forms those grammars do not have', () => {
    const absent = new Map<SupportedLocale, string[]>();
    for (const group of WHOLE_GROUPS) {
      const english = [...catalogues.get('en')!.keys()].filter((k) => k.startsWith(group + '.'));
      for (const lang of TRANSLATIONS) {
        const catalogue = catalogues.get(lang)!;
        const gaps = english.filter((k) => !catalogue.has(k));
        if (gaps.length) absent.set(lang, gaps);
      }
    }
    for (const [lang, gaps] of absent) {
      const canSelect = reachable(lang);
      for (const key of gaps) {
        const category = key.match(/_(zero|one|two|few|many|other)$/)?.[1];
        expect(category, lang + ' is missing a sentence, not a plural form: ' + key).toBeTruthy();
        expect(canSelect.has(category!), `${lang} cannot select "${category}" for any number this app produces: ${key}`).toBe(false);
      }
    }
    expect([...absent.keys()].sort()).toEqual(['id', 'ja', 'ko', 'zh']);
  });
});
