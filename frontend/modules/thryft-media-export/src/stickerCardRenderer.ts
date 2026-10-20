/**
 * Sticker card renderer — drawing the question box a person drops on a poster.
 *
 * `stickerChipRenderer.ts` draws a single row. A question card is two blocks
 * stacked inside an outlined frame, so it needs a measured height: the prompt is
 * laid out first, and the frame grows around it the way the composed `View`
 * grows around its children. Everything numeric comes from
 * `stickerCardGeometry.ts`, which takes it from `layerContentShared.ts`,
 * `typography.v2.ts` and `designTokens.ts`; the colours that are not in the
 * document arrive in the `palette` argument, resolved by the caller from the same
 * theme the canvas is painted with.
 */
import { Skia, BlendMode, ClipOp, PaintStyle, TextAlign,
  type SkCanvas, type SkImage, type SkParagraph, type SkSVG, type SkTextFontFeatures, type SkTypeface } from '@shopify/react-native-skia';
import { TEXT_REFERENCE_WIDTH } from './textTypography';
import { coverSrcRect } from './imageFitGeometry';
import { getDrawingEmojiArtwork, emojiArtworkBounds } from './drawingEmojiArtwork';
import { ImageExportCapabilityError } from './imageResources';
import { CHIP_SCRIM } from './stickerChipGeometry';
import { CARD, COUNTDOWN_CARD, EMOJISLIDER_CARD, LOOK_CARD, MENTION_CARD, MUSIC_CARD, PRODUCT_CARD, QUIZ_CARD, QUESTION_CARD, VOTE_CARD, WEATHER_CARD,
  countdownCardLabel, countdownCardReadout, emojiSliderCardTexts, lookCardTexts, mentionCardTexts, musicCardTexts, productCardTexts, questionCardTexts, quizCardTexts, voteCardTexts,
  weatherCardTexts,
  type CardTextPayload, type OverlayPalette } from './stickerCardGeometry';
import { STICKER_GLYPH_FACE, STICKER_GLYPH_NAMES, stickerGlyphCharacter } from './stickerGlyphs';

export { CARD, COUNTDOWN_CARD, EMOJISLIDER_CARD, LOOK_CARD, MENTION_CARD, MUSIC_CARD, PRODUCT_CARD, QUIZ_CARD, QUESTION_CARD, VOTE_CARD, WEATHER_CARD,
  countdownCardLabel, countdownCardReadout, emojiSliderCardTexts, lookCardTexts, mentionCardTexts, musicCardTexts, productCardTexts, questionCardTexts, quizCardTexts, voteCardTexts,
  weatherCardTexts } from './stickerCardGeometry';
export type { OverlayPalette, CardTextPayload } from './stickerCardGeometry';

export interface CardRenderLayer {
  x: number; y: number; width: number; height: number; scale: number; rotation: number; opacity: number;
  payload: CardTextPayload;
}

function layerAlpha(payload: CardRenderLayer['payload']): number {
  return typeof payload.opacity === 'number' ? payload.opacity : 1;
}

function colour(payload: CardTextPayload, key: 'backgroundColor' | 'textColor' | 'color', fallback: string): string {
  const value = payload[key];
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

/**
 * The area a card paints in. A card is allowed to be larger than the box the author placed it in: a
 * declared minimum width is a floor, a wrapped prompt is taller than the box it was typed into, and the
 * published frame grows the raster it hands back for the same reason (`compositionRenderer.ts`, `growTo`).
 * A clip set to the authored box cuts the card this renderer just grew — and because the card and the box
 * share a centre, what is cut first is the top and bottom of it, which is where the first and last lines of
 * a wrapped question are. The clip is therefore the card's own rectangle, widened by half the edge it
 * strokes so a chrome drawn on its boundary is not painted at half thickness. A rotated layer keeps its
 * footprint unchanged: the clip is issued in the rotated space, after the rotation, as it always was.
 * Shared with `stickerChipRenderer.ts`, where the same rule holds for a pill.
 */
export function clipCardArea(
  canvas: SkCanvas,
  card: { x: number; y: number; width: number; height: number },
  edgeWidth: number,
): void {
  const pad = Math.max(0, edgeWidth) / 2;
  canvas.clipRect({ x: card.x - pad, y: card.y - pad, width: card.width + pad * 2, height: card.height + pad * 2 },
    ClipOp.Intersect, true);
}

type FontProvider = ReturnType<typeof Skia.TypefaceFontProvider.Make>;

/**
 * One paragraph, laid out at the width the row it sits in gives it.
 * `heightMultiplier` is a multiple of the font size, while the published line box
 * is `lineHeight` at `size`: the card measures its content the way a column of
 * views does, so a wrapped question makes the card taller rather than being cut
 * off. `maxLines` reproduces `numberOfLines` on a component, so an option label
 * that does not fit is ellipsised inside its chip instead of growing the chip -
 * which is what the canvas does to the same string.
 */
function buildCardParagraph(
  provider: FontProvider,
  paragraphs: SkParagraph[],
  unit: number,
  family: string,
  size: number,
  lineHeight: number,
  color: string,
  text: string,
  width: number,
  align: 'left' | 'center',
  letterSpacing: number,
  maxLines?: number,
  features?: SkTextFontFeatures[],
): SkParagraph {
  const builder = Skia.ParagraphBuilder.Make({
    textAlign: align === 'center' ? TextAlign.Center : TextAlign.Left,
    ...(maxLines === undefined ? {} : { maxLines, ellipsis: '…' }),
  }, provider);
  try {
    builder.pushStyle({
      fontFamilies: [family],
      fontSize: size * unit,
      heightMultiplier: lineHeight / size,
      letterSpacing: letterSpacing * unit,
      color: Skia.Color(color),
      /* An OpenType feature the document asked for. `SkTextStyle.fontFeatures` is a list of
       * `{ name, value }` pairs (Paragraph/TextStyle.d.ts:25-28,50) and Skia renders them as the
       * `font-feature-settings` string React Native builds from `fontVariant: ['tabular-nums']` —
       * the same `'tnum'` a shipped app puts on its paint. A card that sets a numeric run without it
       * draws the same interval at a different width on the exported file than on the canvas. */
      ...(features === undefined || features.length === 0 ? {} : { fontFeatures: features }),
    });
    builder.addText(text);
    builder.pop();
    const paragraph = builder.build();
    paragraph.layout(width);
    paragraphs.push(paragraph);
    return paragraph;
  } finally {
    builder.dispose();
  }
}

export function drawQuestionLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
): void {
  const texts = questionCardTexts(layer.payload);
  if (!texts || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const promptFace = typefaces.get(QUESTION_CARD.promptFace);
  const glyphFace = typefaces.get(STICKER_GLYPH_FACE);
  if (!promptFace) throw new Error('The card prompt face is not ready for export.');
  if (!glyphFace) throw new Error('The sticker icon face is not ready for export.');
  const chatGlyph = stickerGlyphCharacter(QUESTION_CARD.glyph);
  const sendGlyph = stickerGlyphCharacter(QUESTION_CARD.sendHintGlyph);
  if (!chatGlyph) throw new Error(`The ${QUESTION_CARD.glyph} icon is not available for export.`);
  if (!sendGlyph) throw new Error(`The ${QUESTION_CARD.sendHintGlyph} icon is not available for export.`);

  /* The same scale rule `drawTextLayer` and the chips use: card geometry is
   * authored against a 360-wide canvas. */
  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(promptFace, QUESTION_CARD.promptFace);
  provider.registerFont(glyphFace, STICKER_GLYPH_FACE);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = QUESTION_CARD.paddingX * unit;
  const paddingY = QUESTION_CARD.paddingY * unit;
  const cardWidth = Math.max(QUESTION_CARD.minWidth * unit, boxWidth);
  const promptColor = colour(layer.payload, 'textColor', palette.textPrimary);
  const cardColor = colour(layer.payload, 'backgroundColor', palette.surface);

  const paragraphs: SkParagraph[] = [];
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', letterSpacing = 0, maxLines?: number,
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing, maxLines,
  );

  // The prompt is measured before the frame is sized: the card is as tall as its
  // content, which is what a column of views does. `minWidth` is the floor the
  // frame will not fall below, and the layer box clips what does not fit.
  const promptWidth = Math.max(1, cardWidth - paddingX * 2);
  const prompt = buildParagraph(
    QUESTION_CARD.promptFace, QUESTION_CARD.promptSize, QUESTION_CARD.promptLineHeight,
    promptColor, texts.prompt, promptWidth, 'center', QUESTION_CARD.promptTracking,
  );
  const promptHeight = prompt.getHeight();
  const affordanceHeight = QUESTION_CARD.affordancePaddingY * 2 * unit + QUESTION_CARD.placeholderLineHeight * unit;
  const cardHeight = Math.max(paddingY * 2 + promptHeight + QUESTION_CARD.gap * unit + affordanceHeight, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;

  const affordanceX = x + paddingX;
  const affordanceWidth = Math.max(1, cardWidth - paddingX * 2);
  const affordanceY = y + paddingY + promptHeight + QUESTION_CARD.gap * unit;
  const affordancePadX = QUESTION_CARD.affordancePaddingX * unit;
  const glyphBox = QUESTION_CARD.glyphSize * unit;
  const gap = QUESTION_CARD.affordanceGap * unit;
  const sendHintBox = QUESTION_CARD.sendHintSize * unit;
  const sendCx = affordanceX + affordanceWidth - affordancePadX - sendHintBox / 2;
  const affordanceCentre = affordanceY + affordanceHeight / 2;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(cardColor));
  const outline = Skia.Paint();
  outline.setAntiAlias(true);
  outline.setStyle(PaintStyle.Stroke);
  outline.setStrokeWidth(QUESTION_CARD.borderWidth * unit);
  outline.setColor(Skia.Color(palette.border));
  const chrome = Skia.Paint();
  chrome.setAntiAlias(true);
  chrome.setColor(Skia.Color(palette.surfaceAlt));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, QUESTION_CARD.borderWidth * unit);
  canvas.saveLayer(ink);
  try {
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight }, rx: QUESTION_CARD.radius * unit, ry: QUESTION_CARD.radius * unit }, fill);
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight }, rx: QUESTION_CARD.radius * unit, ry: QUESTION_CARD.radius * unit }, outline);
    prompt.paint(canvas, x + paddingX, y + paddingY);

    canvas.drawRRect({ rect: { x: affordanceX, y: affordanceY, width: affordanceWidth, height: affordanceHeight }, rx: QUESTION_CARD.affordanceRadius * unit, ry: QUESTION_CARD.affordanceRadius * unit }, chrome);
    const chat = buildParagraph(STICKER_GLYPH_FACE, QUESTION_CARD.glyphSize, QUESTION_CARD.glyphSize, palette.textSecondary, chatGlyph, glyphBox, 'left');
    chat.paint(canvas, affordanceX + affordancePadX, affordanceCentre - chat.getHeight() / 2);
    if (texts.placeholder) {
      const placeholderWidth = Math.max(1, affordanceWidth - affordancePadX * 2 - glyphBox - sendHintBox - gap * 2);
      const placeholder = buildParagraph(
        QUESTION_CARD.placeholderFace, QUESTION_CARD.placeholderSize, QUESTION_CARD.placeholderLineHeight,
        palette.textSecondary, texts.placeholder, placeholderWidth, 'left',
      );
      placeholder.paint(canvas, affordanceX + affordancePadX + glyphBox + gap, affordanceCentre - placeholder.getHeight() / 2);
    }
    canvas.drawCircle(sendCx, affordanceCentre, sendHintBox / 2, chrome);
    canvas.drawCircle(sendCx, affordanceCentre, sendHintBox / 2, outline);
    const send = buildParagraph(STICKER_GLYPH_FACE, QUESTION_CARD.sendHintGlyphSize, QUESTION_CARD.sendHintGlyphSize, palette.textMuted, sendGlyph, sendHintBox, 'center');
    send.paint(canvas, sendCx - sendHintBox / 2, affordanceCentre - send.getHeight() / 2);
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    outline.dispose();
    chrome.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * A poll: the question, an open-time badge beside it when one is set, and option
 * chips in rows of two. The row width comes from the published style - a chip is
 * `flex: 1` capped at 48% with an 8 point gap, so two is the most that can share
 * a row at any card width, and `layers.ts:268` allows two to four options.
 *
 * The question is measured first and the frame is sized around it, as
 * `drawQuestionLayer` does: the card is as tall as its content, and the layer box
 * clips what does not fit rather than the frame shrinking below what the author
 * sized it to.
 */
