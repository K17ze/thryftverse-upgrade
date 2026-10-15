# 119 — What the shipped resource tables of the reference apps say about localisation, adaptation and parameterised copy

Date: 15 October 2026. Targets: the pulled reference artifacts in `.flagship/oct13-rea` (`com.depop`, `com.pinterest`, `com.ebay.mobile`, `snapchat`) and, for a like-for-like comparison, **our own debug APK's** resource table. No device was used and nothing here is a runtime observation: every number is read out of a shipped package.

## 1. Why this pass exists

The earlier REA pass (`113-rea-reference-apk-architecture-2026-10-13.md`) read the extracted APK trees. That reading has a hard limit, and this pass found it: **an extracted Android tree contains no `values/` directory at all**. Every string, colour, dimension and plural a shipped app carries is compiled into one binary table, `resources.arsc`. So the file-tree method cannot see any app's language footprint, and reports `values-* variants: 0` for Depop, Pinterest and eBay — which is true of the tree and false of the app.

Three measurement defects were found and fixed while building this reading:

| defect | what it looked like | what it was |
| --- | --- | --- |
| evidence JSON read as UTF-8 | "0 resource directories" for all five targets | the JSONs were written by a PowerShell redirect and are UTF‑16LE with a BOM |
| resource-table walk started at offset 0 | 0 typed blocks, `packages` equal to the file size | the table chunk's `size` covers the whole file; packages are its *sub*-chunks, and the record count sits after the chunk header |
| config offsets taken from the type header | language decoded as UTF‑16, no locales found | a `ResTable_type` block is header(8) id(1) flags(1) reserved(2) entryCount(4) **entriesStart(4)** then a **64-byte config at offset 20**; language and region are 4 raw ASCII bytes |

The offsets were established by prediction, not by guessing: the `split_config.en.apk` table had to contain exactly one language and did (`65 6e` = `en` at config+8), and the `split_config.xxhdpi.apk` table had to contain density buckets and did (240/320/480/640 as uint16 at config+14). The values at config+30..33 were then corroborated by a completely independent reading of the same artifact — see §3.

Scripts: `.flagship/w66/rea-config-adaptation.cjs`, `.flagship/w66/arsc-offset-probe.cjs`, `.flagship/w66/rea-arsc-configs2.cjs`, `.flagship/w66/rea-arsc-verify.cjs`. Records: `.flagship/oct13-rea/arsc-measurements-2026-10-15.json`, `.flagship/oct13-rea/config-adaptation-2026-10-15.json`.

## 2. Finding: the languages of a shipped app are not in the app — they are in its splits

Typed resource blocks whose configuration names a language, per table:

| table | locale-qualified blocks | languages present |
| --- | --- | --- |
| Depop `base.apk` | **0** | none |
| Depop `split_config.en.apk` | 18 | `en`, en-AU, en-CA, **en-GB**, en-IN, en-NZ, en-SG, en-US, **en-XC** |
| Pinterest `base.apk` | **0** | none |
| Pinterest `split_config.en.apk` | 9 | **en-AU, en-GB, en-IN** |
| eBay `base.apk` | **0** | none |
| eBay `split_config.en.apk` | 24 | en-AU, en-CA, **en-GB**, en-IE, en-IN, en-MY, en-SG |
| Snapchat `base.apk` | 0 | none |

**Observation.** Not one base table contains a single language-qualified resource. All of an app's copy for a language lives in that language's split APK, and a device installs only the split it needs. The `en` split we pulled (our device is an English device) is therefore a *slice*, and it is large: eBay's `en` table is 2.62 MB against a 3.04 MB base table — most of eBay's resource table is English copy.

