/**
 * Sticker chip geometry — the numbers a poster pill is built from.
 *
 * Split from `stickerChipRenderer.ts` on purpose, the same way
 * `backgroundGeometry.ts` sits apart from the draw code and
 * `drawingGeometry.ts` sits apart from `drawingRenderer.ts`: the layer gate in
 * `imageResources.ts` has to know what a sticker needs before it decides
 * whether a frame can be exported, and that question must stay answerable
 * without loading a rendering surface. Anything importing this file stays free
 * of Skia.
 *
 * Every value below is copied from a source that already exists, in the comment
 * beside it, and `creator/export/__tests__/stickerChipParity.test.ts` asserts
 * they still match: this module cannot import `src/theme` (it is a Nitrogen
 * module), so the parity is enforced by test rather than by construction — the
 * same rule `textTypography.ts` follows for text metrics and
 * `textFaceParityContract.test.ts` follows for fonts.
 */

/** A layer payload, read for the fields a pill is built from. The index
 * signature is there because that is what a document payload is. */
export interface ChipTextPayload {
  tag?: unknown;
  placeName?: unknown;
  displayTime?: unknown;
  format?: unknown;
  ctaText?: unknown;
  url?: unknown;
  [key: string]: unknown;
}

/**
 * The frame every sticker pill shares. One table, because the composer applies
 * the same inset to all of them: `paddingHorizontal: Space.smMd`,
 * `paddingVertical: Space.sm`, `borderRadius: Radius.md`, from
 * `designTokens.ts:50,52,91` (12 / 8 / 8), and the same two typographic fields
 * in all four label styles — `fontFamily: TypographyV2.meta.fontFamily` and
 * `fontSize: TypographyV2.caption.size`, written in
 * `HashtagLayerContent.tsx:20`, `LocationLayerContent.tsx:24`,
 * `TimeLayerContent.tsx:30` and `LinkLayerContent.tsx:22`. Both roles resolve to
 * a 12px glyph on a 16 box (`typography.v2.ts:184-191`, `:201-208`), so this
 * table names 12/16 once.
 *
 * What those four styles do **not** write is a letter spacing, and this table
 * used to claim one (0.15, the meta role's own tracking) because the family and
 * the size came from that role. A style is not applied as a whole here: each of
 * the four components names two fields on a plain object and hands it to `Text`.
 * That is what the shipped apps do with the same distinction. React Native's own
 * text attributes carry `letterSpacing` as `Float.NaN` until a style names it
 * (`node_modules/react-native/ReactAndroid/.../TextAttributeProps.kt:81`), and
 * `TextLayoutManager.kt:292-294` only installs `CustomLetterSpacingSpan` when the
 * value is a number - a label that declares nothing is laid out with no tracking
 * at all, and the prop's default is `0.0f` in the version Coinbase ships
 * (`@Rf.a(defaultFloat = 0.0f, name = "letterSpacing")` on
 * `com.facebook.react.views.text.ReactTextViewManager.setLetterSpacing`).
 * Snapchat applies the same rule imperatively in its caption renderer: it reads
 * the tracking its caption style carries and only writes it when it differs from
 * what the view already has (`CaptionCarouselTextView.a`), and elsewhere treats a
 * null tracking as `0.0f` (`defpackage/j5l.java:471`). A role that *is* applied
 * keeps its tracking - the look caption (`LookLayerContent.tsx:17`,
 * `LOOK_CARD.textTracking`) and the poll options do that, and this module says so
 * beside each of them. A label built from two named fields gets those two fields
 * and nothing else.
 */
export const CHIP_GEOMETRY = {
  paddingX: 12,
  paddingY: 8,
  radius: 8,
  fontId: 'Inter_500Medium',
  fontSize: 12,
  lineHeight: 16,
  letterSpacing: 0,
} as const;

/**
 * The gap and glyph size a row inside a pill uses. `gap: Space.sm` is written
 * by all three components (`HashtagLayerContent.tsx:14`,
 * `LocationLayerContent.tsx:17`, `TimeLayerContent.tsx:23`); the glyph is
 * `IconGrammar.metadata` (`designTokens.ts:669` → `IconSize.sm`, `iconTokens.ts`
 * "16pt — compact chip icons"), which is the size `LocationLayerContent.tsx:23`
 * and `TimeLayerContent.tsx:29` pass to Ionicons.
 */
export const CHIP_ROW = {
  gap: 8,
  glyphSize: 16,
} as const;

/**
 * The scrim these pills sit on and the text on top of it. The composer reads
 * them from the theme (`LocationLayerContent.tsx:21-23`), and the published
 * palette gives the same values in both themes — `coreTokens.generated.ts:54,59`
 * and `:104,109` both publish `scrimTextPrimary: '#FFFFFF'` and
 * `mediaOverlayScrim: 'rgba(0,0,0,0.6)'` — so a saved frame carries what the
 * person saw regardless of which theme they are in.
 */
export const CHIP_SCRIM = {
  background: 'rgba(0,0,0,0.6)',
  text: '#FFFFFF',
} as const;

/** The hashtag pill: a mark and a tag, coloured by the payload.
 * `backgroundColor` and `textColor` are required by
 * `composition/layers.ts:324-328` with defaults `#C9A46A` and `#ffffff`, and
 * the label is `#${payload.tag}` (`HashtagLayerContent.tsx:21`).
 * `minWidth: 80` is `HashtagLayerContent.tsx:19`. */
export const HASHTAG_CHIP = {
  ...CHIP_GEOMETRY,
  minWidth: 80,
} as const;

/** The location pill: a pin and a place name on the published scrim
 * (`LocationLayerContent.tsx:21-26`), `minWidth: 100` from `:22`. */
