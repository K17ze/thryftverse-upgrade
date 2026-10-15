# The namespace nobody is translating: 2,074 sentences behind 46 files

Measured 15 October 2026 · follows [119-rea-shipped-resource-configuration-2026-10-15.md](119-rea-shipped-resource-configuration-2026-10-15.md)

## What was being looked for

Round 40 closed plural forms inside features that were already localised. Working out what to do
next, the obvious candidate was "the remaining English-only features" - offer-to-likers, saved sizes,
the Resolution Centre - sized from the parity report at 26 + 11 + 27 keys. Sizing them properly ran
into something larger: those features are only English-only in the system the parity report looks at.
The app has a second copy system, and it is bigger.

## Two measurements that agree

`.flagship/w68/measure-legacy-copy.cjs` parses the flat table in
[frontend/src/i18n/index.ts](../../../frontend/src/i18n/index.ts) (`export const EN_TRANSLATIONS`,
line 1 to ~3200) and scans every non-test `.ts`/`.tsx` under `src/`.
`frontend/scripts/check-i18n-usage.mjs` is the repository's own gate and loads the same table as a
namespace. Independently:

| quantity | my script | the repo's gate |
| --- | --- | --- |
| keys the app can resolve | - | 4,486 across 33 namespaces |
| of which the legacy `translation` namespace | **2,074** | **2,074** |
| static key references in app code | - | 2,731 across 246 files |
| files importing `t` from `src/i18n` | 46 (+9 that also use the maintained path) | - |
| distinct sentences referenced by those files that exist **only** in the legacy table | **459** | - |
| unresolved lookups (`dead`) | - | 0 |

2,074 of 4,486 is **46% of every string the app can resolve**, held in one English-only namespace.
The maintained catalogues hold 1,999 sentences in English and, by the parity report's own count,
about 820 fewer in each of the other twelve languages. The legacy namespace has no other language at
all. It is not a leftover file - it is the larger half of the app's vocabulary.

## What a person actually sees

Twelve files call `t('literal-key')` and every one of those keys resolves only in the legacy table.
Their counts are the size of the work and, at the same time, a list of the journeys that are English
for a Spanish, German, Japanese or Arabic user:

| file | literal keys asked | flat-only | in maintained catalogues |
| --- | --- | --- | --- |
| ManageListingScreen.tsx | 87 | 87 | 0 |
| SellScreen.tsx | 66 | 39 | 27 |
| PaymentsScreen.tsx | 41 | 41 | 0 |
| ModelRegistryScreen.tsx | 34 | 34 | 0 |
| PostageScreen.tsx | 24 | 24 | 0 |
| MyListingsScreen.tsx | 21 | 21 | 0 |
| TradeScreen.tsx | 18 | 18 | 0 |
| CreateAuctionScreen.tsx | 11 | 11 | 0 |
| MoodboardEditorScreen.tsx | 6 | 6 | 0 |
| LiveStreamSellerScreen.tsx | 4 | 4 | 0 |
| hooks/sell/useSellScreenActions.ts | 4 | 4 | 0 |
| ItemDetailScreen.tsx | 1 | 1 | 0 |

Read as journeys rather than files: **selling, bulk listing, auction creation, listing management,
order history, order support, trades, postage, payments, saved addresses, wallet history, bids,
seller verification, item detail** - the marketplace's core, which is exactly where the eBay-grade
benchmark applies. The gate already names the mismatch in individual cases:

> `src/screens/CreateAuctionScreen.tsx:298` accessibilityLabel "Go back" exists only in [common];
> this file reaches [translation]

A file on the legacy path cannot reach a maintained namespace. So the app has a translated
`common.buttons.goBack` these screens cannot use, and an English duplicate they must use. That is why
"one idea, one string" cannot be enforced across the whole app until this boundary is closed: half
the app is reaching a different vocabulary than the other half.

## Why the parity report cannot see it

