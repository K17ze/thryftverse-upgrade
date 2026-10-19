/**
 * Sticker card geometry — the question box, the poll, the countdown. No Skia in it.
 *
 * A poster sticker is not always a pill. A question is a card: a prompt line and
 * an input-shaped row beneath it. A poll is a card: a question, an optional
 * open-time badge beside it, and a grid of option chips under that. A countdown is
 * a card with its own chrome: an icon-and-label row over a large remaining-time
 * readout. All three are composed from `createOverlayStyles(colors)` in
 * `layerContentShared.ts` (the countdown from its own `countdownStyles`), and
 * those numbers are published, so they belong here rather than being re-typed
 * where a drawing happens. Keeping this file free of Skia is what lets the export
 * gate and the parity tests read the same table the renderer draws from.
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

import { formatCountdownRemaining, formatTimerLabel, remainingUntilMs } from './stickerTimeFormats';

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

/**
 * `VoteLayerContent.tsx:22-45` composes the poll: `overlayPill` at
 * `minWidth: 160` with `gap: Space.sm`, a question in `overlayBodySemibold` -
 * the semibold family at the body role's size - with an `overlayTimerBadge`
 * beside it when `timerMs` is set, then `overlayOption` chips in a wrapping row.
 *
 * The row is two wide, and that follows from the published style rather than from
 * a choice here: a chip is `flex: 1` capped at `maxWidth: '48%'` with `gap:
 * Space.sm` between them, so a third cannot fit in any container
 * (48% + 48% + 8px > 100%). The published render reaches the same shape by
 * dividing the width between at most two columns (`compositionRenderer.ts:1726-1732`),
 * which is the same grid for the two-or-more-per-row case this app can produce
 * (`layers.ts:268` allows two to four options).
 */
export const VOTE_CARD = {
  ...CARD,
  minWidth: 160, // VoteLayerContent.tsx:24
  titleFace: 'Inter_600SemiBold', // layerContentShared.ts:63-67 -> FontFamily.semibold
  titleSize: 14, // layerContentShared.ts:66 -> TypographyV2.body.size
  titleLineHeight: 20, // TypographyV2.body.lineHeight
  optionFace: 'Inter_500Medium', // VoteLayerContent.tsx:41 -> FontFamily.medium
  optionSize: 12, // TypographyV2.caption.size
  optionLineHeight: 16, // TypographyV2.caption.lineHeight
  optionPaddingX: 16, // layerContentShared.ts:82 -> Space.md
  optionPaddingY: 8, // layerContentShared.ts:81 -> Space.sm
  optionRadius: 8, // layerContentShared.ts:78 -> Radius.md
  optionBorderWidth: 1, // layerContentShared.ts:79 -> Stroke.standard
  optionMinWidth: 60, // layerContentShared.ts:84
  optionMaxFraction: 0.48, // layerContentShared.ts:86 -> maxWidth: '48%'
  optionGap: 8, // VoteLayerContent.tsx:38 -> Space.sm
  maxOptionsPerRow: 2, // 48% + 48% + Space.sm exceeds every width the card can have
  timerPaddingX: 8, // layerContentShared.ts:116 -> Space.sm
  timerPaddingY: 2, // layerContentShared.ts:117 -> Space.xxs
  timerRadius: 8, // layerContentShared.ts:115 -> Radius.md
  timerGap: 2, // layerContentShared.ts:113 -> Space.xxs
  timerGlyph: 'timer-outline', // VoteLayerContent.tsx:33
  timerGlyphSize: 12, // IconGrammar.badge
  timerFace: 'Inter_400Regular', // VoteLayerContent.tsx:34 sets TypographyV2.body.fontFamily over overlayLabel
  timerLabelSize: 12, // layerContentShared.ts overlayLabel -> TypographyV2.meta.size
  timerLabelLineHeight: 16, // TypographyV2.meta.lineHeight
} as const;

