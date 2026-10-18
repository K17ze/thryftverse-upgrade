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

/** A layer payload, read for the one field a hashtag pill is built from. The
 * index signature is there because that is what a document payload is. */
export interface ChipTextPayload {
  tag?: unknown;
  [key: string]: unknown;
}

/**
 * The hashtag pill, as the composer draws it.
 *
 * - padding 12/8, corner 8, minimum width 80 — `Space.smMd`, `Space.sm` and
 *   `Radius.md` (`src/theme/designTokens.ts:50,52,91`) as applied by
 *   `creator/studio/layers/HashtagLayerContent.tsx:15-19`, which also sets
 *   `minWidth: 80` on the pill.
 * - 12px on a 16 line box, tracked 0.15, in the medium face — the layer asks
 *   for `TypographyV2.meta.fontFamily` (`FontFamily.medium`) at
 *   `TypographyV2.caption.size`; `src/theme/typography.v2.ts:184-208` resolves
 *   those to size 12, line height 16, weight 500, tracking 0.15, and
 *   `HashtagLayerContent.tsx:20` is the mixed request.
 * - the label is the literal `#` followed by the tag — `HashtagLayerContent.tsx:21`.
 *   There is no icon in this sticker, which is why it can be exported at all:
 *   `location`, `time`, `link` and `weather` put an Ionicons glyph in the same
 *   row, and this module has no path data for one.
 */
export const HASHTAG_CHIP = {
  paddingX: 12,
  paddingY: 8,
  radius: 8,
  minWidth: 80,
  fontId: 'Inter_500Medium',
  fontSize: 12,
  lineHeight: 16,
  letterSpacing: 0.15,
} as const;

/** The text a hashtag pill carries, or null when it carries nothing at all. */
export function hashtagChipText(payload: ChipTextPayload): string | null {
  const tag = typeof payload.tag === 'string' ? payload.tag.trim() : '';
  return tag.length > 0 ? `#${tag}` : null;
}