export function drawVoteLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
): void {
  const texts = voteCardTexts(layer.payload);
  if (!texts || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const titleFace = typefaces.get(VOTE_CARD.titleFace);
  const optionFace = typefaces.get(VOTE_CARD.optionFace);
  const glyphFace = typefaces.get(STICKER_GLYPH_FACE);
  const timerFace = texts.timerLabel ? typefaces.get(VOTE_CARD.timerFace) : undefined;
  const timerGlyph = texts.timerLabel ? stickerGlyphCharacter(VOTE_CARD.timerGlyph) : null;
  if (!titleFace) throw new Error('The poll question face is not ready for export.');
  if (!optionFace) throw new Error('The poll option face is not ready for export.');
  if (texts.timerLabel && !glyphFace) throw new Error('The sticker icon face is not ready for export.');
  if (texts.timerLabel && !timerFace) throw new Error('The poll timer badge face is not ready for export.');
  if (texts.timerLabel && !timerGlyph) throw new Error(`The ${VOTE_CARD.timerGlyph} icon is not available for export.`);

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(titleFace, VOTE_CARD.titleFace);
  provider.registerFont(optionFace, VOTE_CARD.optionFace);
  if (texts.timerLabel && glyphFace) provider.registerFont(glyphFace, STICKER_GLYPH_FACE);
  if (timerFace) provider.registerFont(timerFace, VOTE_CARD.timerFace);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = VOTE_CARD.paddingX * unit;
  const paddingY = VOTE_CARD.paddingY * unit;
  const gap = VOTE_CARD.gap * unit;
  const cardWidth = Math.max(VOTE_CARD.minWidth * unit, boxWidth);
  const contentWidth = Math.max(1, cardWidth - paddingX * 2);
  const cardColor = colour(layer.payload, 'backgroundColor', palette.surface);

  const paragraphs: SkParagraph[] = [];
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', letterSpacing = 0, maxLines?: number,
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing, maxLines,
  );

  // The badge is measured before the question is laid out, because the two are
  // centred as one group - which is what `VoteLayerContent.tsx:29-37` does inside
  // a single row.
  const badgeLabel = texts.timerLabel
    ? buildParagraph(VOTE_CARD.timerFace, VOTE_CARD.timerLabelSize, VOTE_CARD.timerLabelLineHeight,
      palette.textPrimary, texts.timerLabel, contentWidth, 'left', VOTE_CARD.timerLabelTracking)
    : null;
  const glyphBox = VOTE_CARD.timerGlyphSize * unit;
  const badgeHeight = (VOTE_CARD.timerPaddingY * 2 + VOTE_CARD.timerLabelLineHeight) * unit;
  const badgeWidth = badgeLabel
    ? (VOTE_CARD.timerPaddingX * 2 + VOTE_CARD.timerGlyphSize + VOTE_CARD.timerGap) * unit + badgeLabel.getMaxWidth()
    : 0;

  const titleWidth = badgeLabel ? Math.max(1, contentWidth - gap - badgeWidth) : contentWidth;
  const title = buildParagraph(
    VOTE_CARD.titleFace, VOTE_CARD.titleSize, VOTE_CARD.titleLineHeight,
    palette.textPrimary, texts.question, titleWidth, badgeLabel ? 'left' : 'center', VOTE_CARD.titleTracking,
  );
  const titleHeight = title.getHeight();
  const titleRowHeight = Math.max(titleHeight, badgeLabel ? badgeHeight : 0);

  const optionGap = VOTE_CARD.optionGap * unit;
  const columns = Math.min(texts.options.length, VOTE_CARD.maxOptionsPerRow);
  const rows = Math.ceil(texts.options.length / columns);
  const optionWidth = columns === 1
    ? Math.min(VOTE_CARD.optionMaxFraction * contentWidth, contentWidth)
    : Math.min(VOTE_CARD.optionMaxFraction * contentWidth, (contentWidth - optionGap * (columns - 1)) / columns);
  const optionHeight = (VOTE_CARD.optionPaddingY * 2 + VOTE_CARD.optionLineHeight) * unit;
  const gridHeight = rows * optionHeight + Math.max(0, rows - 1) * optionGap;

  const cardHeight = Math.max(
    paddingY * 2 + titleRowHeight + (texts.options.length > 0 ? gap + gridHeight : 0), boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(cardColor));
  const outline = Skia.Paint();
  outline.setAntiAlias(true);
  outline.setStyle(PaintStyle.Stroke);
  outline.setStrokeWidth(VOTE_CARD.borderWidth * unit);
  outline.setColor(Skia.Color(palette.border));
  const chip = Skia.Paint();
  chip.setAntiAlias(true);
  chip.setColor(Skia.Color(palette.surfaceAlt));
  const chipOutline = Skia.Paint();
  chipOutline.setAntiAlias(true);
  chipOutline.setStyle(PaintStyle.Stroke);
  chipOutline.setStrokeWidth(VOTE_CARD.optionBorderWidth * unit);
  chipOutline.setColor(Skia.Color(palette.border));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, VOTE_CARD.borderWidth * unit);
  canvas.saveLayer(ink);
  try {
    const frame = { rect: { x, y, width: cardWidth, height: cardHeight }, rx: VOTE_CARD.radius * unit, ry: VOTE_CARD.radius * unit };
    canvas.drawRRect(frame, fill);
    canvas.drawRRect(frame, outline);

    const rowCentre = x + cardWidth / 2;
    const rowTop = y + paddingY;
    if (badgeLabel && badgeWidth > 0 && timerGlyph) {
      const measuredTitle = Math.min(title.getMaxWidth(), titleWidth);
      const groupX = rowCentre - (measuredTitle + gap + badgeWidth) / 2;
      title.paint(canvas, groupX, rowTop + (titleRowHeight - titleHeight) / 2);
      const badgeX = groupX + measuredTitle + gap;
      const badgeY = rowTop + (titleRowHeight - badgeHeight) / 2;
      canvas.drawRRect({ rect: { x: badgeX, y: badgeY, width: badgeWidth, height: badgeHeight },
        rx: VOTE_CARD.timerRadius * unit, ry: VOTE_CARD.timerRadius * unit }, chip);
      const glyph = buildParagraph(STICKER_GLYPH_FACE, VOTE_CARD.timerGlyphSize, VOTE_CARD.timerGlyphSize,
        palette.textPrimary, timerGlyph, glyphBox, 'left');
      glyph.paint(canvas, badgeX + VOTE_CARD.timerPaddingX * unit, badgeY + badgeHeight / 2 - glyph.getHeight() / 2);
      badgeLabel.paint(canvas, badgeX + (VOTE_CARD.timerPaddingX + VOTE_CARD.timerGlyphSize + VOTE_CARD.timerGap) * unit,
        badgeY + badgeHeight / 2 - badgeLabel.getHeight() / 2);
    } else {
      title.paint(canvas, x + paddingX, rowTop + (titleRowHeight - titleHeight) / 2);
    }

    const gridTop = rowTop + titleRowHeight + gap;
    const innerWidth = Math.max(1, optionWidth - VOTE_CARD.optionPaddingX * 2 * unit);
    texts.options.forEach((option, index) => {
      const row = Math.floor(index / columns);
      const column = index % columns;
      const inThisRow = Math.min(columns, texts.options.length - row * columns);
      const rowWidth = inThisRow * optionWidth + Math.max(0, inThisRow - 1) * optionGap;
      // A row that is not full is centred, because that is what
      // `justifyContent: 'center'` on the wrapping row does.
      const rowStart = inThisRow === columns
        ? x + paddingX
        : x + paddingX + (contentWidth - rowWidth) / 2;
      const chipX = rowStart + column * (optionWidth + optionGap);
      const chipY = gridTop + row * (optionHeight + optionGap);
      const rrect = { rect: { x: chipX, y: chipY, width: optionWidth, height: optionHeight },
        rx: VOTE_CARD.optionRadius * unit, ry: VOTE_CARD.optionRadius * unit };
      canvas.drawRRect(rrect, chip);
      canvas.drawRRect(rrect, chipOutline);
      const label = buildParagraph(VOTE_CARD.optionFace, VOTE_CARD.optionSize, VOTE_CARD.optionLineHeight,
        palette.textPrimary, option.label, innerWidth, 'center', VOTE_CARD.optionTracking, 1);
      label.paint(canvas, chipX + VOTE_CARD.optionPaddingX * unit, chipY + optionHeight / 2 - label.getHeight() / 2);
    });
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    outline.dispose();
    chip.dispose();
    chipOutline.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * A countdown: its own chrome (`CountdownLayerContent.tsx:42-64`, not the shared
 * overlay styles), an icon-and-label row over a large remaining-time readout.
 * The preview ticks; this bakes the interval that remained at `nowMs`, which is
 * what a published frame does and the only honest thing an export can do
 * (`compositionRenderer.ts:1859-1862`). The two strings are the shared ones in
 * `stickerTimeFormats.ts`, so the exported frame reads exactly as the preview
 * read at that instant.
 */
export function drawCountdownLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
  nowMs: number,
): void {
  const caption = countdownCardLabel(layer.payload);
  if (!caption || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const labelFace = typefaces.get(COUNTDOWN_CARD.labelFace);
  const timeFace = typefaces.get(COUNTDOWN_CARD.timeFace);
  const glyphFace = typefaces.get(STICKER_GLYPH_FACE);
  const glyph = stickerGlyphCharacter(COUNTDOWN_CARD.glyph);
  if (!labelFace) throw new Error('The countdown label face is not ready for export.');
  if (!timeFace) throw new Error('The countdown readout face is not ready for export.');
  if (!glyphFace) throw new Error('The sticker icon face is not ready for export.');
  if (!glyph) throw new Error(`The ${COUNTDOWN_CARD.glyph} icon is not available for export.`);

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(labelFace, COUNTDOWN_CARD.labelFace);
  provider.registerFont(timeFace, COUNTDOWN_CARD.timeFace);
  provider.registerFont(glyphFace, STICKER_GLYPH_FACE);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = COUNTDOWN_CARD.paddingX * unit;
  const paddingY = COUNTDOWN_CARD.paddingY * unit;
  const cardWidth = Math.max(COUNTDOWN_CARD.minWidth * unit, boxWidth);
  const contentWidth = Math.max(1, cardWidth - paddingX * 2);
  // The document carries this card's ink and its background, and both renderers
  // read them the same way (`compositionRenderer.ts:1857-1858`).
  const textInk = colour(layer.payload, 'textColor', palette.textPrimary);
  const cardColor = colour(layer.payload, 'color', COUNTDOWN_CARD.defaultBackground);

  const paragraphs: SkParagraph[] = [];
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', letterSpacing = 0,
    features?: SkTextFontFeatures[],
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing,
    undefined, features,
  );

  // The label is upper case here because the style says `textTransform:
  // 'uppercase'` (`CountdownLayerContent.tsx:59`) and the published render
  // upper-cases the same string (`compositionRenderer.ts:1878`).
  const labelText = caption.toUpperCase();
  const glyphBox = COUNTDOWN_CARD.glyphSize * unit;
  const label = buildParagraph(COUNTDOWN_CARD.labelFace, COUNTDOWN_CARD.labelSize, COUNTDOWN_CARD.labelLineHeight,
    textInk, labelText, contentWidth, 'left', COUNTDOWN_CARD.labelTracking);
  const measuredLabel = Math.min(label.getMaxWidth(), contentWidth);
  const groupWidth = glyphBox + COUNTDOWN_CARD.iconGap * unit + measuredLabel;
  const labelRowHeight = Math.max(label.getHeight(), glyphBox);
  /* The interval is set in tabular figures because the component sets it in tabular figures
   * (`CountdownLayerContent.tsx:64`). Without it the exported file draws the same string with
   * proportional digits — a narrower `1` than `0` — so an exported countdown reads at a different
   * width than the one the author watched tick, and a card measured for one is not measured for the
   * other. `COUNTDOWN_CARD.timeTabular` is the flag both renderers of this card now read. */
  const time = buildParagraph(COUNTDOWN_CARD.timeFace, COUNTDOWN_CARD.timeSize, COUNTDOWN_CARD.timeLineHeight,
    textInk, countdownCardReadout(layer.payload, nowMs), contentWidth, 'center', COUNTDOWN_CARD.timeTracking,
    COUNTDOWN_CARD.timeTabular ? [{ name: 'tnum', value: 1 }] : undefined);
  const contentHeight = labelRowHeight + COUNTDOWN_CARD.labelGap * unit + time.getHeight();
  const cardHeight = Math.max(paddingY * 2 + contentHeight, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(cardColor));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  /* This card has no edge to draw, so it needs no pad beyond its own rectangle. */
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, 0);
  canvas.saveLayer(ink);
  try {
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
      rx: COUNTDOWN_CARD.radius * unit, ry: COUNTDOWN_CARD.radius * unit }, fill);
    const groupX = x + paddingX + (contentWidth - groupWidth) / 2;
    const rowCentre = y + paddingY + labelRowHeight / 2;
    const mark = buildParagraph(STICKER_GLYPH_FACE, COUNTDOWN_CARD.glyphSize, COUNTDOWN_CARD.glyphSize,
      textInk, glyph, glyphBox, 'left');
    mark.paint(canvas, groupX, rowCentre - mark.getHeight() / 2);
    label.paint(canvas, groupX + glyphBox + COUNTDOWN_CARD.iconGap * unit, rowCentre - label.getHeight() / 2);
    time.paint(canvas, x + paddingX, y + paddingY + labelRowHeight + COUNTDOWN_CARD.labelGap * unit);
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * The quiz: an emoji and a question in one row, then a column of answer rows,
 * inside the same outlined frame the question card and the poll use. Two things
 * here are not like the poll, and both come from the composed card rather than
 * from a preference. `QuizLayerContent.tsx:27` sets `flex: 0` and
 * `maxWidth: '100%'` on every option row, which overrides the 48% cap
 * `overlayOption` carries — a quiz answer spans the card, it does not tile beside
 * another answer. And the row whose id the author chose as correct is the one that
 * reads as correct: its ground, edge and label take the `success*` colours the
 * preview takes (`layerContentShared.ts:88-101`), with the badge the preview pins
 * to the row's trailing edge.
 *
 * The row heights are measured, not fixed. A label that does not fit makes its
 * row taller, exactly as a `Text` wrapping inside a `View` does, and the card
 * grows with it. `minWidth` is only the floor the frame will not fall below, the
 * same rule `drawQuestionLayer` and `drawVoteLayer` follow.
 */
