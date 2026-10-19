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
  type SkCanvas, type SkParagraph, type SkTypeface } from '@shopify/react-native-skia';
import { TEXT_REFERENCE_WIDTH } from './textTypography';
import { CARD, COUNTDOWN_CARD, QUESTION_CARD, VOTE_CARD,
  countdownCardLabel, countdownCardReadout, questionCardTexts, voteCardTexts,
  type CardTextPayload, type OverlayPalette } from './stickerCardGeometry';
import { STICKER_GLYPH_FACE, stickerGlyphCharacter } from './stickerGlyphs';

export { CARD, COUNTDOWN_CARD, QUESTION_CARD, VOTE_CARD,
  countdownCardLabel, countdownCardReadout, questionCardTexts, voteCardTexts } from './stickerCardGeometry';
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
    promptColor, texts.prompt, promptWidth, 'center',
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
  canvas.clipRect({ x: cx - boxWidth / 2, y: cy - boxHeight / 2, width: boxWidth, height: boxHeight }, ClipOp.Intersect, true);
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
      palette.textPrimary, texts.timerLabel, contentWidth, 'left')
    : null;
  const glyphBox = VOTE_CARD.timerGlyphSize * unit;
  const badgeHeight = (VOTE_CARD.timerPaddingY * 2 + VOTE_CARD.timerLabelLineHeight) * unit;
  const badgeWidth = badgeLabel
    ? (VOTE_CARD.timerPaddingX * 2 + VOTE_CARD.timerGlyphSize + VOTE_CARD.timerGap) * unit + badgeLabel.getMaxWidth()
    : 0;

  const titleWidth = badgeLabel ? Math.max(1, contentWidth - gap - badgeWidth) : contentWidth;
  const title = buildParagraph(
    VOTE_CARD.titleFace, VOTE_CARD.titleSize, VOTE_CARD.titleLineHeight,
    palette.textPrimary, texts.question, titleWidth, badgeLabel ? 'left' : 'center',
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
  canvas.clipRect({ x: cx - boxWidth / 2, y: cy - boxHeight / 2, width: boxWidth, height: boxHeight }, ClipOp.Intersect, true);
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
        palette.textPrimary, option.label, innerWidth, 'center', 0, 1);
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
  ): SkParagraph => buildCardParagraph(
    provider, paragraphs, unit, family, size, lineHeight, color, text, width, align, letterSpacing,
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
  const time = buildParagraph(COUNTDOWN_CARD.timeFace, COUNTDOWN_CARD.timeSize, COUNTDOWN_CARD.timeLineHeight,
    textInk, countdownCardReadout(layer.payload, nowMs), contentWidth, 'center', COUNTDOWN_CARD.timeTracking);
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
  canvas.clipRect({ x: cx - boxWidth / 2, y: cy - boxHeight / 2, width: boxWidth, height: boxHeight }, ClipOp.Intersect, true);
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