export const LOCATION_CHIP = {
  ...CHIP_GEOMETRY,
  ...CHIP_ROW,
  minWidth: 100,
  glyph: 'location-outline',
} as const;

/** The time pill: a clock and a formatted time, on the payload's own colours
 * with the published scrim behind them (`TimeLayerContent.tsx:27-31`),
 * `minWidth: 80` from `:28`. */
export const TIME_CHIP = {
  ...CHIP_GEOMETRY,
  ...CHIP_ROW,
  minWidth: 80,
  glyph: 'time-outline',
  backgroundFallback: CHIP_SCRIM.background,
  textFallback: CHIP_SCRIM.text,
} as const;

/**
 * The link pill: a chain, the call to action the person typed, and — when the
 * payload's URL parses — the destination it points at, set small underneath.
 *
 * `LinkLayerContent.tsx:32-36` insets this one wider than the others —
 * `paddingHorizontal: Space.md`, `paddingVertical: Space.smMd`, `minWidth: 120`
 * — so the inset belongs to the kind, not to the family. The glyph is
 * `link-outline` at the same metadata size (`:37`), and the first line is
 * `payload.ctaText`, which the document stores
 * (`composition/layers.ts:309-314`, default `Link`, at most 40 characters):
 * the export writes what the person wrote, never a label it chose.
 *
 * The second line sits in a column under the call to action with no gap
 * between the two (`:38-47`): the hostname the component resolves in
 * `linkChipHost`, drawn at the meta family and the meta size — a style built
 * from named fields the same way the label above it is, so no tracking rides
 * along — and dimmed to `opacity: 0.72` (`:43`). The four `host*` fields
 * carry that line's numbers. `drawLinkLayer` in `stickerChipRenderer.ts` and
 * the published renderer both still paint the pill one line high; the parity
 * test records the gap, and these are the numbers it closes with.
 */
export const LINK_CHIP = {
  ...CHIP_GEOMETRY,
  ...CHIP_ROW,
  paddingX: 16,
  paddingY: 12,
  minWidth: 120,
  glyph: 'link-outline',
  hostSize: 12,
  hostLineHeight: 16,
  hostTracking: 0,
  hostOpacity: 0.72,
  hostGap: 0,
} as const;

/** The text a hashtag pill carries, or null when it carries nothing at all. */
export function hashtagChipText(payload: ChipTextPayload): string | null {
  const tag = typeof payload.tag === 'string' ? payload.tag.trim() : '';
  return tag.length > 0 ? `#${tag}` : null;
}

/** The place a location pill names. */
export function locationChipText(payload: ChipTextPayload): string | null {
  const place = typeof payload.placeName === 'string' ? payload.placeName.trim() : '';
  return place.length > 0 ? place : null;
}

/**
 * The call to action a link pill carries. The payload schema lets this string
 * be empty (`layers.ts:311`), so an empty one is a reachable document state —
 * the preview draws a chain with no words beside it, and this export declines
 * the layer instead.
 */
export function linkChipText(payload: ChipTextPayload): string | null {
  const cta = typeof payload.ctaText === 'string' ? payload.ctaText.trim() : '';
  return cta.length > 0 ? cta : null;
}

/**
 * The destination a link pill names under the call to action, resolved the
 * way `LinkLayerContent.tsx:19-26` resolves it: the payload's URL has to be a
 * string that parses, and the hostname is what shows. A persisted payload can
 * predate the picker's normalisation — or arrive from a draft or an import —
 * so a URL that will not parse hides the line rather than throwing into the
 * canvas.
 */
export function linkChipHost(payload: ChipTextPayload): string | null {
  if (typeof payload.url !== 'string' || payload.url.length === 0) return null;
  try {
    return new URL(payload.url).hostname || null;
  } catch {
    return null;
  }
}

/**
 * The words a chip shows when the field it reads is absent or empty.
 *
 * The rule all three renderers follow: the sticker keeps its chrome — the
 * pill, the glyph, the mark — and the missing text draws as nothing. No
 * renderer invents a placeholder word, and none prints a formatter's failure
 * text like "Invalid Date". The export declines the layer entirely, because a
 * saved frame should not carry a sticker with nothing written on it; the
 * preview and the published render draw the chrome so the layer stays visible
 * and selectable where the document is composed.
 */
export const EMPTY_CHIP_TEXT = '' as const;

/**
 * The clock string a time sticker shows, formatted the way the picker's own
 * preview formats it. Called where the document is authored so the rendered
 * string can be stored on the payload (`label`) — Snapchat does the same for
 * its info stickers: the Valdi layer hands the native `InfoStickerView` a
 * bound view-model rather than a timestamp to format.
 */
export function formatTimeChip(date: Date, format: 'time' | 'date' | 'datetime'): string {
  return format === 'time'
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : format === 'date'
      ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/**
 * The time a time pill shows.
 *
 * A stored `label` wins: it is the string the author saw when the sticker was
 * placed, so every renderer draws the same clock whatever its host locale
 * would have produced. Without one — a document authored before `label`
 * existed — the same three calls `TimeLayerContent` used to make run here,
 * with the same options, on the same engine the preview runs on. An
 * unparseable `displayTime` is refused rather than drawn as the word
 * "Invalid Date" the preview used to print.
 */
export function timeChipText(payload: ChipTextPayload): string | null {
  const stored = typeof payload.label === 'string' ? payload.label.trim() : '';
  if (stored.length > 0) return stored;
  if (typeof payload.displayTime !== 'string' || payload.displayTime.trim() === '') return null;
  const date = new Date(payload.displayTime);
  if (Number.isNaN(date.getTime())) return null;
  const format = payload.format === 'date' || payload.format === 'datetime' ? payload.format : 'time';
  const text = formatTimeChip(date, format);
  return text.length > 0 ? text : null;
}