export function drawQuizLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
  emojiResources: ReadonlyMap<string, SkSVG>,
): void {
  const texts = quizCardTexts(layer.payload);
  if (!texts || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const questionFace = typefaces.get(QUIZ_CARD.questionFace);
  const optionFace = typefaces.get(QUIZ_CARD.optionFace);
  const correctFace = typefaces.get(QUIZ_CARD.correctFace);
  if (!questionFace) throw new Error('The quiz question face is not ready for export.');
  if (!optionFace || !correctFace) throw new Error('The quiz option faces are not ready for export.');
  // The emoji is an artwork, not a character in a Latin face: the same rule a
  // drawn emoji follows (`drawingRenderer.ts:40-42`), because Inter has no glyph
  // for it and a box would read as the sticker being broken rather than refused.
  const artwork = getDrawingEmojiArtwork(texts.emoji);
  // The emoji a person can choose in the quiz sheet is a closed set
  // (`QuizPicker.tsx:25`), and every glyph that set offers has artwork in the
  // catalog the export ships - the same pinned upstream commit both renderers
  // read. A payload carrying any other emoji, from an imported document or an
  // older client, cannot be drawn here, and it says so through the same
  // capability refusal every other unsupported composition gets: the one the
  // caller can route to the renderer that can.
  if (!artwork) throw new ImageExportCapabilityError('unsupported_layers', ['quiz']);
  const emojiSvg = emojiResources.get(artwork.sha256);
  if (!emojiSvg) throw new Error('The quiz emoji artwork was not loaded for export.');

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(questionFace, QUIZ_CARD.questionFace);
  provider.registerFont(optionFace, QUIZ_CARD.optionFace);
  provider.registerFont(correctFace, QUIZ_CARD.correctFace);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = QUIZ_CARD.paddingX * unit;
  const paddingY = QUIZ_CARD.paddingY * unit;
  const cardWidth = Math.max(QUIZ_CARD.minWidth * unit, boxWidth);
  const contentWidth = Math.max(1, cardWidth - paddingX * 2);

  const paragraphs: SkParagraph[] = [];
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', letterSpacing = 0, maxLines?: number,
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing, maxLines,
  );

  const emojiBox = emojiArtworkBounds(artwork, QUIZ_CARD.emojiSize * unit);
  let headRowHeight = Math.max(QUIZ_CARD.questionLineHeight * unit, emojiBox.height);
  const question = buildParagraph(
    QUIZ_CARD.questionFace, QUIZ_CARD.questionSize, QUIZ_CARD.questionLineHeight, palette.textPrimary,
    texts.question, Math.max(1, contentWidth - emojiBox.width - QUIZ_CARD.emojiGap * unit), 'left',
    QUIZ_CARD.questionTracking,
  );
  headRowHeight = Math.max(headRowHeight, question.getHeight());

  const optionPadX = QUIZ_CARD.optionPaddingX * unit;
  const optionPadY = QUIZ_CARD.optionPaddingY * unit;
  const badgeBox = QUIZ_CARD.badgeSize * unit;
  const rows = texts.options.map((option) => {
    const isCorrect = texts.correctOptionId !== '' && option.id === texts.correctOptionId;
    const innerWidth = Math.max(1, contentWidth - optionPadX * 2 - (isCorrect ? badgeBox : 0));
    const label = buildParagraph(
      isCorrect ? QUIZ_CARD.correctFace : QUIZ_CARD.optionFace,
      QUIZ_CARD.optionSize, QUIZ_CARD.optionLineHeight,
      isCorrect ? palette.successText : palette.textPrimary, option.label, innerWidth, 'left',
      QUIZ_CARD.optionTracking,
    );
    return { isCorrect, label, height: Math.max((QUIZ_CARD.optionPaddingY * 2 + QUIZ_CARD.optionLineHeight) * unit, label.getHeight() + optionPadY * 2) };
  });

  const optionGap = QUIZ_CARD.optionGap * unit;
  const listHeight = rows.reduce((total, row) => total + row.height, 0) + optionGap * Math.max(0, rows.length - 1);
  const contentHeight = headRowHeight + (rows.length > 0 ? QUIZ_CARD.headGap * unit + listHeight : 0);
  const cardHeight = Math.max(paddingY * 2 + contentHeight, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(palette.surface));
  const outline = Skia.Paint();
  outline.setAntiAlias(true);
  outline.setStyle(PaintStyle.Stroke);
  outline.setStrokeWidth(QUIZ_CARD.borderWidth * unit);
  outline.setColor(Skia.Color(palette.border));
  const rowFill = Skia.Paint();
  rowFill.setAntiAlias(true);
  const rowOutline = Skia.Paint();
  rowOutline.setAntiAlias(true);
  rowOutline.setStyle(PaintStyle.Stroke);
  rowOutline.setStrokeWidth(QUIZ_CARD.optionBorderWidth * unit);
  const badge = Skia.Paint();
  badge.setAntiAlias(true);
  badge.setColor(Skia.Color(palette.success));
  const mark = Skia.Paint();
  mark.setAntiAlias(true);
  mark.setStyle(PaintStyle.Stroke);
  mark.setStrokeWidth(QUIZ_CARD.badgeMarkWeight * unit);
  mark.setColor(Skia.Color(palette.surface));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, QUIZ_CARD.borderWidth * unit);
  canvas.saveLayer(ink);
  try {
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
      rx: QUIZ_CARD.radius * unit, ry: QUIZ_CARD.radius * unit }, fill);
    outline.setColor(Skia.Color(palette.border));
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
      rx: QUIZ_CARD.radius * unit, ry: QUIZ_CARD.radius * unit }, outline);

    const headTop = y + paddingY;
    canvas.save();
    canvas.translate(x + paddingX, headTop + (headRowHeight - emojiBox.height) / 2);
    canvas.drawSvg(emojiSvg, emojiBox.width, emojiBox.height);
    canvas.restore();
    question.paint(canvas, x + paddingX + emojiBox.width + QUIZ_CARD.emojiGap * unit,
      headTop + (headRowHeight - question.getHeight()) / 2);

    let rowY = headTop + headRowHeight + QUIZ_CARD.headGap * unit;
    for (const row of rows) {
      rowFill.setColor(Skia.Color(row.isCorrect ? palette.successSubtle : palette.surfaceAlt));
      rowOutline.setColor(Skia.Color(row.isCorrect ? palette.successBorder : palette.border));
      const frame = { rect: { x: x + paddingX, y: rowY, width: contentWidth, height: row.height },
        rx: QUIZ_CARD.optionRadius * unit, ry: QUIZ_CARD.optionRadius * unit };
      canvas.drawRRect(frame, rowFill);
      canvas.drawRRect(frame, rowOutline);
      row.label.paint(canvas, x + paddingX + optionPadX, rowY + (row.height - row.label.getHeight()) / 2);
      if (row.isCorrect) {
        // An RRect at half its own height is the circle `Radius.full` makes on the
        // canvas, and it is the API this renderer already has. The published render
        // draws the same 18px disc (`compositionRenderer.ts:1857-1861`).
        const badgeX = x + paddingX + contentWidth - optionPadX - badgeBox;
        const badgeY = rowY + (row.height - badgeBox) / 2;
        canvas.drawRRect({ rect: { x: badgeX, y: badgeY, width: badgeBox, height: badgeBox },
          rx: badgeBox / 2, ry: badgeBox / 2 }, badge);
        // Two strokes, in the ink the preview gives the mark (`colors.surface`):
        // the icon table this export carries has no check, and a mark drawn as a
        // path is what the published render uses too (`compositionRenderer.ts:1482`).
        const bx = badgeX + badgeBox / 2;
        const by = badgeY + badgeBox / 2;
        const reach = QUIZ_CARD.badgeMarkSize * unit * 0.34;
        canvas.drawLine(bx - reach, by + reach * 0.1, bx - reach * 0.15, by + reach * 0.75, mark);
        canvas.drawLine(bx - reach * 0.15, by + reach * 0.75, bx + reach, by - reach * 0.7, mark);
      }
      rowY += row.height + optionGap;
    }
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    outline.dispose();
    rowFill.dispose();
    rowOutline.dispose();
    badge.dispose();
    mark.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * The emoji slider: a centred question over a row holding the emoji, a track, and
 * the thumb. The card is drawn at its rest position — the fill reaches 50% and the
 * thumb sits at the end of it — because a frame records a composed card, and
 * `EmojiSliderLayerContent.tsx:20,157-158` composes it exactly there
 * (`width: '50%'`, `left: '50%'`, `marginLeft: -7`). The published render bakes
 * the same half (`compositionRenderer.ts:2043-2045`).
 *
 * The track takes whatever width is left after the emoji and the end label, so an
 * authored label shortens it the way it shortens the row on the canvas. A slider
 * with no label is the common case and is drawn as such.
 */