**The part that matters for us.** All three ship **region-qualified English**: Depop nine variants including `en-GB` and `en-XC` (Android's neutral-English locale, used so a build has a language-neutral default), eBay seven including `en-GB`, `en-IE` and `en-CA`, Pinterest three. Thryftverse ships one `en`. Our i18n runtime is configured `load: 'languageOnly'`, which *discards* the region tag a device reports — so a user in Dublin and a user in Melbourne get identical strings and identical formatting, from an app whose core screens are money, bids and shipping. That is a concrete gap with a named cause. `en-XC` is also a lesson in itself: a flagship build plans for "no particular English" as an explicit locale rather than hoping the default reads neutral.

This is evidence about packaging, not proof that these apps format dates or currency per region — the region strings exist, what they change cannot be seen statically.

## 3. Finding: adaptation is expressed as explicit, named size bands

eBay's layout variants in its extracted tree: `layout-land`, `layout-sw600dp`, `layout-sw720dp`, `layout-w444dp`, `layout-w480dp`, `layout-w600dp`, `layout-w600dp-h900dp`, `layout-w840dp`, `layout-watch`, plus API-gated copies of several. Pinterest: `layout-sw600dp-land`, `layout-sw600dp-port`, `layout-ldrtl-v17`. Depop: `layout-sw600dp`, `layout-land`, `layout-watch`.

The same numbers appear independently inside the compiled tables at config+30..33:

| app | dp values read out of its resource table | matches its layout directory names |
| --- | --- | --- |
| eBay | 300, 320, **350, 400, 444, 480, 550, 600(12), 720, 800, 840(5)**, 1280 | `w444dp` ✓ `w480dp` ✓ `w600dp` ✓ `w840dp` ✓ `sw720dp` ✓ `w600dp-h900dp` ✓ |
| Pinterest | 160, 320, 360, 400, 480, **590, 600(13)**, 720, 900, 960, 1200, 1280, 1500, 1700 | `sw600dp` ✓ (13 blocks) |
| Depop | 300, 330, 360, 400, **600(4)** | `sw600dp` ✓ |
| Snapchat | 300, 320, 360, 430, **600(10)**, 720, 768(6) | (no layout directories in the pulled tree) |
| **Thryftverse** | (our table is in §5) | **none** — our app ships no layout variant of any kind |

Two of these readings come from different parts of the same file and agree on unusual numbers like 444 and 840, which is what makes the claim reliable rather than a formatting coincidence.

**What our app does instead.** The adaptation layer is JavaScript: 145 files call `useWindowDimensions`, 92 declare a `maxWidth`, 120 use safe-area insets. There is no shared notion of a width band, no landscape-specific arrangement of any screen, and for right-to-left a single process-wide flag (`frontend/src/i18n/i18n.ts:140-143`) whose own comment says it "requires an app restart to take full effect". Pinterest packages an RTL-specific layout; we flip a global and hope the same trees mirror correctly. No test in the suite renders anything in a right-to-left configuration.

Neither approach is wrong — a cross-platform app cannot ship per-configuration resource tables. The difference is that the reference apps made their size bands **explicit and shared** (one set of numbers, named, used by the whole app) while ours has 145 private opinions about width. That is the kind of difference that shows up as one screen working on a tablet and another not.

## 4. Finding: how much of their copy is parameterised, compared with ours

From the string pools of the `en` splits, counting strings that contain a printf-style substitution:

| app | strings in pool | sentence-like strings | with a substitution | rate on the comparable basis |
| --- | --- | --- | --- | --- |
| eBay | 18,655 | 9,601 | 1,520 | **15.8%** |
| Pinterest | 10,323 | 5,635 | 1,062 | **18.8%** |
| Depop | 5,326 | 3,024 | 577 | **19.1%** |
| **Thryftverse `en.json`** | 2,400 copy leaves | 2,400 | 302 (84 carry `{{count}}`) | **12.6%** |

Caveats kept on the record: their pools mix copy with resource names, URLs, markup and configuration — the longest "string" in each is 25,153 to 31,758 characters and is not a sentence. "Sentence-like" is a heuristic (`length > 20`, contains a word and a space), not a classification. Our denominator is exact because a JSON catalogue is only copy.

Even with our denominator being the stricter one, we are below all three on parameterisation, and the plural-gap measurement from this week's engineering round is the same defect seen from the other side: seven plural keys the app already ships are missing from the other twelve catalogues entirely, and count-bearing copy in several screens is still built by concatenation. The target this evidence sets is not "translate more" — it is *put the number in the sentence, in every language*, which is what the reference apps demonstrably do at roughly one in five sentences.

## 5. Finding: our own resource table is heavier than theirs and none of it is ours

Parsed from `frontend/android/app/build/outputs/apk/debug/app-debug.apk`:

| measure | Thryftverse | eBay | Pinterest | Depop |
| --- | --- | --- | --- | --- |
| `resources.arsc` bytes | **6,298,160** | 3,042,748 | 6,221,040 | 1,779,408 |
| typed resource blocks | **424** | 109 | 102 | 83 |
| language-qualified configs in the table | **~120** (`af ar az … zh-HK zh-CN`, plus en-GB, en-IN, en-AU, es-US, pt-BR, fr-CA, en-XC) | 0 | 0 | 0 |
| density buckets | 120–640 + any-density | 160–640 + any-density | 160–640 + any-density | 160–640 + any-density |
| API-gated configs | Android 25–36 | 33–35 | 30–35 | 30–35 |
| our product's strings in this table | **none** | — | — | — |

**Observation.** Our compiled resource table is larger than Pinterest's and has four times the configuration variants of eBay's — and every language in it belongs to React Native, Expo, or an Android library dependency. Not one of our 2,400 English sentences, or any of the 12 translations, is in it: our copy is loaded at runtime from JSON. So we ship the *weight* of a 70-language localisation table while our product speaks 13 languages from a file bundle, and we ship 424 configuration variants of resources we do not author.

**Inference, marked as such.** Some of that weight is dead weight in our APK. It has not been measured against installed size yet — `check:bundle-size` is still an open operator item — so the honest statement is that a specific, countable quantity of shipped resources belongs to dependencies and none of it is reachable as product copy.

## 6. What this changes in the upgrade, ranked

1. **Region-aware presentation, explicitly.** Keep `languageOnly` for UI copy (a wrong regional catalogue is worse than none), but stop letting region fall out of the system entirely: currency and date formatting should read the device's region, not the UI language. This is a small, testable layer in the money/date formatting path, and it is what the en-GB/en-IN/en-AU variants in all three references are for.
2. **Finish the plural-category repair** (7 keys, 12 catalogues, categories derived from `Intl.PluralRules`), and continue converting count-bearing sentences from concatenation to slotted keys. The benchmark rate to converge on is ~15-19% of copy carrying a parameter, not 12.6%.
3. **One named width-band module** used by the grid, detail, and editor surfaces, replacing 145 independent `useWindowDimensions` opinions, with at least one landscape arrangement for the discovery grid — the equivalent of `layout-land`/`layout-sw600dp`, expressed the way a cross-platform app can express it.
4. **Right-to-left as a design case, not a global flag.** A test that renders the sign-in journey and one discovery surface with `isRTL` true, and layout rules that do not depend on `forceRTL` surviving an app restart. Pinterest ships an RTL-specific layout directory; we currently ship nothing that proves our mirroring works.
5. **Measure the resource weight we carry.** `check:bundle-size` plus a count of which resource configurations in our table are ours. This item was already on the operator list; this pass explains why it matters rather than adding a new one.

## 7. Unknowns and limits, kept explicit

- Only the `en`, `arm64_v8a` and `xxhdpi` splits were pulled. **How many languages each reference app supports in total cannot be answered from this evidence** — the counts above are language *variants inside the English split*, and are a lower bound for one language, not a language count.
- A base table containing no language resources is a property of the AAB split model. It is not evidence that an app is monolingual.
- "Sentence-like" and "contains a substitution" are string heuristics over a pool that also contains identifiers, URLs, markup and configuration. Every rate in §4 should be read with that denominator caveat.
- Field offsets: language/region (+8/+11), density (+14), API level (+24) and the raw dp buckets (+30..33) are corroborated. The orientation and layout-direction fields (the region around +22/+25) are **not resolved**, so this document makes no claim about which tables carry landscape or RTL configurations, even though the file trees show those directories exist.
- Nothing here was observed running. Static packaging shows what an app ships, never what a user sees.
