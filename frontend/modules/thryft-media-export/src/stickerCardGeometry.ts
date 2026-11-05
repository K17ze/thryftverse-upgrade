/**
 * Sticker card geometry — the question box, the poll, the quiz, the slider, the
 * countdown, the weather. No Skia in it.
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

/** Colours the caller resolved from its own theme. Field names are the theme's.
 *
 * The four `success*` fields are here because a quiz marks its authored answer:
 * `layerContentShared.ts:88-109` paints that row with `successSubtle`, edges it
 * with `successBorder`, writes its label in `successText` and fills an 18px
 * circle with `success`. They are theme fields, not card constants, for the same
 * reason the six above are: the two published themes disagree about them. */
export interface OverlayPalette {
  surface: string;
  surfaceAlt: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  success: string;        // layerContentShared.ts:106 -> colors.success
  successSubtle: string;  // :89 -> colors.successSubtle
  successBorder: string;  // :90 -> colors.successBorder
  successText: string;    // :99 -> colors.successText
  /**
   * The three colours a listing sticker paints with, and the reason they are
   * optional: `palette: colors` (`usePosterDraftExport.ts:127`,
   * `useLookDraftExport.ts:89`) hands this object the whole theme, which already
   * carries them, and `ProductLayerContent.tsx` reaches for them directly -
   * `colors.brand` for a price, `colors.danger` for the fill of a SOLD badge,
   * `colors.dangerText` for the word in it. A caller that passes a theme without
   * them is a caller that cannot paint a price, and the product renderer says so
   * rather than inventing a brand colour of its own.
   */
  brand?: string;         // :69, :72, :90 -> colors.brand
  danger?: string;        // :49 -> colors.danger
  dangerText?: string;    // :43, :90 -> colors.dangerText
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
 * The letter spacing each text role on these cards is set in.
 *
 * A role is a bundle - a family, a size, a line box and a letter spacing - and Thryftverse's overlay
 * roles declare all four (`layerContentShared.ts` reads them straight out of `typography.v2.ts`), which
 * is how the reference applications apply their type too. Pinterest's own components read the whole
 * appearance from the design tokens in one go: `bg0.m` builds a body label with
 * `setTextSize(comp_text_body_200_font_size)`, `setTypeface(REGULAR)`, `setLineHeight(sema_space_500)`,
 * `setEllipsize(END)` and `setLetterSpacing(0.0f)` - the tracking stated explicitly even where the role
 * wants none - and `y4.d` / `y4.e` apply tracking to a run of text as a `MetricAffectingSpan`, `y4.e`
 * dividing a pixel value by the painted text size because Android measures tracking in ems. Snapchat
 * does the same from the other side: `CropButtonsContainer` gives its label
 * `setTextAppearance(<one style resource>)` and then bounds it with `setMaxWidth(<one dimension
 * resource>)` plus `setMaxLines(2)`. A card renderer that inherits a letter-spacing default instead of
 * naming the role's value is drawing a narrower card than the one the author was looking at, and it
 * ellipsises at a different word.
 *
 * These three constants are the tracking `typography.v2.ts` publishes for the roles the sticker cards
 * actually use. Text whose component declares no role at all - `QuestionLayerContent.tsx:26` and
 * `EmojiSliderLayerContent.tsx:25` set family and size inline - is left untracked here, because that is
 * what the preview renders.
 *
 * These mirrors are checked against the live theme by `stickerCardParity.test.ts`, which
 * compares every value below to `TypographyV2.<role>.letterSpacing` — if the tracking curve
 * moves without moving both sides, the export suite fails. The comments are keyed to the
 * curve's published size anchors rather than line numbers, which drift.
 */
export const BODY_TEXT_TRACKING = 0.04; // typography.v2 tracking curve: +0.0030em at 14pt (body), the role `overlayBody` and `overlayBodySemibold` carry
export const META_TEXT_TRACKING = 0.54; // typography.v2 tracking curve: +0.0450em at 12pt (meta) — lifted 2026-11-04 (wave-34 item 12, EBAY-006 small-text legibility), the role `overlayLabel` carries
export const CAPTION_TEXT_TRACKING = 0.54; // typography.v2 tracking curve: +0.0450em at 12pt (caption) — same lift, the role `overlayOptionText` carries

/**
 * `QuestionLayerContent.tsx:15-24` composes the question box:
 *
 *   minWidth 180 · prompt at `bodyStrong` size over the semibold role,
 *   `textAlign: 'center'`, with `marginBottom: Space.sm` · `overlayInputAffordance`
 *   (padding `Space.sm + 2` horizontally, `Space.sm` vertically, `gap: Space.xsSm`,
 *   `Radius.md`) holding a `chatbubbles-outline` at `IconGrammar.metadata`, the
 *   placeholder at `meta.size` with `numberOfLines={1}`, and an `overlaySendHint`
 *   circle of 18 with `arrow-up` at `IconGrammar.badge`.
 *
 * The two text limits are the component's, and both renderers follow them: the prompt
 * has no line limit so a card grows to the lines it needs, and the hint is clamped to
 * one line because the row that holds it is one meta line box tall.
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
  promptTracking: BODY_TEXT_TRACKING, // layerContentShared.ts:63-67 -> overlayBodySemibold, the role QuestionLayerContent.tsx:23 applies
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
  titleTracking: BODY_TEXT_TRACKING, // :63-67 overlayBodySemibold is the role VoteLayerContent.tsx:28 applies
  optionFace: 'Inter_500Medium', // VoteLayerContent.tsx:39 -> FontFamily.medium over overlayLabel
  optionSize: 12, // TypographyV2.caption.size
  optionLineHeight: 16, // TypographyV2.caption.lineHeight
  optionTracking: META_TEXT_TRACKING, // :53-57 overlayLabel is the role VoteLayerContent.tsx:39 applies, with `numberOfLines={1}`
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
  timerFace: 'Inter_400Regular', // VoteLayerContent.tsx:32 sets TypographyV2.body.fontFamily over overlayLabel
  timerLabelSize: 12, // layerContentShared.ts overlayLabel -> TypographyV2.meta.size
  timerLabelLineHeight: 16, // TypographyV2.meta.lineHeight
  timerLabelTracking: META_TEXT_TRACKING, // :53-57 the label keeps overlayLabel's tracking; only its family is changed
} as const;

/**
 * `CountdownLayerContent.tsx` with its own `countdownStyles` (:44-66): a `Radius.lg` card of
 * `payload.color` with `minWidth: 150`, a `time-outline` at `IconGrammar.badge` in `payload.textColor`
 * beside an uppercase semibold label, and the remaining interval at the screen-title size in the meta
 * family, tracked 0.5 and set in tabular figures.
 *
 * This is the one card whose text changes while it is on screen, so the tabular setting is not a
 * flourish: with proportional figures the same interval is a different width every second, and a card
 * measured for `00:00:00` is not measured for the string a renderer actually draws. The published frame
 * reads these same numbers through `blockLines`/`roomFor` with `{ tabularFigures: true }`
 * (`compositionRenderer.ts`, `case 'countdown'`), and the exported file through `fontFeatures` on its
 * paragraph — both from `timeTabular` here.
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
  timeTabular: true, // :64 `fontVariant: ['tabular-nums']` — the interval is one width per digit, not one per glyph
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

/**
 * `QuizLayerContent.tsx:15-40` composes the quiz: `overlayPill` at `minWidth: 180`
 * with `gap: Space.smMd` between two blocks — an emoji at the section-title size
 * beside a question in the body style set in the section-title face, then a column
 * of `overlayOption` rows. Each row is `flex: 0` with `maxWidth: '100%'`
 * overriding the chip's 48% cap (`:27`), so a quiz option spans the card, and the
 * row whose id is `correctOptionId` takes `overlayOptionCorrect` plus the 18px
 * `overlayCorrectBadge` with a 12px mark in `colors.surface`.
 *
 * The published render draws the same card from the same numbers
 * (`compositionRenderer.ts:1823-1867`: 8px padding, a 12px gap between the header
 * and the list, 16px option insets, a 9-unit radius badge, a 12-unit mark), which
 * is what makes this a parity table rather than a second opinion.
 *
 * The mark itself is drawn as two strokes, not a glyph: `stickerGlyphs.ts:61-68`
 * carries six icons and none of them is a check. The published render draws it as
 * a path too (`compositionRenderer.ts:1482`), so both renderers reach the same
 * mark without either inventing a font table entry nobody has verified.
 */
export const QUIZ_CARD = {
  ...CARD,
  minWidth: 180, // QuizLayerContent.tsx:15
  headGap: 12, // :15 gap: Space.smMd between the header row and the option list
  emojiGap: 8, // :17 gap: Space.sm between the emoji and the question
  // The document's own default: `layers.ts:289` publishes `emoji: '🎯'`, and the
  // published render falls back to the same character (`compositionRenderer.ts:1825`).
  defaultEmoji: '🎯',
  emojiSize: 16, // QuizLayerContent.tsx:18 -> TypographyV2.sectionTitle.size
  questionFace: 'Inter_600SemiBold', // :19 sets TypographyV2.sectionTitle.fontFamily over overlayBody
  questionSize: 14, // layerContentShared.ts:61 -> TypographyV2.body.size
  questionLineHeight: 20, // TypographyV2.body.lineHeight
  questionTracking: BODY_TEXT_TRACKING, // :58-62 overlayBody is the role `:20` applies, tracking included
  optionPaddingX: 16, // layerContentShared.ts:82 -> Space.md
  optionPaddingY: 8, // :81 -> Space.sm
  optionRadius: 8, // :78 -> Radius.md
  optionBorderWidth: 1, // :79 -> Stroke.standard
  optionGap: 8, // QuizLayerContent.tsx:21 -> Space.sm between the rows
  optionFace: 'Inter_400Regular', // layerContentShared.ts:94 -> TypographyV2.body.fontFamily at caption size
  optionSize: 12, // :95 -> TypographyV2.caption.size
  optionLineHeight: 16, // TypographyV2.caption.lineHeight
  optionTracking: CAPTION_TEXT_TRACKING, // :92-99 overlayOptionText is the role QuizLayerContent.tsx:31 applies
  correctFace: 'Inter_500Medium', // :100 overlayOptionTextCorrect sets TypographyV2.meta.fontFamily
  badgeSize: 18, // :102-109 overlayCorrectBadge: 18x18 at Radius.full
  badgeMarkSize: 12, // QuizLayerContent.tsx:35 -> IconGrammar.badge
  badgeMarkWeight: 2, // the mark is stroked at the same weight the badge's ring would carry
} as const;

/**
 * The text a quiz can be drawn with. It asks a question and offers answers, so a
 * blank question or a set of options whose labels are all blank is not a quiz -
 * `QuizPicker.tsx` will not build one, and `parseStickerOptions`
 * (`compositionRenderer.ts:1619-1629`) drops blank labels on the way to a
 * published frame. An option id that matches nothing any more marks no row: the
 * card is drawn without a correct mark rather than inventing one.
 */
export function quizCardTexts(payload: CardTextPayload): {
  question: string;
  emoji: string;
  options: Array<{ id: string; label: string }>;
  correctOptionId: string;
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
  const emoji = typeof payload.emoji === 'string' && payload.emoji.length > 0 ? payload.emoji : QUIZ_CARD.defaultEmoji;
  const correctOptionId = typeof payload.correctOptionId === 'string' ? payload.correctOptionId : '';
  return { question, emoji, options, correctOptionId };
}

/**
 * `EmojiSliderLayerContent.tsx:14-27` composes the slider: `overlayPill` at
 * `minWidth: 200`, a question in `overlayBodySemibold` - the semibold family at
 * the body role's size - centred with `marginBottom: Space.smMd`, then a row with
 * `gap: Space.smMd` holding the emoji at the display role's size, `overlayTrack`
 * (height 6 at `Radius.full`, `colors.surfaceAlt`) filled from its left edge to
 * 50% in `payload.sliderColor`, `overlayThumb` (14px at `Radius.full`, filled with
 * `colors.textPrimary`, bordered 2px in the slider colour) sitting at the fill's
 * end, and an optional end label at the meta size in the display face.
 *
 * The rest position is 50%, and that is not a choice: the preview's fill width is
 * `width: '50%'` (`:20`) and the thumb is `left: '50%'` with `marginLeft: -7`
 * (`:157-158`), and the published render bakes the same half (`compositionRenderer
 * .ts:2043-2045`). A person drags the thumb when they answer; a frame records the
 * card as it was composed.
 */
export const EMOJISLIDER_CARD = {
  ...CARD,
  minWidth: 200, // EmojiSliderLayerContent.tsx:14
  headingGap: 12, // :16 marginBottom: Space.smMd
  rowGap: 12, // :17 gap: Space.smMd
  // `layers.ts:305,307` publishes `emoji: '😍'` and `sliderColor: '#C9A46A'`;
  // `compositionRenderer.ts:2021,2023` falls back to the same pair. A payload that
  // never went through the schema is drawn as the schema says it is, in both
  // renderers.
  defaultEmoji: '😍',
  defaultSliderColor: '#C9A46A',
  emojiSize: 32, // :18 -> TypographyV2.display.size
  headingFace: 'Inter_600SemiBold', // layerContentShared.ts:65 -> FontFamily.semibold
  headingSize: 14, // :66 -> TypographyV2.body.size
  headingLineHeight: 20, // TypographyV2.body.lineHeight
  headingTracking: BODY_TEXT_TRACKING, // :63-67 overlayBodySemibold is the role EmojiSliderLayerContent.tsx:17 applies
  trackHeight: 6, // layerContentShared.ts:145
  trackRadius: 3, // :146 -> Radius.full over a 6px box
  thumbSize: 14, // :150-151
  thumbBorderWidth: 2, // :155
  fillFraction: 0.5, // :20 width: '50%'
  endLabelFace: 'Inter_700Bold', // :24 sets TypographyV2.display.fontFamily at the meta size
  endLabelSize: 12, // :24 -> TypographyV2.meta.size
  endLabelLineHeight: 16, // TypographyV2.meta.lineHeight
} as const;

/**
 * The text a slider can be drawn with, or null when it has none. A slider asks
 * something; a blank question is not a slider and `EmojiSliderPicker` will not
 * make one. An end label is optional by the schema (`layers.ts:306` defaults it to
 * `''`), so its absence is drawn - it is what the preview shows too.
 */
export function emojiSliderCardTexts(payload: CardTextPayload): {
  question: string;
  emoji: string;
  endLabel: string;
  sliderColor: string;
} | null {
  const question = typeof payload.question === 'string' ? payload.question.trim() : '';
  if (!question) return null;
  const emoji = typeof payload.emoji === 'string' && payload.emoji.length > 0 ? payload.emoji : EMOJISLIDER_CARD.defaultEmoji;
  const endLabel = typeof payload.endLabel === 'string' ? payload.endLabel.trim() : '';
  const authored = typeof payload.sliderColor === 'string' ? payload.sliderColor.trim() : '';
  return { question, emoji, endLabel, sliderColor: authored || EMOJISLIDER_CARD.defaultSliderColor };
}

// The tracking a *role* carries is declared once, in `BODY_TEXT_TRACKING`,
// `META_TEXT_TRACKING` and `CAPTION_TEXT_TRACKING`, above the first card that uses them, and each
// card below names one of those three **only where its component applies that role** -
// `layerContentShared.ts`'s `overlayLabel`, `overlayBody`, `overlayBodySemibold`, `overlayAccent`
// or `overlayOptionText`. Where a component instead names individual fields on a plain style object
// - the family and the size of a role, and nothing else - the tracking it declares is none, and the
// card says `0`. React Native carries `letterSpacing` as `Float.NaN` until a style names it
// (`node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/views/text/TextAttributeProps.kt:81`)
// and installs a tracking span only for a number (`TextLayoutManager.kt:292-294`), and the copy of
// that library shipped inside Coinbase declares the prop's default as `0.0f`
// (`@Rf.a(defaultFloat = 0.0f, name = "letterSpacing")` on `ReactTextViewManager.setLetterSpacing`).
// Snapchat applies the same distinction imperatively in its caption renderer - it reads the tracking
// its caption style carries and writes it only when it differs from what the view already has
// (`CaptionCarouselTextView.a`, read out of `snapchat-base.apk` through REA) - and treats a null one
// as `0.0f` (`defpackage/j5l.java:471`). A label named from two fields is drawn from two fields.

/**
 * The weather sticker composes itself, not through `createOverlayStyles`
 * (`WeatherLayerContent.tsx:14-29`): `paddingHorizontal: Space.md` and
 * `paddingVertical: Space.smMd` instead of the `Space.sm` insets the other cards
 * take, `Radius.md` corners, **no border at all**, `minWidth: 120`, and a
 * background of `payload.backgroundColor` or `colors.mediaOverlayScrim`. The glyph
 * is at the price-list role's size and the two text lines name the meta face at
 * the caption and meta sizes on a plain object, the second one composited at 70%.
 * **No letter spacing is named on either line**, so this export applies none -
 * the two fields the component names are the two fields the words are set with.
 *
 * Both lines carry `numberOfLines: 1` (`:25,29`), so this card is the one where
 * truncation is part of the shape: a long condition or a long place is ellipsised
 * inside the row, and the card does not grow to fit it. The published render makes the
 * same cut now: `stickerTextMetrics.ts` reads the advances of the font the API ships and
 * cuts at a word with this ellipsis, and `stickerTextRaster.ts` sets the words that fit.
 * What the three surfaces still cannot agree on is the weight - the meta role asks for
 * 500 Medium and no 500 face is bundled - which `stickerTextRaster.ts` records. The
 * export's fallback ground is `CHIP_SCRIM.background`, which `stickerCardParity
 * .test.ts` already pins to the media scrim this component falls back to, so a
 * card with no authored ground is framed in the same colour in both places without
 * the exporter being handed a theme value it has no need of.
 */
export const WEATHER_CARD = {
  paddingX: 16, // WeatherLayerContent.tsx:18 -> Space.md
  paddingY: 12, // :19 -> Space.smMd
  radius: 8, // :20 -> Radius.md
  minWidth: 120, // :22
  gap: 8, // :17 gap: Space.sm between the glyph and the text block
  textGap: 2, // :24 gap: Space.xxs between the condition line and the location line
  // `layers.ts:360,361` publish `emoji: '☀️'` and `textColor: '#ffffff'`;
  // `compositionRenderer.ts` falls back to the same glyph. A payload that
  // never went through the schema is drawn as the schema says it is.
  defaultEmoji: '☀️',
  defaultTextColor: '#ffffff',
  emojiSize: 20, // :23 -> TypographyV2.priceList.size (typography.v2.ts:237); the server uses 20u too
  mainFace: 'Inter_500Medium', // :25 names TypographyV2.meta.fontFamily over TypographyV2.caption.size
  mainSize: 12, // :25 -> TypographyV2.caption.size
  mainLineHeight: 16, // TypographyV2.caption.lineHeight, in the meta face
  mainTracking: 0, // :25 names a family and a size and no letter spacing, so the words carry none
  locationFace: 'Inter_500Medium', // :29 -> TypographyV2.meta.fontFamily named beside the meta size
  locationSize: 12, // :29 -> TypographyV2.meta.size
  locationLineHeight: 16, // TypographyV2.meta.lineHeight
  locationTracking: 0, // :29 names the same two fields; the tracking the meta role carries is not one of them
  locationOpacity: 0.7, // :29 opacity: 0.7
} as const;

/**
 * The text a weather sticker can be drawn with, or null when it has none. The
 * schema requires a condition (`layers.ts:357-358`), so the case this guards is a
 * payload that never went through it: a hand-authored or imported document with
 * neither a temperature nor a condition has nothing to say, and a card holding an
 * empty text block is not a sticker.
 *
 * The temperature is rounded to whole degrees, which is what the published render
 * does (`compositionRenderer.ts:2002`) and what the preview now does with it:
 * a weather sticker is a statement about conditions, and `22° Rainy` and `23°
 * Rainy` are the two readings a person can act on. A value with no degree in it
 * draws the condition alone, again as the published render does.
 */
export function weatherCardTexts(payload: CardTextPayload): {
  mainLine: string;
  locationName: string;
  emoji: string;
  textColor: string;
  backgroundColor: string | null;
} | null {
  const condition = typeof payload.condition === 'string' ? payload.condition.trim() : '';
  const temperature = typeof payload.temperature === 'number' && Number.isFinite(payload.temperature)
    ? Math.round(payload.temperature)
    : null;
  const mainLine = `${temperature !== null ? `${temperature}°` : ''} ${condition}`.trim();
  if (!mainLine) return null;
  const locationName = typeof payload.locationName === 'string' ? payload.locationName.trim() : '';
  const emoji = typeof payload.emoji === 'string' && payload.emoji.length > 0 ? payload.emoji : WEATHER_CARD.defaultEmoji;
  const textColor = typeof payload.textColor === 'string' && payload.textColor.trim()
    ? payload.textColor.trim()
    : WEATHER_CARD.defaultTextColor;
  const authored = typeof payload.backgroundColor === 'string' ? payload.backgroundColor.trim() : '';
  return { mainLine, locationName, emoji, textColor, backgroundColor: authored || null };
}

/**
 * The mention pill: `MentionLayerContent.tsx:13-15` is `createOverlayStyles`'s `overlayPill` -
 * `Radius.md` corners, `Stroke.standard` edge, the theme's surface - with its own insets (`Space.smMd`
 * across, `Space.xs` down) and the handle in `overlayBodySemibold`.
 *
 * `overlayBodySemibold` is the **body role at the semibold weight**, and it publishes the role's
 * tracking with it (`layerContentShared.ts:67-72` sets `letterSpacing: TypographyV2.body.letterSpacing`,
 * which is −0.2 at `typography.v2.ts:158-163`). A handle set without it is a wider string than the one
 * the author saw on the canvas, and the pill around it is the wrong width because the pill is sized from
 * the handle. This is the same rule the poll's option labels and the countdown's readout follow: a role
 * is applied whole, or the two renderers of one document are drawing two different strings.
 *
 * The row that holds the handle centres its child (`overlayPill`'s `justifyContent`/`alignItems`), and the
 * handle itself declares no alignment - so a handle long enough to wrap keeps its lines left-aligned and
 * puts the block on the card's axis. Both renderers follow that: the exported file sets a left-aligned
 * paragraph and centres it by its measured width (`stickerCardRenderer.ts:1016-1018,1043`), and the
 * published frame centres the block it measured.
 *
 * It declares no minimum width, so the box is the one the person placed, never smaller, grown only when
 * what it carries will not fit inside it. An avatar beside the handle - what the reference applications
 * put in a mention sticker - is not drawn here or on the canvas today, and this module does not fetch. It
 * is recorded as the difference, not invented into a placeholder.
 */
export const MENTION_CARD = {
  ...CARD,
  paddingX: 12, // MentionLayerContent.tsx:13 -> Space.smMd, overriding overlayPill's Space.sm
  paddingY: 4, // :13 -> Space.xs
  textFace: 'Inter_600SemiBold', // :15 -> overlayBodySemibold (layerContentShared.ts:69)
  textSize: 14, // :15 -> TypographyV2.body.size
  textLineHeight: 20, // TypographyV2.body.lineHeight
  textTracking: BODY_TEXT_TRACKING, // :15 -> overlayBodySemibold's letterSpacing -> TypographyV2.body.letterSpacing (-0.2)
  // The frame's substitute for a payload with no handle (`compositionRenderer.ts`, `case 'mention'`).
  // The schema requires one (`layers.ts:263-266`), so it only ever applies to a document that skipped
  // the schema - and both renderers say the same thing.
  unknownHandle: 'user',
} as const;

/**
 * The handle to draw, or null when the payload names nobody. A mention exists to
 * point at an account, so a payload with neither a username nor anything that could
 * become one is not a mention - and unlike the other cards this one has no visible
 * text it could fall back to that would mean anything to the person reading it.
 */
export function mentionCardTexts(payload: CardTextPayload): { handle: string } | null {
  const username = typeof payload.username === 'string' ? payload.username.trim() : '';
  if (!username) return null;
  return { handle: `@${username.replace(/^@+/, '')}` };
}

/**
 * The music sticker. `MusicLayerContent.tsx:16-73` is a row inside a scrim: 12pt
 * insets on both axes (`Space.smMd`), `Radius.lg`, `colors.mediaOverlayScrim` -
 * the same published constant the chip scrim uses (`coreTokens.generated.ts:59,109`
 * are byte-identical across themes), so no palette field is needed for it - and a
 * 160pt floor below which the row would not fit its own tile, name and affordance.
 *
 * The tile is 40pt with `Radius.sm` corners. When the payload carries an
 * `artworkUrl` the preview paints the artwork into it (`:31-43`, cover fit); when
 * it does not, the preview paints a bronze tile with a music note in it (`:44-53`,
 * `rgba(201,164,106,0.2)` under `IconSize.sm` worth of `musical-notes` at
 * `rgba(201,164,106,0.8)`). The published frame has no image embedding for a
 * sticker - `compositionRenderer.ts:2032-2033` always draws the bronze tile, and
 * the only image the renderer embeds is a buffer it already holds
 * (`compositionRenderer.ts:361-367`). So the export draws the artwork the document
 * carries, and the tile when it does not: what it never does is draw a tile over
 * an artwork the author picked. The gap between the exported frame and the
 * published one for a payload with artwork is a real difference between the two
 * renderers and is left named here rather than hidden by dropping the artwork.
 *
 * Both text lines are set in `meta.fontFamily` at 12pt with a 16 leading - the
 * name mixes the meta face with `caption.size` (`:56`), and both roles resolve to
 * the same size and leading, so the export names 12/16 once. Neither line carries
 * a letter-spacing override, so the export applies none. Both are `numberOfLines:
 * 1`, so both are ellipsised. The play affordance is a 22pt circle in
 * `scrimTextTertiary` with a 12pt `play` glyph in `scrimTextPrimary`
 * (`:65-73`), and the column between the two ends takes what the row has left
 * (`flex: 1` at `:55`), which is what the layout below computes rather than asks.
 */
export const MUSIC_CARD = {
  paddingX: 12, // :21 -> Space.smMd
  paddingY: 12, // :22 -> Space.smMd
  radius: 12, // :23 -> Radius.lg
  minWidth: 160, // :25
  gap: 12, // :20 -> Space.smMd between the tile, the name and the affordance
  tile: 40, tileRadius: 4, // :35-37, :47-49
  tileFill: 'rgba(201,164,106,0.2)', // :49, literal in the component
  tileGlyph: 'rgba(201,164,106,0.8)', // :52
  tileGlyphSize: 16, // :52 -> IconGrammar.metadata = IconSize.sm (iconTokens.ts:55)
  playDiameter: 22, // :66-67
  playFill: 'rgba(255,255,255,0.60)', // :69 -> scrimTextTertiary (coreTokens.generated.ts:56,106)
  playGlyph: '#FFFFFF', // :72 -> scrimTextPrimary, the same published value CHIP_SCRIM.text holds
  playGlyphSize: 12, // :72 -> IconGrammar.badge = IconSize.micro (iconTokens.ts:51)
  textFace: 'Inter_500Medium', // :56, :60 -> TypographyV2.meta.fontFamily
  titleSize: 12, titleLineHeight: 16, // :56 -> meta face at caption.size; both roles are 12/16
  artistSize: 12, artistLineHeight: 16, // :60 -> meta 12/16
  textTracking: 0, // :56, :60 name the meta family and a size on a plain object; neither names a tracking
  textGap: 2, // :55 -> Space.xxs between the two lines
  secondaryText: 'rgba(255,255,255,0.88)', // :60 -> scrimTextSecondary (coreTokens.generated.ts:55,105)
} as const;

/**
 * The words the sticker carries. A track name is required by the document
 * (`layers.ts:423`), and an artist is optional (`:424` defaults to empty) and its
 * absence is drawn, not refused. The published renderer substitutes the word
 * "Track" for a payload with no name (`compositionRenderer.ts:2024`); a name the
 * author never wrote is not a track, so the export declines instead.
 */
export function musicCardTexts(payload: CardTextPayload): { title: string; artist: string } | null {
  const title = typeof payload.trackName === 'string' ? payload.trackName.trim() : '';
  if (!title) return null;
  const artist = typeof payload.artistName === 'string' ? payload.artistName.trim() : '';
  return { title, artist };
}

/**
 * The look pill. `LookLayerContent.tsx:13-19` is the overlay pill the shared
 * `createOverlayStyles` builds - `Space.sm` insets, `Radius.md`, a 1pt edge in
 * `colors.border` - with a row in it: `Space.xs` between the shirt glyph and the
 * caption, the glyph at `IconGrammar.badge`, the caption in the meta face at 12/16
 * ellipsised at one line (`:17` names `FontFamily.medium`, and
 * `typography.v2.ts:190` sets the meta family to the same face, so the override says
 * nothing the base style does not already).
 *
 * `compositionRenderer.ts:2175-2179` draws the same construction - `pill(STICKER_SURFACE)`
 * plus `centeredRow('shirt', 12u, caption, 12u, STICKER_TEXT, 4u)` - so on this sticker the
 * preview, the export and the published frame agree without being coordinated. A look carries
 * a `snapshotImageUrl` (`layers.ts:271`) that is the collection's own photo, but no renderer
 * draws a look as an image: the component draws the pill and the frame draws the pill, so the
 * export does not invent a third thing. It is listed in the geometry table because the export
 * has to know the caption is not the photo, and why.
 *
 * A caption is optional in the document (`layers.ts:270` defaults it to empty) and its absence
 * is drawn, not refused: the component's fallback is the phrase 'View look' (`:17`) and the
 * published frame's is the same phrase (`:2176`).
 */
export const LOOK_CARD = {
  ...CARD,
  paddingX: 8, // layerContentShared.ts:43 -> Space.sm
  paddingY: 8, // :44 -> Space.sm
  gap: 4, // LookLayerContent.tsx:14 -> Space.xs, and compositionRenderer.ts:2178's 4u
  glyphSize: 12, // :16 -> IconGrammar.badge = IconSize.micro (iconTokens.ts:51)
  textFace: 'Inter_500Medium', // :17 -> overlayLabel (layerContentShared.ts:55) at meta 12/16
  textSize: 12, // :56 -> TypographyV2.meta.size
  textLineHeight: 16, // typography.v2.ts:187 -> meta.lineHeight
  textTracking: META_TEXT_TRACKING, // :17 -> meta's letter spacing, included in the style
  noCaption: 'View look', // LookLayerContent.tsx:17, compositionRenderer.ts:2176
} as const;

/** The caption to draw. Never absent: a look with no caption still says 'View look'. */
export function lookCardTexts(payload: CardTextPayload): { caption: string } {
  const caption = typeof payload.snapshotCaption === 'string' ? payload.snapshotCaption.trim() : '';
  return { caption: caption || LOOK_CARD.noCaption };
}

/**
 * The product sticker. `ProductLayerContent.tsx` paints one of three things, in the order it
 * tests them, and the export draws all three:
 *
 * - a listing photo with a scrim strip over its bottom edge (`:27-64`, styles at `:115-144`):
 *   the photo fills the box at `Radius.md` with no insets and no border, the strip is
 *   `rgba(0,0,0,0.55)` with `Space.xs` insets and a `Space.xxs` gap, and it carries the title
 *   and the price - the title in `overlayLabel` recoloured to the published scrim ink (`:51`)
 *   and the price in `overlayPrice` overridden to the meta size (`:58`), in `colors.brand`,
 *   or `colors.dangerText` once the listing is sold and `colors.scrimTextTertiary` when it
 *   was taken;
 * - a hotspot capsule (`:74-93`): a stadium-shaped pill - `Radius.full` on a bounded box is
 *   that pill - with `Space.smMd`/`Space.sm` insets, a 7pt dot filled in `colors.textPrimary`
 *   under a 1pt `colors.brand` edge, and the label and price `Space.sm` apart;
 * - a pill with a bag glyph (`:95-112`): the shared overlay pill, the title in the **regular**
 *   face because `:104` overrides `overlayLabel`'s family with `TypographyV2.body.fontFamily`
 *   (`typography.v2.ts:164`) while keeping its 12pt size, and the price *below* it in
 *   `overlayPrice` - the meta family at `body.size`, 14/20 - in `colors.brand`, in
 *   `colors.dangerText` when sold and `colors.textMuted` when the listing was deleted (`:107`).
 *
 * Every price on all three shapes is set through `overlayPrice`, which is where the tabular
 * figures come from and - because the style names no letter spacing - why an amount draws
 * untracked: see `priceTracking` below.
 *
 * The published frame draws all three: `compositionRenderer.ts` reads the listing's own photo
 * through a media receipt (`fetchListingPhoto`) and embeds it under the same strip drawn here, so
 * the photo shape is no longer something only this module and the component know. The money on
 * all four surfaces - component, exported file, published frame, posted sticker - is one rule,
 * `listingPriceText` below: the field is `snapshotPriceGbp` (`layers.ts:262`), the amount is
 * stored in pounds, and pence and grouping are part of it, so a £3.49 listing reads £3.49
 * everywhere it is printed.
 *
 * A title is optional in the document (`layers.ts:254` defaults it to empty) and its absence is
 * drawn: the component falls back to 'Listing' (`:40`, `:87`) and the frame falls back to the
 * same word (`:2140`).
 */
export const PRODUCT_CARD = {
  ...CARD,
  radius: 8, // :100 -> Radius.md on the photo; overlayPill's Radius.md on the pill
  // The photo. It fills the box the sticker was placed in (`:102-103` are 100% both ways).
  /* The inks for what sits on that fixed ground. `scrimTextPrimary` is what the SOLD badge on
   * the same photograph paints with (`colors.scrimTextPrimary`) and what `mediaOverlayScrim` is
   * paired with everywhere else in this editor; the muted line is `scrimTextTertiary`, which the
   * component now uses for a listing that has been taken. Both are published identically for
   * both themes (`coreTokens.generated.ts:54,104` and `:56,106`), which is the only reason a
   * renderer may pin a colour instead of taking it from the caller's palette. The *price* stays
   * a palette colour, because the component keeps it `overlayAccent` - brand while active,
   * `dangerText` once sold - and this export follows the document rather than the frame's fixed
   * chrome.
   *
   * The `:NN` references in this table point at `ProductLayerContent.tsx` as it was before its
   * listing-photo inks and its availability word were changed. The names beside them -
   * `imageOverlay`, `soldBadge`, `overlayRow` - are what to search for. */
  stripInk: '#FFFFFF', // coreTokens.generated.ts:54,104 -> scrimTextPrimary, the same published value `CHIP_SCRIM.text` pins
  stripMutedInk: 'rgba(255,255,255,0.60)', // :56,106 -> scrimTextTertiary
  stripFill: 'rgba(0,0,0,0.55)', // `imageOverlay`'s own literal, 55% of black
  stripPadding: 4, // :116-117 -> Space.xs
  stripGap: 2, // :118 -> Space.xxs
  stripTextFace: 'Inter_500Medium', // :39, :43 -> overlayLabel at meta 12/16
  stripTextSize: 12,
  stripTextLineHeight: 16,
  stripTextTracking: META_TEXT_TRACKING,
  soldBadgeRadius: 4, // :124 -> Radius.sm
  soldBadgeInset: 8, // :122-123 -> Space.sm from the top and right edges of the photo
  soldBadgePaddingX: 8, // :125 -> Space.sm
  soldBadgePaddingY: 2, // :126 -> Space.xxs
  // The hotspot capsule.
  hotspotPaddingX: 12, // :60 -> Space.smMd, overriding overlayPill's Space.sm
  hotspotPaddingY: 8, // :60 -> Space.sm
  hotspotGap: 8, // :60 -> Space.sm, and compositionRenderer.ts:2152's 8u
  dotDiameter: 7, // :65 -> a 7x7 view at Radius.full
  hotspotTextFace: 'Inter_500Medium', // :66, :70 -> overlayLabel at meta 12/16
  hotspotTextSize: 12,
  hotspotTextLineHeight: 16,
  hotspotTextTracking: META_TEXT_TRACKING,
  // The pill.
  pillPaddingX: 8, // layerContentShared.ts:43
  pillPaddingY: 8, // :44
  pillRowGap: 4, // :51 -> overlayRow gap Space.xs
  glyphSize: 12, // ProductLayerContent.tsx:86 -> IconGrammar.badge
  titleFace: 'Inter_400Regular', // :87 -> body.fontFamily (typography.v2.ts:164), size kept at meta 12
  titleSize: 12,
  titleLineHeight: 16,
  // :87 overrides only the family on `overlayLabel`; the style the title is set in - its line box
  // and its tracking - is still the meta one.
  titleTracking: META_TEXT_TRACKING,
  priceFace: 'Inter_500Medium', // layerContentShared.ts:83-88 -> overlayPrice keeps the meta family
  priceSize: 14, // :86 -> TypographyV2.body.size is 14, not 15 - a point the pill carried for no reason
  priceLineHeight: 20, // typography.v2.ts:161 -> body.lineHeight
  /* `overlayPrice` is *not* the meta role applied whole: the style object names a colour, the meta
   * family, the body size and the tabular flag, and declares no `letterSpacing`, so the price it
   * paints is untracked on the canvas. `priceTracking` used to carry the meta role's 0.15 anyway,
   * which drew every amount wider than the one the author saw — the strip price and the hotspot
   * price inherited it through `stripTextTracking`/`hotspotTextTracking`, and `stickerCardParity
   * .test.ts` records where those two runs are still drawn. */
  priceTracking: 0, // :83-88 -> overlayPrice names four fields and no letterSpacing
  /* The money flag, read by all three shapes wherever an amount is painted. `overlayPrice` carries
   * `fontVariant: ['tabular-nums']` (`layerContentShared.ts:87`) because the design system makes that
   * setting a property of every money role (`typography.v2.ts:279-283`, `:306-308`;
   * `designTokens.ts:444-475`), and the marketplace sets it on this same listing's price on the browse
   * card (`browseStyles.ts:295`). A title is measured once; a price is measured *per glyph* unless the
   * digits share a column, so without this flag the exported file reserves a different width for
   * `£1,234.75` than the composer drew, exactly the drift `COUNTDOWN_CARD.timeTabular` (:254) exists to
   * prevent on the one other card whose text is a number. */
  priceTabular: true,
  // The words. Both renderers say these, in the same order (`:44`, `:91` and
  // compositionRenderer.ts:2146).
  soldWord: 'SOLD',
  unavailableWord: 'UNAVAILABLE',
  noTitle: 'Listing',
  priceSymbol: '£', // compositionRenderer.ts:2146; the payload's unit is GBP (layers.ts:258)
} as const;

/**
 * The price line a product sticker carries, or the empty string when it carries none. The
 * word replaces the amount when the listing is sold or deleted, which is what both renderers
 * do, and a listing with no amount shows neither - the amount check comes first in the
 * component (`:42`, `:89`) and in the frame (`:2145`), and a sold listing with no amount is
 * still a price nobody can see. The amount itself is written by `listingPriceText` below, so
 * the composer, this export and the published frame put the same money on the same listing.
 */
export function productPriceText(payload: CardTextPayload): string {
  const amount = typeof payload.snapshotPriceGbp === 'number' && Number.isFinite(payload.snapshotPriceGbp)
    ? payload.snapshotPriceGbp
    : undefined;
  if (amount === undefined) return '';
  if (payload.availability === 'sold') return PRODUCT_CARD.soldWord;
  if (payload.availability === 'deleted') return PRODUCT_CARD.unavailableWord;
  return listingPriceText(amount);
}

/**
 * A listing price written out as money.
 *
 * `PRODUCT_CARD.priceSymbol` is not a style choice - it is the currency the document's amount
 * is denominated in. `layers.ts:262` names the field `snapshotPriceGbp`, the backend stores the
 * same column as `price_gbp NUMERIC(18,4)` (`backend/api/src/lib/moneyFormat.ts:4`), and the
 * amounts really do have pence: `routes/orderFulfilment.test.ts:260` carries `priceGbp: 2.9`
 * and `routes/verificationRecords.test.ts:1490` carries `3.49`. Before this, the component and
 * the published frame both printed `amount.toFixed(0)` - a `£3.49` listing came out as `£3` -
 * and the component prefixed it with `useFormattedPrice().currencySymbol`, the *viewer's* display
 * currency, so a reader who had set their app to dollars saw `$3` for an amount the marketplace
 * stores in pounds. A price drawn onto a poster is a claim about money, and a claim about money
 * carries the currency it is denominated in.
 *
 * The reference apps all keep the two together. Depop's `InternationalCurrencyFormatter` is a
 * method with the currency in its signature - read out of `com.depop/base.apk` through REA
 * (`com.depop.ymf.a`, evidence ev_21400e9f0b5797f3943a1f8d7b831dbb434d9196e6a33397caddcd8ac5e420c6):
 * `a(BigDecimal, Currency, boolean)` calls `numberFormat.setCurrency(currency)` and its third
 * argument says whether the trailing `.00` is stripped from the result (`clt.r(str2,
 * getMonetaryDecimalSeparator() + "00", "")`); its use sites pass it per surface
 * (`PartialRefundsFragment.java:131`, `RefundFixedAmountCell.java:176`). eBay's price view state
 * holds `currency.currencyCode` beside the amount and a named `showCurrencySymbolAlways` flag
 * (`platform/ui/view/common/price/PriceState.java:88`), and every price field resolves through
 * `currencyAmount.getCurrencyCode()` into `EbayCurrency.Companion.getInstance(...)`
 * (`platform/ui/compose/common/price/PriceFieldKt.java:571`). Coinbase formats with a pattern that
 * caps the digits rather than fixing them - `new DecimalFormat("#.##")` (`w0/f.java:21`) - and
 * chooses the maximum by magnitude, with 2 as the floor for ordinary amounts (`p022c9/b.java:81-89`).
 *
 * This is the rule the app already keeps for money elsewhere - `currencyFormattingFollowsReaderLanguage.test.ts:4`
 * ("a currency's convention belongs to the currency: GBP writes £1,234.56"), and `marketDatesFollowTheReader.test.ts:94`
 * records the same as a decision. A sticker is the surface where that matters most: the amount is not a live quote but
 * ink on an image, and the published frame has no reader's session and no FX bridge in front of it.
 *
 * So: round to the pence the amount actually has, print them only when there are any, group the
 * whole part the way the currency's own locale groups it, and never substitute another currency's
 * symbol for the one the amount is stored in.
 */
export function listingPriceText(amount: number): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return '';
  const pence = Math.round(amount * 100);
  const whole = Math.floor(pence / 100);
  const fraction = pence - whole * 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === 0
    ? `${PRODUCT_CARD.priceSymbol}${grouped}`
    : `${PRODUCT_CARD.priceSymbol}${grouped}.${String(fraction).padStart(2, '0')}`;
}

/** What the product renderer has to draw, resolved once so the three shapes agree on it. */
export function productCardTexts(payload: CardTextPayload): {
  title: string;
  price: string;
  sold: boolean;
  deleted: boolean;
  hotspot: string;
} {
  const title = typeof payload.snapshotTitle === 'string' ? payload.snapshotTitle.trim() : '';
  const hotspot = typeof payload.hotspotLabel === 'string' ? payload.hotspotLabel.trim() : '';
  return {
    title: title || PRODUCT_CARD.noTitle,
    price: productPriceText(payload),
    sold: payload.availability === 'sold',
    deleted: payload.availability === 'deleted',
    hotspot,
  };
}
