/**
 * Type augmentation for react-i18next — enables compile-time key checking.
 *
 * With this augmentation, `useTranslation` and `useAppTranslation` return a
 * `t` function that is type-checked against the actual resource keys. A
 * typo in a translation key is caught at compile time rather than rendering
 * the raw key string at runtime.
 *
 * The legacy `translation` namespace uses flat keys (keySeparator: false)
 * so its type is `keyof typeof EN_TRANSLATIONS`. The new namespace-based
 * resources use flattened dot-notation keys within each namespace.
 */

import type { EN_TRANSLATIONS } from './index';
import type { flattenedResources } from './locales';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: {
      translation: typeof EN_TRANSLATIONS;
      common: (typeof flattenedResources)['common'];
      home: (typeof flattenedResources)['home'];
      feed: (typeof flattenedResources)['feed'];
      share: (typeof flattenedResources)['share'];
      browse: (typeof flattenedResources)['browse'];
      filters: (typeof flattenedResources)['filters'];
      search: (typeof flattenedResources)['search'];
      profile: (typeof flattenedResources)['profile'];
      listing: (typeof flattenedResources)['listing'];
      messaging: (typeof flattenedResources)['messaging'];
      offers: (typeof flattenedResources)['offers'];
      settings: (typeof flattenedResources)['settings'];
      commerce: (typeof flattenedResources)['commerce'];
      myProfile: (typeof flattenedResources)['myProfile'];
      galleria: (typeof flattenedResources)['galleria'];
      agentLedger: (typeof flattenedResources)['agentLedger'];
      liveStreamViewer: (typeof flattenedResources)['liveStreamViewer'];
      liveShopping: (typeof flattenedResources)['liveShopping'];
      liveReplay: (typeof flattenedResources)['liveReplay'];
      conversationalSearch: (typeof flattenedResources)['conversationalSearch'];
      aiAgent: (typeof flattenedResources)['aiAgent'];
      algorithm: (typeof flattenedResources)['algorithm'];
      aiListing: (typeof flattenedResources)['aiListing'];
      notifications: (typeof flattenedResources)['notifications'];
      liveSeller: (typeof flattenedResources)['liveSeller'];
      support: (typeof flattenedResources)['support'];
      supportMedia: (typeof flattenedResources)['supportMedia'];
      report: (typeof flattenedResources)['report'];
      appeal: (typeof flattenedResources)['appeal'];
      coOwn: (typeof flattenedResources)['coOwn'];
      stateCopy: (typeof flattenedResources)['stateCopy'];
      creator: (typeof flattenedResources)['creator'];
      cutout: (typeof flattenedResources)['cutout'];
      visualSearch: (typeof flattenedResources)['visualSearch'];
      walletFx: (typeof flattenedResources)['walletFx'];
      closet: (typeof flattenedResources)['closet'];
      looks: (typeof flattenedResources)['looks'];
      pulseFeed: (typeof flattenedResources)['pulseFeed'];
      exploreCollection: (typeof flattenedResources)['exploreCollection'];
      discovery: (typeof flattenedResources)['discovery'];
      moodboard: (typeof flattenedResources)['moodboard'];
      poster: (typeof flattenedResources)['poster'];
      verification: (typeof flattenedResources)['verification'];
      agents: (typeof flattenedResources)['agents'];
      auth: (typeof flattenedResources)['auth'];
      groups: (typeof flattenedResources)['groups'];
      photoEnhance: (typeof flattenedResources)['photoEnhance'];
      lookDetail: (typeof flattenedResources)['lookDetail'];
      collection: (typeof flattenedResources)['collection'];
      // Sold-comparable captions ("N similar sold", "sold for X–Y") are asked by the
      // sell flow, the edit-listing flow and the product detail alike. The flat keys
      // already carried the namespace name in their own names, so `comps` is the home
      // both the old call sites and the new ones resolve to.
      comps: (typeof flattenedResources)['comps'];
      // The age gate is its own namespace rather than part of `verification`: it is a
      // pre-authentication self-declaration shown before any account exists, whereas
      // `verification` is identity document work inside an account. Conflating them would
      // put a child-safe legal gate under a KYC namespace.
      ageGate: (typeof flattenedResources)['ageGate'];
      // Post-purchase orders copy (confirmation hero, tracking) lives under
      // the `orders` namespace rather than inside `commerce.order`: the
      // receipt surface is post-transactional, not checkout.
      orders: (typeof flattenedResources)['orders'];
      // Seller inventory surface (tabs, sort grammar, bulk actions, row
      // lifecycle verbs) is a separate namespace so the seller-management
      // grammar stays isolated from the buyer-facing `listing` namespace.
      inventory: (typeof flattenedResources)['inventory'];
      // Listing-preview surface copy (return-to-editor footer) — the
      // screen's content strings still read the legacy `preview.*` flat
      // table; new preview copy lands here.
      preview: (typeof flattenedResources)['preview'];
      // Sell-form label grammar (field names + completeness summary copy)
      // — the form hooks' i18n seam; separate from the `listing` namespace
      // so authoring-side labels can evolve independently of browse copy.
      sell: (typeof flattenedResources)['sell'];
      // Bulk-list composer copy the screen still reads from the legacy
      // `bulkListing.*` flat table; the namespace mirror is what the
      // maintained-copy bridge translates for all thirteen locales.
      bulkListing: (typeof flattenedResources)['bulkListing'];
      // First-run personalisation surface (audience grid, discovery
      // preference rows, reset sheet) — canonical option values stay
      // English enums synced to the account; only labels are translated.
      personalisation: (typeof flattenedResources)['personalisation'];
      // Withdraw flow chrome owned by the screen orchestrator; the step
      // components still read the legacy `withdraw.*` flat table.
      withdraw: (typeof flattenedResources)['withdraw'];
      // Bank-payout gate screen (deep-link destination explaining that
      // payout details are collected by the provider's hosted onboarding).
      addBank: (typeof flattenedResources)['addBank'];
      // Buyer's returns ledger — header, triage summary, empty/error
      // states and pagination footer.
      returns: (typeof flattenedResources)['returns'];
      // Saved delivery addresses list — rows, empty/error states and the
      // remove-address confirmation.
      addresses: (typeof flattenedResources)['addresses'];
      // Post-purchase review composer — rating scale, photo attach,
      // publish states and toasts.
      reviews: (typeof flattenedResources)['reviews'];
      // Command palette chrome + per-command labels/subtitles.
      commandPalette: (typeof flattenedResources)['commandPalette'];
      // Seller promotions surface — Boost shop rollup, enable sheet,
      // enrolment spend lines and confirmation copy. Billing figures
      // interpolate formatted currency; counts carry i18next plurals.
      promotions: (typeof flattenedResources)['promotions'];
      // Seller analytics surface — listing-detail engagement stats,
      // market-spectrum comparables, quick-reprice actions and the
      // price-adjustment ledger.
      analytics: (typeof flattenedResources)['analytics'];
      // Referral/invite surface — code + link sharing, rewards summary,
      // history rows, loyalty tiers and the how-it-works explainer.
      referrals: (typeof flattenedResources)['referrals'];
      // Seller shipping-preferences surface (default carrier, free-shipping and
      // bundle toggles, per-carrier cost/ETA/tracking lines). Buyer-facing postage
      // copy stays under `commerce.checkout.postage`; this namespace owns only what
      // the seller sets. Carrier delivery estimates carry i18next plurals so no
      // call site computes an English "s".
      postage: (typeof flattenedResources)['postage'];
      // Catalog-import review workbench — readiness filter tabs, the one-line
      // batch summary, the approval gate and its three seller attestations.
      // Counts carry i18next plurals: "1 needs attention" and "12 need
      // attention" are different sentences, not one sentence plus an "s".
      catalogImport: (typeof flattenedResources)['catalogImport'];
      // Seller annual tax statement — the commerce counterpart of the co-own
      // statements surface: the years-with-activity picker, the ledger
      // figures and the CSV export. UK-only framing; figures only, no advice.
      taxStatement: (typeof flattenedResources)['taxStatement'];
      // "In Search Of" demand board — the buyer's hunt composer, the public
      // board, the seller's match/reply surface and the buyer's offer inbox.
      // Its own namespace: the screen owns its grammar end to end, and the
      // copy must not leak into the browse `listing` namespace.
      wantedItems: (typeof flattenedResources)['wantedItems'];
    };
  }
}
