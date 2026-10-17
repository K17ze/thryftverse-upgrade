# Copy reach: what is actually translated, at HEAD, and which screens owe it

Measured 2026-10-17 against `HEAD` on `feat/product-detail-contract-media-device-closure`.
Tooling: `.flagship/w97/re-measure-groups.mjs` over the thirteen locale blobs extracted with
`git show HEAD:<path>` and verified byte-identical to `git rev-parse HEAD:<path>` (13/13).
Reference figures come from the REA output already on disk in `.flagship/oct13-rea`.

Every number below was produced by a script run in this round. Nothing here is carried over from the
2026-10-15 analysis, which is quoted only where this round contradicts it.

## 1. What the reference applications actually ship as copy

From `.flagship/oct13-rea/arsc-measurements-2026-10-15.json`, which parses each APK's
`resources.arsc`:

| artifact | strings | sentence-like | with format specifiers | positional-argument strings | locale-qualified blocks | value characters | longest string |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `com.ebay.mobile / split_config.en` | 18,655 | 9,601 | 1,520 | 1,115 | 24 | 2,136,230 | 31,758 |
| `com.pinterest / split_config.en` | 10,323 | 5,635 | 1,062 | 1,037 | 9 | 1,168,460 | 28,553 |
| `com.depop / split_config.en` | 5,326 | 3,024 | 577 | 538 | 18 | 318,651 | 25,153 |
| **THRYFTVERSE `i18n/locales/en.json` at HEAD** | **5,174** | **1,831** | **616** | — | 13 languages, no regional variants | **121,065** | **339** |

The THRYFTVERSE row was measured the same afternoon by walking the committed `en.json` and counting
leaf entries, the length of their values, the values containing `{{…}}` interpolation, and the values
that read as sentences (a regex requiring three words of three or more letters in sequence — a coarse
filter used identically on both sides so the comparison is at least internally consistent).

The shape of the difference is more useful than the totals. Our **entry count is level with Depop** —
5,174 against 5,326 — so the catalogue is not thin. What is thin is **copy per entry**: 121,065
characters across 5,174 keys is **23 characters per string**, against Depop's 60, eBay's 114 and
Pinterest's 113. And the long tail is missing entirely: the references' longest strings run to
25,000–32,000 characters because they carry whole explanations — a refund decision, a policy, a
dispute outcome — while ours tops out at 339. Depop and eBay reach users in *paragraphs*; this app
reaches them in *labels*.

That measurement is the quantitative form of a critique that has been made about this product in
plain language — that the edit and upload flow "feels vague", that a feature's behaviour is asserted
rather than explained. A reader who is told `Partial refund issued` and nothing else has been informed
of an event. A reader who is told `{{amount}} was refunded to you. Your item stays with you.` has
been informed of a **consequence**, and can decide what to do next. The count of sentence-like
strings is where that difference lives, and it is the number to move.

What those counts support, and what they do not:

- **They support**: a flagship commerce app carries *thousands of sentences*, not labels — eBay ships
  9,601 strings that read as sentences, Depop 3,024. Copy volume is a feature, not decoration: the
  resolution/refund/return wording *is* the trust mechanism.
- **They support**: these products compose sentences **from parameters at the resource layer**. 1,115
  eBay strings and 1,037 Pinterest strings carry positional arguments (`%1$s`, `%2$d`), and the
  measured samples are sentences with slots in the middle of the grammar
  (`"…the best outcome is to refund the buyer.\n\n%1$s has been taken from y…"`). Our equivalent is
  `{{count}}` / `{{amount}}` interpolation; this measurement says the pattern is what the benchmark
  does, not an optional nicety.
- **They support**: the references ship **regional variants of the same language** — locale-qualified
  blocks resolve to `en-AU, en-CA, en-GB, en-IE, en-IN, en-MY, en-NZ, en-SG, en-US, en-XC`. THRYFTVERSE
  ships thirteen languages and no regional variants. Whether that matters is a product decision
  (a UK marketplace app writing `"colour"` vs `"color"` is a real user-visible difference), recorded
  here as a gap, not as a defect to fix blind.
