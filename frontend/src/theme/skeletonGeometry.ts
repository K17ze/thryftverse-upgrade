/**
 * SKELETON GEOMETRY — the reserved shape of a loading state.
 *
 * Measured 2026-11-23 against the reference binaries, this time the loading states themselves
 * (`.flagship/ops/wave78ReferencePlaceholderNames.cjs`, `.flagship/ops/wave78ReferencePlaceholderGeometry.cjs`
 * → `.flagship/metrics/reference-placeholder-names-wave78.json`,
 * `.flagship/metrics/reference-placeholder-geometry-wave78.json`): 5,516 layout resources across the five
 * reference packages whose resource names survive (coinbase, depop, eBay, Pinterest, Robinhood) contain **95
 * placeholder / empty / loading layouts, and 84 of them declare no hand-typed dimension at all** — the eleven
 * that do state eleven literals between them (`height=0dp` constraint fills, plus 16dp ×2, 3dp, 8dp, 20dp,
 * 60dp, 120dp, and Robinhood's 44/48/70dp in its one generic action-row loader). 41 of the 95 sit in the
 * same name family as the live layout they stand in for, and the values they do carry are references into the
 * same named dimens the live surfaces use: Depop's `include_receipts_empty_state` marginTop is the value 9
 * live layouts use, eBay's `xo_pudo_store_location_empty_view` paddings are the values 15 and 11 live layouts
 * use, its `search_landing_recentlist_empty_item` paddingRight is the value 6 live layouts use.
 *
 * What they draw instead of sizes is **their own state component**, from the same design-system family as the
 * live UI: `com.pinterest.design.progress.PinterestLoadingLayout`,
 * `com.pinterest.component.legacy.grid.GridPlaceholderLoadingLayout`,
 * `com.pinterest.design.empty.PinterestEmptyStateLayout`, `com.pinterest.gestalt.emptyState.GestaltEmptyState`,
 * `com.pinterest.gestalt.spinner.GestaltSpinner`, `com.depop.view.EmptyContainerView`,
 * `com.robinhood.android.designsystem.progress.RdsProgressBar`. The three packages that obfuscate their
 * resource paths (`.flagship/ops/wave78ReferencePlaceholderObfuscated.cjs` — 16,734 layouts recognised by
 * parsed content) say the same thing in larger numbers: Snapchat draws 94 `LoadingSpinnerView` + 56
 * `PausableLoadingSpinnerView` + a `MemoriesEmptyStateGridView` that mirrors the grid it is empty, TikTok
 * draws 82 `TuxSpinner`, and the only component in any of the eight packages whose name contains "skeleton"
 * is `com.ss.android.ugc.aweme.im.sdk.chat.messagelist.skeleton.ui.IMSkeletonConstraintLayout` — named for
 * the surface it stands in for.
 *
 * In this app the same question measured the other way
 * (`.flagship/ops/wave78AppSkeletonGeometry.cjs`, `.flagship/ops/wave78SkeletonCallSites.cjs`): 48 skeleton
 * components carrying 48 hand-typed dimensions in their own styles, and 476 call sites handing a placeholder
 * primitive a number — 478 literal props against 196 derived ones, and **zero expressed as a proportion of the
 * row they sit in**. The text-line primitive defaulted to a 14pt bar for text that renders at 16–38pt, so a
 * placeholder reserved less than the content that replaced it and the page jumped on arrival.
 *
 * The rule this file exists to hold, measured on both sides:
 *   - A placeholder's **height** is the thing it stands in for: a text line takes the line height of its type
 *     role (`TypographyV2.<role>.lineHeight`), a media block takes the surface's media rung, an avatar takes
 *     the `AvatarSize` rung that row draws, a control placeholder takes the rung the real control draws.
 *   - A placeholder's **length** is a proportion of the row it is in, never a pixel count — because the row
 *     width is a fact about the device and the placeholder is not. The rungs below are the only lengths a
 *     placeholder may name. The ratios are this product's decision (no reference states a placeholder width,
 *     which is itself the finding); what the measurement supports is that the width is relative, not absolute.
 */
import { TypographyV2, type TypographyV2RoleName } from './typography.v2';

export const SkeletonGeometry = {
  /** A placeholder text line reserves exactly the line the type it stands in for occupies. A placeholder that
   *  reserves less is not a loading state, it is a layout jump waiting to happen. */
  line: (role: TypographyV2RoleName): number => TypographyV2[role].lineHeight,

  /** The only lengths a placeholder may name, as a proportion of the width it is given.
   *
   *  A ladder, not a set of numbers: a placeholder block has no content, so its length can only describe the
   *  *shape* of the text it stands in for — a paragraph fills the row, a mid-paragraph line nearly does, a
   *  title or a label takes a third of it, a price or a handle takes less, a timestamp takes the least. The
   *  rungs are named for that shape. What the reference measurement supports is the *relative* form: 84 of 95
   *  reference placeholder layouts declare no dimension at all and none of the rest states a text width
   *  (`.flagship/metrics/reference-placeholder-geometry-wave78.json`); the ratios themselves are this product's
   *  decision, held in one place so the app stops writing 478 pixel lengths into its loading states. */
  width: {
    /** A line the real text fills. */
    full: '100%',
    /** The leading line of a block. */
    long: '85%',
    /** A mid-paragraph line, or a label with a long name. */
    mid: '60%',
    /** A title or section heading placeholder. */
    short: '38%',
    /** A price, a handle, a metric. */
    brief: '30%',
    /** A brand, a status word, a single field value. */
    minimal: '22%',
    /** A timestamp or a token. */
    micro: '14%',
  },
} as const;