/**
 * `CountdownLayerContent.tsx:31-38` with its own `countdownStyles` (:42-64):
 * a `Radius.lg` card of `payload.color` with `minWidth: 150`, a `time-outline`
 * at `IconGrammar.badge` in `payload.textColor` beside an uppercase semibold
 * label, and the remaining interval at the screen-title size in the meta family,
 * tabular. The published render draws the same card, the same 12px label with
 * 0.3 tracking and the same 24px readout with 0.5 tracking
 * (`compositionRenderer.ts:1870-1883`), which is the rare case where the two
 * sides agree exactly.
 */
export const COUNTDOWN_CARD = {
  minWidth: 150, // CountdownLayerContent.tsx:47
  // The document's own default, not a palette value: `layers.ts:305` publishes
  // `color: '#C9A46A'` and the published render falls back to the same bronze
  // (`compositionRenderer.ts:1857`, `STICKER_BRONZE`). A legacy layer stored
  // without a colour is painted as the schema says it is, in both renderers.
  defaultBackground: '#C9A46A',
  radius: 12, // layerContentShared is not used here; Radius.lg at designTokens.ts:94
  paddingX: 18, // CountdownLayerContent.tsx:45 -> Space.md + 2
  paddingY: 10, // CountdownLayerContent.tsx:46 -> Space.sm + 2
  labelGap: 2, // :54 marginBottom: Space.xxs
  iconGap: 4, // :53 gap: Space.xs
  glyph: 'time-outline', // :34
  glyphSize: 12, // IconGrammar.badge
  labelFace: 'Inter_600SemiBold', // :56 Typography.family.semibold
  labelSize: 12, // :57 TypographyV2.meta.size
  labelLineHeight: 16, // TypographyV2.meta.lineHeight
  labelTracking: 0.3, // :58
  timeFace: 'Inter_500Medium', // :61 TypographyV2.meta.fontFamily
  timeSize: 24, // :62 TypographyV2.screenTitle.size
  timeLineHeight: 32, // TypographyV2.screenTitle.lineHeight
  timeTracking: 0.5, // :63
} as const;

/**
 * The text a poll can be drawn with. A poll asks a question and offers choices,
 * so a blank question or a set of options whose labels are all blank is not a
 * poll - `VotePicker` will not make one, and `parseStickerOptions`
 * (`compositionRenderer.ts:1619-1629`) drops blank labels on the way to a
 * published frame too. An individual blank label is skipped rather than drawing
 * an empty chip. The badge text is the shared one in `stickerTimeFormats.ts`.
 */
export function voteCardTexts(payload: CardTextPayload): {
  question: string;
  options: Array<{ id: string; label: string }>;
  timerLabel: string;
} | null {
  const question = typeof payload.question === 'string' ? payload.question.trim() : '';
  if (!question) return null;
  const raw = Array.isArray(payload.options) ? payload.options : [];
  const options: Array<{ id: string; label: string }> = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const label = typeof record.label === 'string' ? record.label.trim() : '';
    if (!label) continue;
    options.push({ id: typeof record.id === 'string' ? record.id : `option_${options.length}`, label });
  }
  if (options.length === 0) return null;
  const timerMs = typeof payload.timerMs === 'number' && payload.timerMs > 0 ? payload.timerMs : 0;
  return { question, options, timerLabel: timerMs ? formatTimerLabel(timerMs) : '' };
}

/**
 * The label a countdown can be drawn with, or null when it has none. Split from
 * the readout below so the export gate can ask the one question it needs without
 * asking what time it is.
 */
export function countdownCardLabel(payload: CardTextPayload): string | null {
  const label = typeof payload.label === 'string' ? payload.label.trim() : '';
  return label || null;
}

/**
 * What is left, at an instant the caller supplies: the preview passes "now", an
 * export passes the moment the frame is being made - which is what the published
 * render does (`compositionRenderer.ts:1859-1862`: the canvas ticks, the export
 * bakes). An unreadable end time is a finished countdown, drawn as `00:00:00` by
 * both renderers rather than refused.
 */
export function countdownCardReadout(payload: CardTextPayload, nowMs: number): string {
  const end = typeof payload.endDateTime === 'string' ? payload.endDateTime : '';
  return formatCountdownRemaining(remainingUntilMs(end, nowMs));
}
