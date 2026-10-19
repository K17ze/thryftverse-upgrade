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
  [key: string]: unknown;
}

/**
 * The frame every sticker pill shares. One table, because the composer applies
 * the same inset and the same label role to all of them: `paddingHorizontal:
 * Space.smMd`, `paddingVertical: Space.sm`, `borderRadius: Radius.md` and the
 * label at `TypographyV2.meta.fontFamily` / `TypographyV2.caption.size` appear
 * in `HashtagLayerContent.tsx:15-20`, `LocationLayerContent.tsx:18-25` and
 * `TimeLayerContent.tsx:24-31`. The numbers behind those names are
 * `designTokens.ts:50,52,91` (12 / 8 / 8) and `typography.v2.ts:184-208`
 * (12px on a 16 line box, tracked 0.15, weight 500).
 */
export const CHIP_GEOMETRY = {
  paddingX: 12,
  paddingY: 8,
  radius: 8,
  fontId: 'Inter_500Medium',
  fontSize: 12,
  lineHeight: 16,
  letterSpacing: 0.15,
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
 * The link pill: a chain and the call to action the person typed.
 *
 * `LinkLayerContent.tsx:16-22` insets this one wider than the others —
 * `paddingHorizontal: Space.md`, `paddingVertical: Space.smMd`, `minWidth: 120`
 * — so the inset belongs to the kind, not to the family. The glyph is
 * `link-outline` at the same metadata size (`:21`), and the text is
 * `payload.ctaText`, which the document stores
 * (`composition/layers.ts:309-314`, default `Link`, at most 40 characters):
 * the export writes what the person wrote, never a label it chose.
 */
export const LINK_CHIP = {
  ...CHIP_GEOMETRY,
  ...CHIP_ROW,
  paddingX: 16,
  paddingY: 12,
  minWidth: 120,
  glyph: 'link-outline',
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
 * The time a time pill shows.
 *
 * The same three calls `TimeLayerContent.tsx:13-18` makes, with the same
 * options, on the same engine the preview runs on — a clock drawn from a
 * different formatter would be a different sticker. An unparseable
 * `displayTime` is refused rather than drawn as the word "Invalid Date" the
 * preview would print.
 */
export function timeChipText(payload: ChipTextPayload): string | null {
  if (typeof payload.displayTime !== 'string' || payload.displayTime.trim() === '') return null;
  const date = new Date(payload.displayTime);
  if (Number.isNaN(date.getTime())) return null;
  const format = payload.format === 'date' || payload.format === 'datetime' ? payload.format : 'time';
  const text = format === 'time'
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : format === 'date'
      ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return text.length > 0 ? text : null;
}
