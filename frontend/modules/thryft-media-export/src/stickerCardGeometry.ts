/**
 * Sticker card geometry — the question box, with no Skia in it.
 *
 * A poster sticker is not always a pill. A question is a card: a prompt line and
 * an input-shaped row beneath it, composed by `QuestionLayerContent.tsx` from
 * `createOverlayStyles(colors)` in `layerContentShared.ts`. Those numbers are
 * published, so they belong here rather than being re-typed where a drawing
 * happens, and keeping this file free of Skia is what lets the export gate and
 * the parity tests read the same table the renderer draws from.
 *
 * Two kinds of number appear below and they are not the same thing.
 *
 *   The document's own colours. `QuestionLayerPayloadSchema`
 *   (`composition/layers.ts:284-290`) stores `backgroundColor` and `textColor`,
 *   and `QuestionPicker.tsx:31-44` always writes them as a pair - six dark
 *   swatches with `TEXT_COLORS[0]` (`pickerShared.tsx:126`, `#ffffff`). The card
 *   carries its own ink, and the server already paints it that way
 *   (`compositionRenderer.ts:1826-1838`).
 *
 *   The chrome. `surface`, `surfaceAlt`, `border`, `textSecondary`, `textMuted`
 *   come from the theme at view time, so an export has to be *given* them -
 *   `OverlayPalette` is that argument. They are not constants in this file on
 *   purpose: `coreTokens.generated.ts` publishes different values for the two
 *   themes, and copying one theme's hexes into the exporter would bake a dark
 *   frame for a person composing in the light one.
 * `stickerCardRenderer.ts`. The numbers are written here as they are written in
 * `stickerChipGeometry.ts` and `textTypography.ts` - this module is a separate
 * package whose dependencies are React, React Native, Nitrogen and Skia, and
 * `src/creator/export/__tests__/stickerCardParity.test.ts` fails if a value here
 * ever stops matching the token or role it names.
 */

/** Colours the caller resolved from its own theme. Field names are the theme's. */
export interface OverlayPalette {
  surface: string;
  surfaceAlt: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
}

/** What a card layer's payload may carry. Everything else on a layer is read by the caller. */
export interface CardTextPayload {
  prompt?: unknown;
  placeholder?: unknown;
  textColor?: unknown;
  backgroundColor?: unknown;
  opacity?: unknown;
  [key: string]: unknown;
}

/**
 * `createOverlayStyles(colors).overlayPill` (`layerContentShared.ts:38-47`):
 * `paddingHorizontal/Vertical: Space.sm`, `borderRadius: Radius.md`,
 * `borderWidth: Stroke.standard`. The card frame, not a family-wide pill value -
 * the pill chips keep their own insets in `stickerChipGeometry.ts`.
 */
export const CARD = {
  paddingX: 8, // Space.sm
  paddingY: 8, // Space.sm
  radius: 8, // Radius.md
  borderWidth: 1, // Stroke.standard
  gap: 8, // Space.sm
} as const;

/**
 * `QuestionLayerContent.tsx:15-24` composes the question box:
 *
 *   minWidth 180 · prompt at `bodyStrong` size over the semibold role with
 *   `marginBottom: Space.sm` · `overlayInputAffordance` (padding `Space.sm + 2`
 *   horizontally, `Space.sm` vertically, `gap: Space.xsSm`, `Radius.md`) holding
 *   a `chatbubbles-outline` at `IconGrammar.metadata`, the placeholder at
 *   `meta.size`, and an `overlaySendHint` circle of 18 with `arrow-up` at
 *   `IconGrammar.badge`.
 *
 * The faces are the ones `textFaces.ts` publishes for the semibold role; the
 * sizes and line boxes are the ones `TypographyV2` publishes for those roles.
 */
export const QUESTION_CARD = {
  ...CARD,
  minWidth: 180, // QuestionLayerContent.tsx:15
  promptFace: 'Inter_600SemiBold', // TypographyV2.bodyStrong.fontFamily -> the published semibold face
  promptSize: 15, // TypographyV2.bodyStrong.size
  promptLineHeight: 21, // TypographyV2.bodyStrong.lineHeight
  affordancePaddingX: 10, // Space.sm + 2, as `overlayInputAffordance` writes it
  affordancePaddingY: 8, // Space.sm
  affordanceGap: 6, // Space.xsSm
  affordanceRadius: 8, // Radius.md
  glyph: 'chatbubbles-outline', // QuestionLayerContent.tsx:19
  glyphSize: 16, // IconGrammar.metadata
  placeholderFace: 'Inter_600SemiBold', // QuestionLayerContent.tsx:20 sets the bodyStrong family at meta size
  placeholderSize: 12, // TypographyV2.meta.size
  placeholderLineHeight: 16, // TypographyV2.meta.lineHeight
  sendHintSize: 18, // layerContentShared.ts:128-135
  sendHintGlyph: 'arrow-up', // QuestionLayerContent.tsx:22
  sendHintGlyphSize: 12, // IconGrammar.badge
} as const;

/**
 * The text a question card can be drawn with. The prompt is what the card is
 * for, so a blank prompt is no card at all - `QuestionPicker.tsx:38` will not
 * even create one. The placeholder may legitimately be blank after editing
 * (`layers.ts:286` sets no minimum), and an empty affordance row is still the
 * row the preview shows, so the card is drawn without it.
 */
export function questionCardTexts(payload: CardTextPayload): { prompt: string; placeholder: string } | null {
  const prompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
  if (!prompt) return null;
  const placeholder = typeof payload.placeholder === 'string' ? payload.placeholder.trim() : '';
  return { prompt, placeholder };
}