export function drawEmojiSliderLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
  emojiResources: ReadonlyMap<string, SkSVG>,
): void {
  const texts = emojiSliderCardTexts(layer.payload);
  if (!texts || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const headingFace = typefaces.get(EMOJISLIDER_CARD.headingFace);
  const labelFace = typefaces.get(EMOJISLIDER_CARD.endLabelFace);
  if (!headingFace) throw new Error('The slider heading face is not ready for export.');
  if (texts.endLabel && !labelFace) throw new Error('The slider end-label face is not ready for export.');
  const artwork = getDrawingEmojiArtwork(texts.emoji);
  // Same rule as the quiz above: an emoji outside the artwork catalog is a
  // capability refusal the caller can answer, not a card drawn with an empty box.
  if (!artwork) throw new ImageExportCapabilityError('unsupported_layers', ['emojiSlider']);
  const emojiSvg = emojiResources.get(artwork.sha256);
  if (!emojiSvg) throw new Error('The slider emoji artwork was not loaded for export.');

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(headingFace, EMOJISLIDER_CARD.headingFace);
  if (labelFace) provider.registerFont(labelFace, EMOJISLIDER_CARD.endLabelFace);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = EMOJISLIDER_CARD.paddingX * unit;
  const paddingY = EMOJISLIDER_CARD.paddingY * unit;
  const cardWidth = Math.max(EMOJISLIDER_CARD.minWidth * unit, boxWidth);
  const contentWidth = Math.max(1, cardWidth - paddingX * 2);

  const paragraphs: SkParagraph[] = [];
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', letterSpacing = 0, maxLines?: number,
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing, maxLines,
  );

  const emojiBox = emojiArtworkBounds(artwork, EMOJISLIDER_CARD.emojiSize * unit);
  const heading = buildParagraph(
    EMOJISLIDER_CARD.headingFace, EMOJISLIDER_CARD.headingSize, EMOJISLIDER_CARD.headingLineHeight,
    palette.textPrimary, texts.question, contentWidth, 'center', EMOJISLIDER_CARD.headingTracking,
  );
  const endLabel = texts.endLabel
    ? buildParagraph(EMOJISLIDER_CARD.endLabelFace, EMOJISLIDER_CARD.endLabelSize, EMOJISLIDER_CARD.endLabelLineHeight,
      palette.textSecondary, texts.endLabel, contentWidth, 'left')
    : null;
  const rowGap = EMOJISLIDER_CARD.rowGap * unit;
  const reservedEnd = endLabel ? endLabel.getMaxWidth() + rowGap : 0;
  const rowHeight = Math.max(emojiBox.height, EMOJISLIDER_CARD.thumbSize * unit);
  const contentHeight = heading.getHeight() + EMOJISLIDER_CARD.headingGap * unit + rowHeight;
  const cardHeight = Math.max(paddingY * 2 + contentHeight, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;

  const trackX = x + paddingX + emojiBox.width + rowGap;
  const trackWidth = Math.max(20 * unit, x + cardWidth - paddingX - reservedEnd - trackX);
  const trackHeight = EMOJISLIDER_CARD.trackHeight * unit;
  const trackY = y + paddingY + heading.getHeight() + EMOJISLIDER_CARD.headingGap * unit + (rowHeight - trackHeight) / 2;
  const thumbBox = EMOJISLIDER_CARD.thumbSize * unit;
  const thumbCx = trackX + trackWidth * EMOJISLIDER_CARD.fillFraction;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(palette.surface));
  const outline = Skia.Paint();
  outline.setAntiAlias(true);
  outline.setStyle(PaintStyle.Stroke);
  outline.setStrokeWidth(EMOJISLIDER_CARD.borderWidth * unit);
  const track = Skia.Paint();
  track.setAntiAlias(true);
  track.setColor(Skia.Color(palette.surfaceAlt));
  const slider = Skia.Paint();
  slider.setAntiAlias(true);
  slider.setColor(Skia.Color(texts.sliderColor));
  const thumb = Skia.Paint();
  thumb.setAntiAlias(true);
  thumb.setColor(Skia.Color(palette.textPrimary));
  const thumbRing = Skia.Paint();
  thumbRing.setAntiAlias(true);
  thumbRing.setStyle(PaintStyle.Stroke);
  thumbRing.setStrokeWidth(EMOJISLIDER_CARD.thumbBorderWidth * unit);
  thumbRing.setColor(Skia.Color(texts.sliderColor));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, EMOJISLIDER_CARD.borderWidth * unit);
  canvas.saveLayer(ink);
  try {
    outline.setColor(Skia.Color(palette.border));
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
      rx: EMOJISLIDER_CARD.radius * unit, ry: EMOJISLIDER_CARD.radius * unit }, fill);
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
      rx: EMOJISLIDER_CARD.radius * unit, ry: EMOJISLIDER_CARD.radius * unit }, outline);

    heading.paint(canvas, x + paddingX, y + paddingY);
    const rowCentre = trackY + trackHeight / 2;
    canvas.save();
    canvas.translate(x + paddingX, rowCentre - emojiBox.height / 2);
    canvas.drawSvg(emojiSvg, emojiBox.width, emojiBox.height);
    canvas.restore();

    canvas.drawRRect({ rect: { x: trackX, y: trackY, width: trackWidth, height: trackHeight },
      rx: EMOJISLIDER_CARD.trackRadius * unit, ry: EMOJISLIDER_CARD.trackRadius * unit }, track);
    canvas.drawRRect({ rect: { x: trackX, y: trackY, width: trackWidth * EMOJISLIDER_CARD.fillFraction, height: trackHeight },
      rx: EMOJISLIDER_CARD.trackRadius * unit, ry: EMOJISLIDER_CARD.trackRadius * unit }, slider);
    const thumbFrame = { rect: { x: thumbCx - thumbBox / 2, y: rowCentre - thumbBox / 2, width: thumbBox, height: thumbBox },
      rx: thumbBox / 2, ry: thumbBox / 2 };
    canvas.drawRRect(thumbFrame, thumb);
    canvas.drawRRect(thumbFrame, thumbRing);
    if (endLabel) {
      endLabel.paint(canvas, trackX + trackWidth + rowGap, rowCentre - endLabel.getHeight() / 2);
    }
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    outline.dispose();
    track.dispose();
    slider.dispose();
    thumb.dispose();
    thumbRing.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * The weather sticker: the glyph for the chosen condition beside the temperature
 * and the condition, with the place underneath them when one was authored.
 *
 * Three things make this card different from the question, quiz and slider cards,
 * and all three are the preview's own behaviour rather than a choice here
 * (`WEATHER_CARD` documents each line of `WeatherLayerContent.tsx:13-31`): it has
 * no border, its ground is the authored colour or `CHIP_SCRIM.background` — the
 * export's name for the same published media scrim the component falls back to,
 * pinned equal to it by `stickerCardParity.test.ts:198-204` — rather than
 * `palette.surface`, and both of its text lines are single-line and ellipsised
 * where they do not fit. No theme chrome is asked for here on purpose: a weather
 * card carries its own ground and its own ink in the payload, and the one colour
 * it may need is a constant the theme publishes identically in both palettes.
 * The location line is composited through its own layer at 70% alpha, which is
 * what `opacity: 0.7` does on the canvas — it dims the glyphs that were drawn,
 * not the colour they were drawn in.
 */
