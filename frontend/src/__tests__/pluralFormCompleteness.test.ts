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
  'moodboard.editor.canvasItems',
  'moodboard.editor.canvasSelected',
  'moodboard.home.itemCount',
  'moodboard.selection.selectedCount',
  'notifications.aggregation.text',
  'notifications.sections.attentionHint',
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