- **They do not support** any claim about the references' *total* copy: only `split_config.en` and
  `resources.arsc` were extracted (`brand-variants-2026-10-16.json` lists exactly those two files per
  app). Every per-locale split is unmeasured, so the totals above are **lower bounds**.
- **They say nothing** about whether the references translate product or feature *names*. The
  `arsc-*.json` files hold measurements, not string tables: a direct probe for preset-style words
  (`"Warm"`, `"Vintage"`, `"Noir"`, `"Vivid"`) and for control words (`"Done"`, `"Cancel"`, `"Save"`)
  returned **0 occurrences in all four files** — the strings are not in those files. That question
  stays open; it is not evidence for or against keeping filter names untranslated.

## 2. A question REA was asked and did not answer

`.flagship/oct13-rea/snapchat/rea-mediapipeline-classes.json` is not analysis output. It is the
provider's own failure record:

```
code: unreadable_output
category: execution_failure
operation: search_android_classes
reason: JADX class inventory is duplicated or differs from the loaded class count
target: .flagship\oct13-rea\snapchat\snapchat-base.apk
retryable: false
```

So the question "what is Snapchat's media pipeline composed of, by class group?" is **unanswered by
this repository's REA output**, and every Snapchat capability statement in
`REA-CROSS-COMPARISON-2026-10.md` rests on the other artifact in that directory — the native
`libclient.so` JNI inventory from `digest-snapchat-native.md` — not on a class inventory. This host
has no JADX installed, so the Android class route cannot be re-run here; the honest position is that
the pipeline depth question needs either a connected REA session with that provider working, or a
different evidence type. It is listed as open in the comparison document rather than closed.

## 3. What THRYFTVERSE actually renders in twelve languages

The earlier analysis (`feature-group-localisation-2026-10-15.json`) found five groups only partly
present. Re-measured at HEAD with each locale's plural rules respected:

| feature group | entries a reader needs | locales with no copy | locales partial | missing entries that the locale can express |
| --- | --- | --- | --- | --- |
| `settings.resolutionCentre` | 28 | **all twelve** | none | **352** |
| `offers.likers` | 24 | **all twelve** | none | **304** |
| `messaging.orders` | 43 | none | **all twelve** (29/45 held; 16 missing each) | **192** |
| `filters.sizes` | 10 | **all twelve** | none | **128** |
| `liveShopping.sections` | 6 | none | none | **0** |
| | | | **total** | **976** |

**The 2026-10-15 finding on `liveShopping.sections` was wrong.** It reported that Japanese, Korean,
Chinese and Indonesian were missing a key. Those languages have one plural form; the catalogue holds
`replay_other` and correctly omits `replay_one`. Counting a plural form a language does not have as
untranslated copy inflates the backlog and sends the next reader to fix something that is not broken.
Measuring plural *families* per locale, instead of key names, is what corrected it.

## 4. Why the reachability check changed the priority

A first search for `messaging.orders.`, `filters.sizes.`, `settings.resolutionCentre.` and
`offers.likers.` in `frontend/src` found **no calling code** — only tests, and four matches for
`filters.sizes` that are a *state field* (`browseFilters.sizes`), not a translation key. Read that
alone and the conclusion would have been "976 entries of dead catalogue, do not translate them".

That conclusion is false, and the reason is how this app calls the translator. `useAppTranslation`
takes a namespace and the call site writes the key relative to it:

- `screens/ResolutionCentreScreen.tsx` — 25 calls, `t('resolutionCentre.filterAll')`,
  `t('resolutionCentre.a11yTicket', { topic, status })`, `t('resolutionCentre.dateDaysAgo', { days })`,
  the empty states, the error states, the ticket labels. **The whole Resolution Centre screen.**
- `components/chat/ChatListingContextBar.tsx:143` — `t('orders.repeatBuyer', { count: priorOrders })`
  inside `useAppTranslation('messaging')`. The chat's commerce surfaces
  (`CommerceStateCard.tsx`, `ChatTransactionStrip.tsx`) sit in the same namespace.