export function drawWeatherLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  emojiResources: ReadonlyMap<string, SkSVG>,
): void {
  const face = typefaces.get(WEATHER_CARD.mainFace);
  if (!face) throw new Error('The weather text face is not ready for export.');
  const texts = weatherCardTexts(layer.payload);
  if (!texts || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const locationFace = texts.locationName ? typefaces.get(WEATHER_CARD.locationFace) : undefined;
  if (texts.locationName && !locationFace) {
    throw new Error('The weather location face is not ready for export.');
  }
  const artwork = getDrawingEmojiArtwork(texts.emoji);
  // The same rule as the quiz and the slider: a glyph this export has no artwork
  // for is a capability refusal the caller can answer, not a card with a hole in it.
  if (!artwork) throw new ImageExportCapabilityError('unsupported_layers', ['weather']);
  const emojiSvg = emojiResources.get(artwork.sha256);
  if (!emojiSvg) throw new Error('The weather emoji artwork was not loaded for export.');

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(face, WEATHER_CARD.mainFace);
  if (locationFace && locationFace !== face) provider.registerFont(locationFace, WEATHER_CARD.locationFace);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = WEATHER_CARD.paddingX * unit;
  const paddingY = WEATHER_CARD.paddingY * unit;
  const cardWidth = Math.max(WEATHER_CARD.minWidth * unit, boxWidth);

  const paragraphs: SkParagraph[] = [];
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', letterSpacing = 0, maxLines?: number,
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing, maxLines,
  );

  // The text column is whatever the row has left after the glyph and the gap, and
  // `maxLines: 1` is the export's name for `numberOfLines: 1`: a condition that
  // does not fit is ellipsised inside the card the person sized.
  const emojiBox = emojiArtworkBounds(artwork, WEATHER_CARD.emojiSize * unit);
  const textWidth = Math.max(1, cardWidth - paddingX * 2 - emojiBox.width - WEATHER_CARD.gap * unit);
  const main = buildParagraph(WEATHER_CARD.mainFace, WEATHER_CARD.mainSize, WEATHER_CARD.mainLineHeight,
    texts.textColor, texts.mainLine, textWidth, 'left', WEATHER_CARD.mainTracking, 1);
  const location = texts.locationName
    ? buildParagraph(WEATHER_CARD.locationFace, WEATHER_CARD.locationSize, WEATHER_CARD.locationLineHeight,
      texts.textColor, texts.locationName, textWidth, 'left', WEATHER_CARD.locationTracking, 1)
    : null;

  const textBlockHeight = main.getHeight()
    + (location ? WEATHER_CARD.textGap * unit + location.getHeight() : 0);
  const contentHeight = Math.max(emojiBox.height, textBlockHeight);
  const cardHeight = Math.max(paddingY * 2 + contentHeight, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;
  const rowCentre = y + paddingY + contentHeight / 2;
  const textX = x + paddingX + emojiBox.width + WEATHER_CARD.gap * unit;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(texts.backgroundColor ?? CHIP_SCRIM.background));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);
  const dim = Skia.Paint();
  dim.setAlphaf(WEATHER_CARD.locationOpacity);
  dim.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  /* The weather row sits on the media scrim the look overlay uses, with no edge of its own. */
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, 0);
  canvas.saveLayer(ink);
  try {
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
      rx: WEATHER_CARD.radius * unit, ry: WEATHER_CARD.radius * unit }, fill);

    canvas.save();
    canvas.translate(x + paddingX, rowCentre - emojiBox.height / 2);
    canvas.drawSvg(emojiSvg, emojiBox.width, emojiBox.height);
    canvas.restore();

    main.paint(canvas, textX, rowCentre - textBlockHeight / 2);
    if (location) {
      canvas.saveLayer(dim);
      try {
        location.paint(canvas, textX, rowCentre - textBlockHeight / 2 + main.getHeight() + WEATHER_CARD.textGap * unit);
      } finally {
        canvas.restore();
      }
    }
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    ink.dispose();
    dim.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * The mention pill: one centred handle on the overlay pill the component builds for
 * itself (`MENTION_CARD` documents `MentionLayerContent.tsx:13-15`). A mention
 * carries no colours in its payload, so this is the theme's surface, edge and ink -
 * the same chrome `drawQuestionLayer` and `drawVoteLayer` are given.
 *
 * The frame is sized around the handle and never below the box it was placed in,
 * which is the rule the countdown card follows and the only one consistent with a
 * component that declares no minimum width. The handle is laid out against the
 * placed box, so a long one wraps inside it exactly as the preview's `Text` wraps -
 * that component sets no `numberOfLines` - and the card grows to hold it when it
 * does not have to. Horizontal centring is done against the card's own content
 * width rather than the paragraph's, because the two differ once the card grows.
 */