`npm run i18n:parity` compares the maintained catalogues against `en.json`. A legacy key is not in
`en.json`, so it is not counted as missing anywhere. The headline "9,832 missing lookups" is a
true statement about 2,000 keys and a false statement about the app: adding 2,074 English strings
that no other language has would move that number not at all. This is the third distinct way this
lane's measurement has been narrower than the defect it was measuring - after the parity report
counting required Arabic plural categories as orphans, and after a tree walk that reported "no
locale variants" in an app whose translations live in splits. Each time the instrument was fine and
its scope was not.

## The plan this produces

Migrate screen by screen, one changeset each, ordered by journey value rather than by size. Per
screen: move its sentences into the namespaces the file can reach, with i18next plural resolution
instead of hand-built English suffixes; author all thirteen languages in the same changeset; switch
the file to `useAppTranslation`; delete the migrated keys from the legacy table; and assert in a test
that the file no longer imports `t` from `src/i18n` and that its keys resolve in a namespace it
reaches. The measurable target is the gate's own line: legacy namespace 2,074 → 0, and the count of
files reaching `[translation]` for copy another namespace already holds.

Order: CreateAuctionScreen (11 keys - establishes the method on a bounded screen, and auctions are
the benchmark-critical flow), then the sell journey as one unit (SellScreen + `useSellScreenActions`,
43 flat-only keys), then ManageListingScreen (87), MyListingsScreen + TradeScreen + PostageScreen
(the trade loop), PaymentsScreen + SavedAddressesScreen, MyOrdersScreen + OrderSupportScreen +
SyndicateOrderHistoryScreen (the after-sale loop), then ItemDetailScreen, MyBidsScreen,
LiveStreamSellerScreen, SellerVerificationScreen, ModelRegistryScreen, MoodboardEditorScreen,
BulkListingScreen, ListingPreviewScreen, ListingSuccessScreen, WalletHistoryScreen.

Feature groups whose copy is in the maintained catalogues but only in English - offer-to-likers (26),
saved sizes (11), the Resolution Centre (27), the whole filter sheet - are a separate track and
should not be done screen by screen. A sheet must be translated whole: a user sees it at once, and a
Spanish filter sheet with a Spanish section header and an English body is worse than an all-English
one. Their five deferred plural sentences travel with them.

## Not measured, stated as gaps

- Ten of the 46 files import `t` and contain no literal `t('...')` call at all. They reach copy
  another way - most likely by passing `t` into a plain-module helper, which is a pattern this
  repository already uses in `withdrawViewModels`, `orderDetailLogic`, `checkoutFlow`. This scan
  could not resolve those calls, so those ten screens are unmeasured, not clean.
- 1,615 legacy entries (2,074 − 459) are not asked for by any literal call this scan can read.
  Some are reached through computed keys, some through helpers, some are genuinely dead. The list is
  in `.flagship/oct13-rea/legacy-copy-surface-2026-10-15.json`; it is a candidate list, not a
  proven one, and no deletion should be made from it without a per-key check.
- Whether a Spanish or Japanese user is *currently* shown English on ManageListingScreen was not
  observed on a device. No device is connected. It is inferred from the namespace each file reaches
  and the languages that namespace has - which is a strong inference, not a screenshot.
- Two of the 2,731 key references are built at runtime and are outside static analysis entirely.

## Measurement defects found in this pass, in this lane's own tool

1. `matchAll(/^\s*'key':\s*'value'/g)` returned **0** against a file containing 2,074 such lines:
   `^` without the `m` flag matches only the start of the string. The same pattern with `m` returned
   2,074; unanchored returned 2,074 too. The fix is the `m` flag. This is worth keeping as a
   standing note: a regex that silently matches nothing is the worst kind of silent failure, because
   it reports an empty result rather than an error.
2. `from '(\.\./)+i18n'` was used as "reads legacy copy". It is not that: it also matches type-only
   imports (`SupportedLocale`, `isRTL`). The honest claim is the twelve files above.
3. `\bt\(\s*'key'` was used as "keys this file asks for". It misses double-quoted and backtick
   calls and calls whose key is computed. Those variants are now covered, and computed calls are
   counted separately instead of being invisible.