- `components/product/OfferToLikersSheet.tsx:357` — `t('offers:likers.sendCta', { count: likerCount })`,
  the cross-namespace form.
- `components/settings/SettingsBuyingSellingSection.tsx:63` — `ts('rows.resolutionCentre')`, the entry
  point into the screen.

So these are not orphaned strings. **Four shipped features carry vocabulary that exists only in
English.** The earlier method error — searching only the fully qualified key — nearly sent me the
wrong way, and it is the same class of error as the tweak-panel row corrected in
`REA-CROSS-COMPARISON-2026-10.md`: searching with the references' vocabulary, or with the fully
qualified name, instead of the vocabulary and call form this app actually uses.

## 5. The order the evidence supports

`__tests__/pluralFormCompleteness.test.ts` already states the rule this repository follows, and it is
the right one:

> Sentences whose surrounding feature is not localised yet … Their plural forms arrive with the
> screen that owns them, not as isolated strings that would still be surrounded by English.

That is the anti-placeholder position, and it sets the order: **localise a whole screen at a time.**

1. **Resolution Centre** — 28 entries × 12 = 352. One file renders all of it
   (`ResolutionCentreScreen.tsx`), including relative dates (`Today`, `Yesterday`, `{{days}} days ago`,
   `{{weeks}}w ago`, `{{months}}mo ago`) and filter/tab accessibility labels. It is the app's dispute
   and trust surface; the benchmark apps treat this copy as the trust mechanism (eBay's 9,601
   sentence-like strings). Dates are the hard part: `{{weeks}}w ago` is not idiomatic in several of
   these languages and needs a per-locale phrasing, not a literal shortening.
2. **Offer to likers** — 24 × 12 = 304 (`OfferToLikersSheet.tsx`). A pricing feature whose entire
   explanation ("Only likers see this price. The first to accept gets the item.", "Each liker has
   {{hours}} hours to accept.") is English. If the offer's *rules* are unreadable, the feature does
   not exist for that reader.
3. **Order status in chat** — 16 missing × 12 = 192, and the *only* group that is half-translated:
   29 of 45 keys exist in eight languages. Half-translated commerce status is the worst variant of
   this defect, because `confirmReceipt` next to `ExtensionRequested` in the same card tells the reader
   the product is unsure which language it is speaking.
4. **Saved sizes** — 10 × 12 = 128, reachable through `useAppTranslation('filters')` call sites
   confirmed only for `filters.size` (singular); the plural-save flow's own call sites still need to
   be located before this is treated as a live surface. Recorded as *unconfirmed reach*, not as work.

## 6. Deliberately not claimed

- The reference counts are of `resources.arsc`, which holds **all** string resources an APK ships —
  onboarding copy, legal text, ad templates, Lottie-adjacent strings — not only strings that reach a
  visible screen. The per-app ratios are comparable with each other and the direction of the
  difference (labels vs explanations) is well supported; the absolute "UI copy" figure is not.
- The sentence filter is one regex applied identically on both sides. It is a coarse classifier, not
  a linguistic analysis, and it under-counts short instructional strings and over-counts two
  concatenations that happen to read like prose.
- Our "13 languages, no regional variants" cell describes a different mechanism from the references'
  locale-qualified blocks. It is not a like-for-like count and should not be read as one.
- No device: nothing here is a screenshot. Every number is a parse of committed catalogues, plus a
  search of the source for the call sites that reach them.
- The reference totals are lower bounds measured from two files per APK, and their string tables were
  not extracted, so the open question of whether the references translate feature names stays open.
- The Snapchat media-pipeline class inventory **failed to run** and is not evidence for anything.
- 976 is the count for five groups that were already named by an earlier pass. It is not the whole
  backlog: the same register in `pluralFormCompleteness.test.ts` names further sentence families in
  `looks`, `moodboard`, `notifications`, `poster`, `profile` and `support` awaiting their screens, and
  the creator's 785 literal control-copy occurrences (same document, §4) are a separate and larger
  class of the same defect.