export function drawMentionLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
): void {
  const texts = mentionCardTexts(layer.payload);
  if (!texts || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const face = typefaces.get(MENTION_CARD.textFace);
  if (!face) throw new Error('The mention face is not ready for export.');

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(face, MENTION_CARD.textFace);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = MENTION_CARD.paddingX * unit;
  const paddingY = MENTION_CARD.paddingY * unit;

  const paragraphs: SkParagraph[] = [];
  /* The handle is set in the tracking its role declares. `overlayBodySemibold` is the body role at the
   * semibold weight, and it carries the role's letter spacing with it (`layerContentShared.ts:67-72` ->
   * `TypographyV2.body.letterSpacing`), so a paragraph built with `0` here sets a wider string than the
   * one the author saw — and the pill below is sized from that paragraph, so its chrome is wrong too.
   * The alignment is left for the same reason the component's `<Text>` has no alignment: `overlayPill`
   * centres its child *block*, it does not centre the lines inside it, and the block centring further
   * down (`x + paddingX + (contentWidth - handle.getMaxWidth()) / 2`) is what reproduces
   * `alignItems: 'center'`. A one-line handle is identical either way; a wrapped one is not. */
  const handle = buildCardParagraph(
    provider, paragraphs, unit, MENTION_CARD.textFace, MENTION_CARD.textSize, MENTION_CARD.textLineHeight,
    palette.textPrimary, texts.handle, Math.max(1, boxWidth - paddingX * 2), 'left', MENTION_CARD.textTracking,
  );

  const contentWidth = Math.max(handle.getMaxWidth(), boxWidth - paddingX * 2);
  const cardWidth = Math.max(contentWidth + paddingX * 2, boxWidth);
  const cardHeight = Math.max(handle.getHeight() + paddingY * 2, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(palette.surface));
  const outline = Skia.Paint();
  outline.setAntiAlias(true);
  outline.setStyle(PaintStyle.Stroke);
  outline.setStrokeWidth(MENTION_CARD.borderWidth * unit);
  outline.setColor(Skia.Color(palette.border));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, MENTION_CARD.borderWidth * unit);
  canvas.saveLayer(ink);
  try {
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
      rx: MENTION_CARD.radius * unit, ry: MENTION_CARD.radius * unit }, fill);
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
      rx: MENTION_CARD.radius * unit, ry: MENTION_CARD.radius * unit }, outline);
    handle.paint(canvas, x + paddingX + (contentWidth - handle.getMaxWidth()) / 2,
      y + (cardHeight - handle.getHeight()) / 2);
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    outline.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * The music sticker: a tile at the left, the track and the artist in the middle,
 * the play affordance at the right end, all of it inside a scrim row (`MUSIC_CARD`
 * documents `MusicLayerContent.tsx:16-73`). The row takes the width it was placed
 * in and never less than the 160pt floor the component declares, and it is as tall
 * as its tallest child plus the insets - which is what a row of views is.
 *
 * The tile is the album artwork when the document carries one, cropped with the
 * same function a photo layer is cropped with so an album cover is framed the way
 * every other image in the frame is, and clipped to the tile's own corners. When
 * the payload carries no artwork the tile is the bronze square with a music note in
 * it that the preview paints and the published frame always paints. What the export
 * never does is paint the note tile over an artwork the author chose.
 *
 * The column between the tile and the affordance is the width that is left after
 * both and the two gaps, because the component gives that column `flex: 1` - it is
 * computed here rather than measured from a font. Both lines are ellipsised at one
 * line, as the component's `numberOfLines: 1` ellipsises them. The play affordance
 * is a filled circle with a glyph in it, centred on the row, the same construction
 * the poll's timer badge and the question card's send ring use.
 */
export function drawMusicLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  artwork: SkImage | null,
): void {
  const texts = musicCardTexts(layer.payload);
  if (!texts || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const textFace = typefaces.get(MUSIC_CARD.textFace);
  const glyphFace = typefaces.get(STICKER_GLYPH_FACE);
  if (!textFace) throw new Error('The music text face is not ready for export.');
  if (!glyphFace) throw new Error('The sticker icon face is not ready for export.');

  const artworkUrl = typeof layer.payload.artworkUrl === 'string' && layer.payload.artworkUrl.length > 0
    ? layer.payload.artworkUrl : '';
  const playGlyph = stickerGlyphCharacter(STICKER_GLYPH_NAMES.play);
  const noteGlyph = stickerGlyphCharacter(STICKER_GLYPH_NAMES.musicalNotes);
  if (!playGlyph) throw new Error(`The ${STICKER_GLYPH_NAMES.play} icon is not available for export.`);
  if (!artworkUrl && !noteGlyph) {
    throw new Error(`The ${STICKER_GLYPH_NAMES.musicalNotes} icon is not available for export.`);
  }

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(textFace, MUSIC_CARD.textFace);
  provider.registerFont(glyphFace, STICKER_GLYPH_FACE);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = MUSIC_CARD.paddingX * unit;
  const paddingY = MUSIC_CARD.paddingY * unit;
  const tile = MUSIC_CARD.tile * unit;
  const playBox = MUSIC_CARD.playDiameter * unit;
  const gap = MUSIC_CARD.gap * unit;

  const cardWidth = Math.max(MUSIC_CARD.minWidth * unit, boxWidth);
  const textWidth = Math.max(1, cardWidth - paddingX * 2 - tile - playBox - gap * 2);

  const paragraphs: SkParagraph[] = [];
  /* Neither line on this card carries a letter spacing - `MusicLayerContent.tsx:56,60` names a family
   * and a size on a plain style object - so the card's paragraph builder passes the zero the table
   * records rather than the tracking a role would have brought with it. */
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', maxLines?: number,
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align,
    MUSIC_CARD.textTracking, maxLines,
  );

  const title = buildParagraph(
    MUSIC_CARD.textFace, MUSIC_CARD.titleSize, MUSIC_CARD.titleLineHeight,
    CHIP_SCRIM.text, texts.title, textWidth, 'left', 1,
  );
  const artist = texts.artist ? buildParagraph(
    MUSIC_CARD.textFace, MUSIC_CARD.artistSize, MUSIC_CARD.artistLineHeight,
    MUSIC_CARD.secondaryText, texts.artist, textWidth, 'left', 1,
  ) : null;
  const textHeight = title.getHeight() + (artist ? MUSIC_CARD.textGap * unit + artist.getHeight() : 0);

  const contentHeight = Math.max(tile, playBox, textHeight);
  const cardHeight = Math.max(paddingY * 2 + contentHeight, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;
  const tileX = x + paddingX;
  const tileY = cy - tile / 2;
  const textX = tileX + tile + gap;
  const playCx = x + cardWidth - paddingX - playBox / 2;
  const textTop = cy - textHeight / 2;

  const scrim = Skia.Paint();
  scrim.setAntiAlias(true);
  scrim.setColor(Skia.Color(CHIP_SCRIM.background));
  const tilePaint = Skia.Paint();
  tilePaint.setAntiAlias(true);
  tilePaint.setColor(Skia.Color(MUSIC_CARD.tileFill));
  const playPaint = Skia.Paint();
  playPaint.setAntiAlias(true);
  playPaint.setColor(Skia.Color(MUSIC_CARD.playFill));
  const imagePaint = Skia.Paint();
  imagePaint.setAntiAlias(true);
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  /* The music row is a scrim, not an outlined card: no edge, no pad. */
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, 0);
  canvas.saveLayer(ink);
  try {
    const frame = { rect: { x, y, width: cardWidth, height: cardHeight },
      rx: MUSIC_CARD.radius * unit, ry: MUSIC_CARD.radius * unit };
    canvas.drawRRect(frame, scrim);

    if (artwork && artworkUrl) {
      canvas.save();
      canvas.clipRRect({ rect: { x: tileX, y: tileY, width: tile, height: tile },
        rx: MUSIC_CARD.tileRadius * unit, ry: MUSIC_CARD.tileRadius * unit }, ClipOp.Intersect, true);
      const source = coverSrcRect(artwork.width(), artwork.height(), tile, tile);
      canvas.drawImageRect(artwork, source, { x: tileX, y: tileY, width: tile, height: tile }, imagePaint);
      canvas.restore();
    } else {
      canvas.drawRRect({ rect: { x: tileX, y: tileY, width: tile, height: tile },
        rx: MUSIC_CARD.tileRadius * unit, ry: MUSIC_CARD.tileRadius * unit }, tilePaint);
      const note = buildParagraph(
        STICKER_GLYPH_FACE, MUSIC_CARD.tileGlyphSize, MUSIC_CARD.tileGlyphSize,
        MUSIC_CARD.tileGlyph, noteGlyph as string, tile, 'center',
      );
      note.paint(canvas, tileX, cy - note.getHeight() / 2);
    }

    title.paint(canvas, textX, textTop);
    if (artist) artist.paint(canvas, textX, textTop + title.getHeight() + MUSIC_CARD.textGap * unit);

    canvas.drawCircle(playCx, cy, playBox / 2, playPaint);
    const play = buildParagraph(
      STICKER_GLYPH_FACE, MUSIC_CARD.playGlyphSize, MUSIC_CARD.playGlyphSize,
      MUSIC_CARD.playGlyph, playGlyph, playBox, 'center',
    );
    play.paint(canvas, playCx - playBox / 2, cy - play.getHeight() / 2);
  } finally {
    canvas.restore();
    canvas.restore();
    scrim.dispose();
    tilePaint.dispose();
    playPaint.dispose();
    imagePaint.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * The look pill: a shirt glyph and a caption inside the overlay pill the component builds for
 * itself (`LOOK_CARD` documents `LookLayerContent.tsx:13-19`). Like the mention pill this is
 * the theme's surface, edge and ink - a look carries no colours of its own - and like the
 * mention it is sized around its content and never below the box it was placed in.
 *
 * The row is laid out left to right inside the pill, which is what the component does, and the
 * row is centred in the card, which is what `overlayPill`'s `justifyContent: center` does. The
 * caption is ellipsised at one line because the component's `numberOfLines: 1` ellipsises it,
 * and it is laid out against the width the placed box leaves after the glyph and the gap, so a
 * caption too long for the box it was placed in is cut the way the preview cuts it rather than
 * pushing the pill off the frame.
 */
export function drawLookLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
): void {
  const texts = lookCardTexts(layer.payload);
  if (layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const face = typefaces.get(LOOK_CARD.textFace);
  const glyphFace = typefaces.get(STICKER_GLYPH_FACE);
  if (!face) throw new Error('The look caption face is not ready for export.');
  if (!glyphFace) throw new Error('The sticker icon face is not ready for export.');
  const shirt = stickerGlyphCharacter(STICKER_GLYPH_NAMES.shirtOutline);
  if (!shirt) throw new Error(`The ${STICKER_GLYPH_NAMES.shirtOutline} icon is not available for export.`);

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(face, LOOK_CARD.textFace);
  provider.registerFont(glyphFace, STICKER_GLYPH_FACE);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = LOOK_CARD.paddingX * unit;
  const paddingY = LOOK_CARD.paddingY * unit;
  const glyphBox = LOOK_CARD.glyphSize * unit;
  const gap = LOOK_CARD.gap * unit;

  const paragraphs: SkParagraph[] = [];
  /* The caption is meta-styled and the shirt is a glyph in a glyph face, so the tracking is named
   * per call and the glyph keeps the zero default. */
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', maxLines?: number, letterSpacing = 0,
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing, maxLines,
  );

  const caption = buildParagraph(
    LOOK_CARD.textFace, LOOK_CARD.textSize, LOOK_CARD.textLineHeight, palette.textPrimary,
    texts.caption, Math.max(1, boxWidth - paddingX * 2 - glyphBox - gap), 'left', 1, LOOK_CARD.textTracking,
  );
  const glyph = buildParagraph(
    STICKER_GLYPH_FACE, LOOK_CARD.glyphSize, LOOK_CARD.glyphSize, palette.textPrimary,
    shirt as string, glyphBox, 'center',
  );

  const contentWidth = glyphBox + gap + caption.getMaxWidth();
  const cardWidth = Math.max(contentWidth + paddingX * 2, boxWidth);
  const cardHeight = Math.max(caption.getHeight() + paddingY * 2, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;
  const rowX = x + (cardWidth - contentWidth) / 2;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(palette.surface));
  const outline = Skia.Paint();
  outline.setAntiAlias(true);
  outline.setStyle(PaintStyle.Stroke);
  outline.setStrokeWidth(LOOK_CARD.borderWidth * unit);
  outline.setColor(Skia.Color(palette.border));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, LOOK_CARD.borderWidth * unit);
  canvas.saveLayer(ink);
  try {
    const frame = { rect: { x, y, width: cardWidth, height: cardHeight },
      rx: LOOK_CARD.radius * unit, ry: LOOK_CARD.radius * unit };
    canvas.drawRRect(frame, fill);
    canvas.drawRRect(frame, outline);
    glyph.paint(canvas, rowX, cy - glyph.getHeight() / 2);
    caption.paint(canvas, rowX + glyphBox + gap, cy - caption.getHeight() / 2);
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    outline.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

/**
 * The product sticker, in whichever of its three shapes the payload describes.
 * `PRODUCT_CARD` documents `ProductLayerContent.tsx`, and this function follows the component's
 * own tests in its own order: a listing photo when the document carries one, a hotspot capsule
 * when the payload names a hotspot, otherwise the pill.
 *
 * The photo fills the box the sticker was placed in, cropped by the same function a photo layer
 * is cropped by and clipped to its own corners, because the component gives it 100% of the box
 * in both directions (`:102-103`) and rounds it with `Radius.md`. Over its bottom edge is the
 * scrim strip the component paints there: a title, and the price or the word that replaces it,
 * both ellipsised at one line as `numberOfLines: 1` ellipsises them. A sold listing gets the
 * badge at the top-right corner, sized from the word inside it. Nothing about this shape is a
 * frame around the photo - the photo *is* the frame - which is why it has no surface fill and
 * no edge.
 *
 * The two remaining shapes are pills and are sized the way the mention and look pills are:
 * around their content, never below the box they were placed in. The hotspot's stadium radius
 * is `Radius.full` clamped to the box, which is what a 999 radius does to a bounded view. The
 * price is the colour the component uses for it - brand normally, danger once sold, muted once
 * deleted - and those are theme values, so a caller that does not pass them gets a refusal
 * rather than a colour this module made up.
 */
export function drawProductLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
  snapshot: SkImage | null,
): void {
  const texts = productCardTexts(layer.payload);
  if (layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;

  const snapshotUri = typeof layer.payload.snapshotImageUrl === 'string' && layer.payload.snapshotImageUrl.length > 0
    ? layer.payload.snapshotImageUrl
    : '';
  const photo = Boolean(snapshot && snapshotUri);
  // The component's own order: photo, then hotspot, then pill (`:19-22`, `:57`).
  const hotspot = !photo && texts.hotspot.length > 0;

  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;

  const themeColour = (value: string | undefined, what: string): string => {
    if (!value) throw new Error(`The ${what} colour is not available for export.`);
    return value;
  };
  /* Called only where a price is actually painted. A listing with no amount asks for no
   * colour: the component tests the amount before the availability (`:42`, `:89`) and the
   * frame does the same (`compositionRenderer.ts:2145`), so a price nobody can read paints
   * nothing and needs no brand. */
  const priceColour = (): string => texts.sold
    ? themeColour(palette.dangerText, 'sold listing price')
    : themeColour(palette.brand, 'listing price');

  const provider = Skia.TypefaceFontProvider.Make();
  const register = (family: string): void => {
    const face = typefaces.get(family);
    if (!face) throw new Error(`The ${family} face is not ready for export.`);
    provider.registerFont(face, family);
  };
  const glyphName = STICKER_GLYPH_NAMES.bagHandleOutline;
  let bag: string | null = null;
  const faces = photo
    ? [PRODUCT_CARD.stripTextFace]
    : hotspot
      ? [PRODUCT_CARD.hotspotTextFace]
      : [PRODUCT_CARD.titleFace, PRODUCT_CARD.priceFace];
  for (const family of faces) register(family);
  if (!photo) {
    const glyphFace = typefaces.get(STICKER_GLYPH_FACE);
    if (!glyphFace) throw new Error('The sticker icon face is not ready for export.');
    provider.registerFont(glyphFace, STICKER_GLYPH_FACE);
    if (!hotspot) {
      bag = stickerGlyphCharacter(glyphName);
      if (!bag) throw new Error(`The ${glyphName} icon is not available for export.`);
    }
  }

  const paragraphs: SkParagraph[] = [];
  /* This card's three shapes are not one style: the strip, the capsule and the price are meta-styled
   * and the bag glyph is not, so every call names the tracking its own role carries. */
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', maxLines?: number, letterSpacing = 0,
    features?: SkTextFontFeatures[],
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing, maxLines,
    features,
  );
  /* An amount is set in tabular figures here for the same reason the countdown's interval is: the
   * document's money role sets money that way (`layerContentShared.ts:87`), and the width the card
   * reserves must come from the same setting the paragraph renders with. Read from
   * `PRODUCT_CARD.priceTabular` so this renderer and `compositionRenderer.ts`'s price runs cannot drift
   * apart. The word that stands in for an amount on a sold or taken listing is a word, and it keeps the
   * ordinary figures the badge beside it uses. */
  const moneyFeatures = (value: string): SkTextFontFeatures[] | undefined =>
    PRODUCT_CARD.priceTabular && value !== PRODUCT_CARD.soldWord && value !== PRODUCT_CARD.unavailableWord
      ? [{ name: 'tnum', value: 1 }]
      : undefined;

  let cardWidth = boxWidth;
  let cardHeight = boxHeight;
  let x = cx - cardWidth / 2;
  let y = cy - cardHeight / 2;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(palette.surface));
  const outline = Skia.Paint();
  outline.setAntiAlias(true);
  outline.setStyle(PaintStyle.Stroke);
  outline.setStrokeWidth(PRODUCT_CARD.borderWidth * unit);
  outline.setColor(Skia.Color(palette.border));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  /* This card is the size of the photo the author placed, so the clip is the card. What it fixes is the
   * edge: a stroke centred on the boundary was being painted at half thickness by the old clip. */
  clipCardArea(canvas, { x, y, width: cardWidth, height: cardHeight }, PRODUCT_CARD.borderWidth * unit);
  canvas.saveLayer(ink);
  try {
    if (photo && snapshot) {
      /* The listing photo. No surface, no edge: the component rounds the photo itself and the
       * image is the whole of the sticker. */
      const imagePaint = Skia.Paint();
      imagePaint.setAntiAlias(true);
      canvas.save();
      canvas.clipRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
        rx: PRODUCT_CARD.radius * unit, ry: PRODUCT_CARD.radius * unit }, ClipOp.Intersect, true);
      canvas.drawImageRect(snapshot, coverSrcRect(snapshot.width(), snapshot.height(), cardWidth, cardHeight),
        { x, y, width: cardWidth, height: cardHeight }, imagePaint);

      const stripPad = PRODUCT_CARD.stripPadding * unit;
      const textWidth = Math.max(1, cardWidth - stripPad * 2);
      const title = buildParagraph(
        PRODUCT_CARD.stripTextFace, PRODUCT_CARD.stripTextSize, PRODUCT_CARD.stripTextLineHeight,
        PRODUCT_CARD.stripInk, texts.title, textWidth, 'left', 1, PRODUCT_CARD.stripTextTracking,
      );
      const price = texts.price ? buildParagraph(
        PRODUCT_CARD.stripTextFace, PRODUCT_CARD.stripTextSize, PRODUCT_CARD.stripTextLineHeight,
        texts.deleted ? PRODUCT_CARD.stripMutedInk : priceColour(), texts.price, textWidth, 'left', 1,
        PRODUCT_CARD.stripTextTracking, moneyFeatures(texts.price),
      ) : null;
      const stripHeight = stripPad * 2 + title.getHeight()
        + (price ? PRODUCT_CARD.stripGap * unit + price.getHeight() : 0);
      const stripY = y + cardHeight - stripHeight;
      const strip = Skia.Paint();
      strip.setAntiAlias(true);
      strip.setColor(Skia.Color(PRODUCT_CARD.stripFill));
      canvas.drawRRect({ rect: { x, y: stripY, width: cardWidth, height: stripHeight },
        rx: PRODUCT_CARD.radius * unit, ry: PRODUCT_CARD.radius * unit }, strip);
      title.paint(canvas, x + stripPad, stripY + stripPad);
      if (price) price.paint(canvas, x + stripPad, stripY + stripPad + title.getHeight() + PRODUCT_CARD.stripGap * unit);
      strip.dispose();

      if (texts.sold) {
        const sold = buildParagraph(
          PRODUCT_CARD.stripTextFace, PRODUCT_CARD.stripTextSize, PRODUCT_CARD.stripTextLineHeight,
          CHIP_SCRIM.text, PRODUCT_CARD.soldWord, cardWidth, 'center', undefined, PRODUCT_CARD.stripTextTracking,
        );
        const badgePadX = PRODUCT_CARD.soldBadgePaddingX * unit;
        const badgePadY = PRODUCT_CARD.soldBadgePaddingY * unit;
        const badgeWidth = sold.getMaxWidth() + badgePadX * 2;
        const badgeHeight = sold.getHeight() + badgePadY * 2;
        const badgeX = x + cardWidth - badgeWidth - PRODUCT_CARD.soldBadgeInset * unit;
        const badgeY = y + PRODUCT_CARD.soldBadgeInset * unit;
        const badge = Skia.Paint();
        badge.setAntiAlias(true);
        badge.setColor(Skia.Color(themeColour(palette.danger, 'SOLD badge')));
        canvas.drawRRect({ rect: { x: badgeX, y: badgeY, width: badgeWidth, height: badgeHeight },
          rx: PRODUCT_CARD.soldBadgeRadius * unit, ry: PRODUCT_CARD.soldBadgeRadius * unit }, badge);
        sold.paint(canvas, badgeX + badgePadX, badgeY + badgePadY);
        badge.dispose();
      }
      canvas.restore();
      imagePaint.dispose();
    } else if (hotspot) {
      const paddingX = PRODUCT_CARD.hotspotPaddingX * unit;
      const paddingY = PRODUCT_CARD.hotspotPaddingY * unit;
      const gap = PRODUCT_CARD.hotspotGap * unit;
      const dotBox = PRODUCT_CARD.dotDiameter * unit;
      /* A sold hotspot shows no price at all: `:69` gates the price on `!isSold`, so the word
       * that stands in for the amount on the other two shapes is not drawn here. */
      const price = texts.price && !texts.sold
        ? buildParagraph(PRODUCT_CARD.hotspotTextFace, PRODUCT_CARD.hotspotTextSize,
          PRODUCT_CARD.hotspotTextLineHeight, priceColour(), texts.price, boxWidth, 'left', 1,
          PRODUCT_CARD.hotspotTextTracking, moneyFeatures(texts.price))
        : null;
      // `hotspotLabel` has `flex: 1` (`:66`): it takes what the dot and the price leave.
      const label = buildParagraph(
        PRODUCT_CARD.hotspotTextFace, PRODUCT_CARD.hotspotTextSize, PRODUCT_CARD.hotspotTextLineHeight,
        palette.textPrimary, texts.hotspot,
        Math.max(1, boxWidth - paddingX * 2 - dotBox - gap - (price ? gap + price.getMaxWidth() : 0)), 'left', 1,
        PRODUCT_CARD.hotspotTextTracking,
      );
      const contentWidth = dotBox + gap + label.getMaxWidth() + (price ? gap + price.getMaxWidth() : 0);
      const contentHeight = Math.max(dotBox, label.getHeight(), price?.getHeight() ?? 0);
      cardWidth = Math.max(contentWidth + paddingX * 2, boxWidth);
      cardHeight = Math.max(contentHeight + paddingY * 2, boxHeight);
      x = cx - cardWidth / 2;
      y = cy - cardHeight / 2;
      const radius = Math.min(cardWidth, cardHeight) / 2;
      const groupX = x + (cardWidth - contentWidth) / 2;

      canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight }, rx: radius, ry: radius }, fill);
      canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight }, rx: radius, ry: radius }, outline);
      const dotCx = groupX + dotBox / 2;
      const dotFill = Skia.Paint();
      dotFill.setAntiAlias(true);
      dotFill.setColor(Skia.Color(palette.textPrimary));
      canvas.drawCircle(dotCx, cy, dotBox / 2, dotFill);
      const brand = Skia.Paint();
      brand.setAntiAlias(true);
      brand.setStyle(PaintStyle.Stroke);
      brand.setStrokeWidth(PRODUCT_CARD.borderWidth * unit);
      brand.setColor(Skia.Color(themeColour(palette.brand, 'hotspot edge')));
      canvas.drawCircle(dotCx, cy, dotBox / 2, brand);
      label.paint(canvas, groupX + dotBox + gap, cy - label.getHeight() / 2);
      if (price) price.paint(canvas, groupX + dotBox + gap + label.getMaxWidth() + gap, cy - price.getHeight() / 2);
      dotFill.dispose();
      brand.dispose();
    } else {
      const paddingX = PRODUCT_CARD.pillPaddingX * unit;
      const paddingY = PRODUCT_CARD.pillPaddingY * unit;
      const rowGap = PRODUCT_CARD.pillRowGap * unit;
      const glyphBox = PRODUCT_CARD.glyphSize * unit;
      const innerWidth = Math.max(1, boxWidth - paddingX * 2);
      const title = buildParagraph(
        PRODUCT_CARD.titleFace, PRODUCT_CARD.titleSize, PRODUCT_CARD.titleLineHeight,
        palette.textPrimary, texts.title, Math.max(1, innerWidth - glyphBox - rowGap), 'left', 1,
        PRODUCT_CARD.titleTracking,
      );
      // The price is a second block under the row, at `overlayAccent`'s own 15/20, and the
      // component sets no `numberOfLines` on it, so it is allowed to take a second line.
      /* A deleted listing prices itself in muted ink (`:90`), a sold one in `dangerText` and an
       * active one in brand. The muted value is one this module always has. */
      const price = texts.price ? buildParagraph(
        PRODUCT_CARD.priceFace, PRODUCT_CARD.priceSize, PRODUCT_CARD.priceLineHeight,
        texts.deleted ? palette.textMuted : priceColour(), texts.price, innerWidth, 'left', undefined,
        PRODUCT_CARD.priceTracking, moneyFeatures(texts.price),
      ) : null;
      const bag_ = buildParagraph(
        STICKER_GLYPH_FACE, PRODUCT_CARD.glyphSize, PRODUCT_CARD.glyphSize, palette.textPrimary,
        bag as string, glyphBox, 'center',
      );
      const rowWidth = glyphBox + rowGap + title.getMaxWidth();
      cardWidth = Math.max(Math.max(rowWidth, price?.getMaxWidth() ?? 0) + paddingX * 2, boxWidth);
      cardHeight = Math.max(Math.max(glyphBox, title.getHeight())
        + (price ? price.getHeight() : 0) + paddingY * 2, boxHeight);
      x = cx - cardWidth / 2;
      y = cy - cardHeight / 2;
      const rowX = x + (cardWidth - rowWidth) / 2;

      canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
        rx: PRODUCT_CARD.radius * unit, ry: PRODUCT_CARD.radius * unit }, fill);
      canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight },
        rx: PRODUCT_CARD.radius * unit, ry: PRODUCT_CARD.radius * unit }, outline);
      bag_.paint(canvas, rowX, cy - bag_.getHeight() / 2);
      title.paint(canvas, rowX + glyphBox + rowGap, cy - title.getHeight() / 2);
      if (price) {
        /* `overlayPill` centres its children (`layerContentShared.ts:46`): the row
         * and the price are each centred on the pill as their own block, so the
         * price is not left-aligned under the row's left edge. */
        const priceTop = cy + Math.max(glyphBox, title.getHeight()) / 2;
        price.paint(canvas, x + (cardWidth - price.getMaxWidth()) / 2, priceTop);
      }
      bag_.dispose();
    }
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    outline.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}
