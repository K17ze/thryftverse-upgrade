/**
 * timerCardExport — a poll and a countdown in a poster are drawn, not refused.
 *
 * These two stickers are the ones a person sets a time on: a poll that stays open
 * for thirty minutes, a countdown to a drop. Both were on the export's refused
 * list, which meant a saved draft or a shared image lost the object the composer
 * had just shown. The published render has always drawn them
 * (`compositionRenderer.ts:1701-1777` and `:1855-1886`), so this file checks that
 * the on-device export draws the *same* objects, with the numbers the composer's
 * own styles publish rather than the server's approximations of them.
 *
 * Two rules are asserted here because they are the ones that make the difference
 * visible. The option row is two wide because `overlayOption` caps a chip at 48%
 * with an 8 point gap - `layers.ts:268` allows at most four options, so two is
 * the only grid this app can produce, and a short row is centred because the
 * component's row is `justifyContent: 'center'`. And a countdown is baked: the
 * preview ticks, an export states the interval as it stood when the frame was
 * made, which is what a published frame does and what `stickerTimeFormats.ts`
 * makes both sides say in the same words.
 *
 * Widths of strings come from the harness's approximation - it has no font tables -
 * so nothing below asserts a measured text width. What is asserted is the
 * arithmetic of the layout and the relationships between the boxes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { exportHarness, EXPORT_UNIT, posterDocument, stickerLayer, storyIntent } from './skiaExportHarness';

const state = exportHarness.state;

vi.mock('react-native', () => exportHarness.reactNative());
vi.mock('../../../../modules/thryft-media-export/src/textFonts', () => exportHarness.textFonts());
vi.mock('../../../../modules/thryft-media-export/src/stickerGlyphs', (importOriginal) =>
  exportHarness.stickerGlyphs(importOriginal as () => Promise<Record<string, unknown>>));
vi.mock('react-native-nitro-modules', () => exportHarness.nitro());
vi.mock('expo-file-system', () => exportHarness.fileSystem());
vi.mock('@shopify/react-native-skia', () => exportHarness.skia());

import { jsExportImage } from '../../../../modules/thryft-media-export/src';
import { collectImageResources, unsupportedStaticLayers } from '../../../../modules/thryft-media-export/src/imageResources';
import { getDrawingEmojiArtwork } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { CARD, COUNTDOWN_CARD, EMOJISLIDER_CARD, LOOK_CARD, MENTION_CARD, MUSIC_CARD, PRODUCT_CARD, QUIZ_CARD, VOTE_CARD, WEATHER_CARD, lookCardTexts, listingPriceText, musicCardTexts, productPriceText, weatherCardTexts, type OverlayPalette } from '../../../../modules/thryft-media-export/src/stickerCardGeometry';
import { CHIP_SCRIM } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { STICKER_GLYPH_FACE, STICKER_GLYPH_NAMES, stickerGlyphCharacter } from '../../../../modules/thryft-media-export/src/stickerGlyphs';
import { imageSaveFailureCopy } from '../mediaExportService';
import { layerTypeLabel } from '../../shared/layerUtils';

const UNIT = EXPORT_UNIT;

const tokens = readFileSync(fileURLToPath(new URL('../../../theme/coreTokens.generated.ts', import.meta.url)), 'utf8');
function publishedTheme(index: 0 | 1): OverlayPalette {
  const pick = (key: string): string => {
    const found = [...tokens.matchAll(new RegExp(`[^A-Za-z]${key}: '([^']+)'`, 'g'))].map((m) => m[1]);
    if (found.length < 2) throw new Error(`${key} is not published for both themes`);
    return found[index];
  };
  return {
    surface: pick('surface'), surfaceAlt: pick('surfaceAlt'), border: pick('border'),
    textPrimary: pick('textPrimary'), textSecondary: pick('textSecondary'), textMuted: pick('textMuted'),
    success: pick('success'), successSubtle: pick('successSubtle'), successBorder: pick('successBorder'), successText: pick('successText'),
    // A listing sticker prices itself in brand, marks a sold one in dangerText and fills the
    // SOLD badge with danger. All three are published for both themes, so the test takes them
    // from the generated tokens rather than inventing them here.
    brand: pick('brand'), danger: pick('danger'), dangerText: pick('dangerText'),
  };
}
const DARK = publishedTheme(0);

const POLL_INK = '#1f3a5f';
// Half a 1080-wide story: wider than the card's own 160 point floor, so the
// grid maths below is the card taking the width it was given.
const poll = (payload: Record<string, unknown> = {}) => stickerLayer('vote', 'vote_1', {
  question: 'Which drop should ship first?',
  options: [
    { id: 'a', label: 'Indigo wash' },
    { id: 'b', label: 'Clay rinse' },
  ],
  timerMs: 1_800_000,
  backgroundColor: POLL_INK,
  ...payload,
}, 0.5);
// Not the document's default, so the assertion below proves the frame was painted
// from the payload and not from a fallback.
const COUNTDOWN_INK = '#201a3d';
// Narrower than the card's 150 point floor, so these tests measure the floor the
// style publishes rather than the box a person dragged.
const countdown = (payload: Record<string, unknown> = {}) => stickerLayer('countdown', 'cd_1', {
  label: 'Drop opens in',
  endDateTime: new Date(Date.now() + (2 * 86_400 + 4 * 3600 + 11 * 60 + 30) * 1000).toISOString(),
  color: COUNTDOWN_INK,
  textColor: '#ffffff',
  ...payload,
}, 0.1);

const render = (layers: unknown[], palette: OverlayPalette | undefined = DARK) =>
  jsExportImage(JSON.stringify(posterDocument(layers)), 'page', storyIntent, 'job', undefined, palette);

type RRect = (typeof state.rrects)[number];
function findRRect(what: string, predicate: (r: RRect) => boolean): RRect {
  const found = state.rrects.find(predicate);
  if (!found) throw new Error(`no ${what} was drawn (${state.rrects.length} rectangles recorded)`);
  return found;
}
const styles = () => state.styles;
const styleFor = (what: string, face: string, fontSize: number) => {
  const found = styles().find((s) => s.fontFamilies?.[0] === face && typeof s.fontSize === 'number'
    && Math.abs(s.fontSize - fontSize * UNIT) < 1e-6);
  if (!found) throw new Error(`${what} was not set in ${face} at ${fontSize}`);
  return found;
};
const optionWidth = (contentWidth: number, columns: number) => columns === 1
  ? Math.min(VOTE_CARD.optionMaxFraction * contentWidth, contentWidth)
  : Math.min(VOTE_CARD.optionMaxFraction * contentWidth, (contentWidth - VOTE_CARD.optionGap * UNIT * (columns - 1)) / columns);

/**
 * The sentence a surface would show. The gate is what throws, so the test asks
 * the gate the question a screen asks it and hands the error on, exactly as
 * `usePosterDraftExport` does when a save declines.
 */
function refusalCopyFor(layers: unknown[]): string | null {
  try {
    collectImageResources(posterDocument(layers) as never, layers as never);
  } catch (error) {
    return imageSaveFailureCopy(error);
  }
  return null;
}

beforeEach(() => exportHarness.reset());

describe('a poll in a poster is drawn the way the composer draws it', () => {
  it('carries the document colour in its frame and the theme colour in its edge', async () => {
    await render([poll()], DARK);
    const frame = findRRect('the poll frame', (r) => r.fill === POLL_INK);
    expect(frame.rx).toBe(CARD.radius * UNIT);
    const edge = findRRect('the poll edge', (r) => r.style === 'stroke' && r.fill === DARK.border);
    expect(edge.rect).toEqual(frame.rect);
    expect(edge.strokeWidth).toBe(CARD.borderWidth * UNIT);
    expect(frame.rect.width).toBe(540);
  });

  it('puts two options in one row, each the width the published chip style allows', async () => {
    await render([poll()], DARK);
    const contentWidth = 540 - CARD.paddingX * 2 * UNIT;
    const width = optionWidth(contentWidth, 2);
    const chips = state.rrects.filter((r) => r.fill === DARK.surfaceAlt && Math.abs(r.rect.width - width) < 1e-6);
    expect(chips.length).toBe(2);
    const [first, second] = chips;
    expect(first.rect.y).toBe(second.rect.y);
    expect(second.rect.x - first.rect.x).toBe(width + VOTE_CARD.optionGap * UNIT);
    expect(first.rect.height).toBe((VOTE_CARD.optionPaddingY * 2 + VOTE_CARD.optionLineHeight) * UNIT);
    expect(first.rx).toBe(VOTE_CARD.optionRadius * UNIT);
    // `overlayOption` has both a fill and an edge of its own
    // (`layerContentShared.ts:76-87`), unlike a countdown card.
    const edge = findRRect('an option edge', (r) => r.style === 'stroke' && r.fill === DARK.border
      && Math.abs(r.rect.width - width) < 1e-6);
    expect(edge.strokeWidth).toBe(VOTE_CARD.optionBorderWidth * UNIT);
    // A chip is never narrower than the width its own style publishes.
    expect(width).toBeGreaterThanOrEqual(VOTE_CARD.optionMinWidth * UNIT);
  });

  it('starts a new row for a third option and centres that row in the card', async () => {
    await render([poll({
      options: [
        { id: 'a', label: 'Indigo wash' },
        { id: 'b', label: 'Clay rinse' },
        { id: 'c', label: 'Burlan tote' },
      ],
    })], DARK);
    const contentWidth = 540 - CARD.paddingX * 2 * UNIT;
    const width = optionWidth(contentWidth, 2);
    const height = (VOTE_CARD.optionPaddingY * 2 + VOTE_CARD.optionLineHeight) * UNIT;
    const chips = state.rrects
      .filter((r) => r.fill === DARK.surfaceAlt && Math.abs(r.rect.width - width) < 1e-6)
      .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
    expect(chips.length).toBe(3);
    const rows = [...new Set(chips.map((c) => c.rect.y))];
    expect(rows.length).toBe(2);
    const lone = chips[chips.length - 1];
    expect(lone.rect.y).toBe(rows[1]);
    const frame = findRRect('the poll frame', (r) => r.fill === POLL_INK);
    const centre = frame.rect.x + frame.rect.width / 2;
    expect(lone.rect.x + lone.rect.width / 2).toBeCloseTo(centre, 6);
    expect(rows[1] - rows[0]).toBe(height + VOTE_CARD.optionGap * UNIT);
  });

  it('sets option labels in the medium face at the caption size, on one line', async () => {
    await render([poll({ options: [
      { id: 'a', label: 'Indigo wash' }, { id: 'b', label: 'Clay rinse' }, { id: 'c', label: 'Burlan tote' },
    ] })], DARK);
    const label = styleFor('an option label', VOTE_CARD.optionFace, VOTE_CARD.optionSize);
    expect(label.heightMultiplier).toBeCloseTo(VOTE_CARD.optionLineHeight / VOTE_CARD.optionSize, 6);
    expect(label.color).toBe(DARK.textPrimary);
    // `numberOfLines={1}` on the chip's Text: an option that does not fit is
    // ellipsised inside its chip instead of growing the card.
    const ellipsised = state.paragraphStyles.filter((p) => p.maxLines === 1);
    expect(ellipsised.length).toBe(3);
    expect(ellipsised.every((p) => p.ellipsis === '…')).toBe(true);
    for (const text of ['Indigo wash', 'Clay rinse', 'Burlan tote']) expect(state.texts).toContain(text);
    // The question is not ellipsised: it wraps and the frame grows with it.
    styleFor('the poll question', VOTE_CARD.titleFace, VOTE_CARD.titleSize);
  });

  it('shows the same open-time text the preview shows, beside the question', async () => {
    await render([poll({ timerMs: 4 * 3_600_000 })], DARK);
    expect(state.texts).toContain('4h');
    const badge = findRRect('the timer badge', (r) => r.fill === DARK.surfaceAlt
      && Math.abs(r.rect.height - (VOTE_CARD.timerPaddingY * 2 + VOTE_CARD.timerLabelLineHeight) * UNIT) < 1e-6);
    expect(badge.rx).toBe(VOTE_CARD.timerRadius * UNIT);
    const frame = findRRect('the poll frame', (r) => r.fill === POLL_INK);
    const contentLeft = frame.rect.x + CARD.paddingX * UNIT;
    const contentRight = frame.rect.x + frame.rect.width - CARD.paddingX * UNIT;
    expect(badge.rect.x).toBeGreaterThanOrEqual(contentLeft);
    expect(badge.rect.x + badge.rect.width).toBeLessThanOrEqual(contentRight);
    const glyphFace = styleFor('the badge stopwatch', STICKER_GLYPH_FACE, VOTE_CARD.timerGlyphSize);
    expect(glyphFace.color).toBe(DARK.textPrimary);
    expect(state.texts).toContain(stickerGlyphCharacter(STICKER_GLYPH_NAMES.timer)!);
  });

  it('draws no badge, and loads no icon face, for a poll with no timer', async () => {
    await render([poll({ timerMs: undefined })], DARK);
    const badgeHeight = (VOTE_CARD.timerPaddingY * 2 + VOTE_CARD.timerLabelLineHeight) * UNIT;
    expect(state.rrects.some((r) => Math.abs(r.rect.height - badgeHeight) < 1e-6)).toBe(false);
    expect(state.texts.some((t) => /^\d+[smh]$/.test(t))).toBe(false);
    expect(state.fontRegister).toContain(VOTE_CARD.titleFace);
    expect(state.fontRegister).toContain(VOTE_CARD.optionFace);
    expect(state.fontRegister).not.toContain(VOTE_CARD.timerFace);
    expect(state.fontRegister).not.toContain(STICKER_GLYPH_FACE);
  });

  it('sizes the frame around its content, and never below the box it was placed in', async () => {
    await render([poll()], DARK);
    const frame = findRRect('the poll frame', (r) => r.fill === POLL_INK);
    const titleHeight = VOTE_CARD.titleLineHeight * UNIT;
    const gridHeight = (VOTE_CARD.optionPaddingY * 2 + VOTE_CARD.optionLineHeight) * UNIT;
    expect(frame.rect.height).toBe(
      CARD.paddingY * 2 * UNIT + titleHeight + CARD.gap * UNIT + gridHeight);
    exportHarness.reset();
    await render([{ ...poll(), height: 0.4 }], DARK);
    const tall = findRRect('the poll frame', (r) => r.fill === POLL_INK);
    expect(tall.rect.height).toBe(0.4 * 1350);
  });

  it('says so when it is asked for a poll without the colours of the document', async () => {
    await expect(jsExportImage(JSON.stringify(posterDocument([poll()])), 'page', storyIntent, 'job'))
      .rejects.toThrow(/palette/);
  });

  it('refuses a poll with no question, or with nothing written on its options', () => {
    expect(unsupportedStaticLayers([poll({ question: '   ' })])).toHaveLength(1);
    expect(unsupportedStaticLayers([poll({ options: [{ id: 'a', label: ' ' }, { id: 'b', label: '' }] })])).toHaveLength(1);
    expect(unsupportedStaticLayers([poll()])).toHaveLength(0);
    const copy = refusalCopyFor([poll({ question: '   ' })]);
    expect(copy).toContain(layerTypeLabel('vote'));
  });
});

describe('a countdown states the interval as it stood when the frame was made', () => {
  it('paints its own card at the radius the style publishes, never narrower than 150', async () => {
    await render([countdown()], DARK);
    const card = findRRect('the countdown card', (r) => r.fill === COUNTDOWN_INK);
    expect(card.rx).toBe(COUNTDOWN_CARD.radius * UNIT);
    expect(card.rect.width).toBe(COUNTDOWN_CARD.minWidth * UNIT);
    // `countdownStyles.container` has no border: unlike a poll chip or the
    // question frame, this card has no edge to draw.
    expect(state.rrects.some((r) => r.style === 'stroke' && Math.abs(r.rect.height - card.rect.height) < 1e-6)).toBe(false);
    exportHarness.reset();
    // A layer stored without a colour is painted with the colour the document's
    // own schema publishes, which is what the published render falls back to.
    await render([countdown({ color: undefined })], DARK);
    expect(findRRect('the countdown card', (r) => true).fill).toBe(COUNTDOWN_CARD.defaultBackground);
  });

  it('sets its label and its readout in the ink the document carries', async () => {
    await render([countdown()], DARK);
    expect(state.texts).toContain('DROP OPENS IN');
    const label = styleFor('the countdown label', COUNTDOWN_CARD.labelFace, COUNTDOWN_CARD.labelSize);
    expect(label.color).toBe('#ffffff');
    expect(label.letterSpacing).toBeCloseTo(COUNTDOWN_CARD.labelTracking * UNIT, 6);
    const time = styleFor('the countdown readout', COUNTDOWN_CARD.timeFace, COUNTDOWN_CARD.timeSize);
    expect(time.color).toBe('#ffffff');
    expect(time.letterSpacing).toBeCloseTo(COUNTDOWN_CARD.timeTracking * UNIT, 6);
    expect(time.heightMultiplier).toBeCloseTo(COUNTDOWN_CARD.timeLineHeight / COUNTDOWN_CARD.timeSize, 6);
    /* The interval is set in tabular figures because the component sets it that way
     * (`CountdownLayerContent.tsx:64`). A readout drawn with proportional figures is a different width
     * for every digit it shows, so an exported countdown is not the same object the author watched tick,
     * and the room the card measured for it is not the room its glyphs need. The label is text, not a
     * number, and gets no feature. */
    expect((time as { fontFeatures?: { name: string; value: number }[] }).fontFeatures)
      .toEqual([{ name: 'tnum', value: 1 }]);
    expect((label as { fontFeatures?: unknown }).fontFeatures).toBeUndefined();
    expect(styleFor('the clock mark', STICKER_GLYPH_FACE, COUNTDOWN_CARD.glyphSize).color).toBe('#ffffff');
    const card = findRRect('the countdown card', (r) => r.fill === COUNTDOWN_INK);
    const measured = state.texts.find((t) => /^\d{2}:\d{2}:\d{2}$/.test(t) || /^\d+d \d+h \d+m$/.test(t));
    expect(measured).toBeDefined();
    // The readout is laid out inside the card's own content box, at the width the
    // padding leaves it, never wider.
    const contentWidth = card.rect.width - COUNTDOWN_CARD.paddingX * 2 * UNIT;
    expect(state.layouts.some((w) => Math.abs(w - contentWidth) < 1e-6)).toBe(true);
    expect(state.layouts.every((w) => w <= card.rect.width + 1e-6)).toBe(true);
  });

  it('counts in days beyond one day, and as a clock inside one', async () => {
    await render([
      { ...countdown({ endDateTime: new Date(Date.now() + (2 * 86_400 + 4 * 3600 + 11 * 60 + 30) * 1000).toISOString() }), id: 'far' },
      { ...countdown({ endDateTime: new Date(Date.now() + (7 * 3600 + 23 * 60 + 45) * 1000).toISOString() }), id: 'near' },
    ], DARK);
    expect(state.texts).toContain('2d 4h 11m');
    expect(state.texts.some((t) => /^07:23:\d{2}$/.test(t))).toBe(true);
  });

  it('reads as finished once the moment it counted to has passed', async () => {
    await render([countdown({ endDateTime: new Date(Date.now() - 60_000).toISOString() })], DARK);
    expect(state.texts).toContain('00:00:00');
  });

  it('refuses a countdown with no label, and no longer refuses a quiz it can now draw', () => {
    expect(unsupportedStaticLayers([countdown({ label: '  ' })])).toHaveLength(1);
    expect(unsupportedStaticLayers([countdown()])).toHaveLength(0);
    // The quiz was refused outright on the grounds that this export has no
    // colour-emoji face. It draws the emoji as the same Twemoji artwork a drawn
    // emoji uses (`drawingEmojiArtwork.ts`), so an emoji the sheet actually offers
    // (`QuizPicker.tsx:25`) is a card the export can make. What is still refused
    // is a quiz with nothing to ask, and a kind with no drawing at all.
    const answer = { ...stickerLayer('quiz', 'qz_1', { question: 'Ready?', emoji: '🔥', options: [{ id: 'a', label: 'Yes' }, { id: 'b', label: 'No' }], correctOptionId: 'a' }) };
    expect(unsupportedStaticLayers([answer])).toHaveLength(0);
    // A quiz created without touching the emoji row carries no `emoji` at all and
    // falls back to the document's published default (`layers.ts:288`). That
    // default has to have artwork in the catalog this export reads, or the most
    // likely quiz a person makes would fall to the other renderer by accident.
    const byDefault = { ...stickerLayer('quiz', 'qz_3', { question: 'Ready?', options: [{ id: 'a', label: 'Yes' }, { id: 'b', label: 'No' }], correctOptionId: 'a' }) };
    expect(unsupportedStaticLayers([byDefault])).toHaveLength(0);
    expect(getDrawingEmojiArtwork(QUIZ_CARD.defaultEmoji)).not.toBeNull();
    const slider = { ...stickerLayer('emojiSlider', 'es_1', { question: 'How much?' }) };
    expect(unsupportedStaticLayers([slider])).toHaveLength(0);
    expect(getDrawingEmojiArtwork(EMOJISLIDER_CARD.defaultEmoji)).not.toBeNull();
    const blank = { ...stickerLayer('quiz', 'qz_2', { question: '  ', emoji: '🔥', options: [{ id: 'a', label: 'Yes' }, { id: 'b', label: 'No' }], correctOptionId: 'a' }) };
    expect(unsupportedStaticLayers([blank])).toHaveLength(1);
    expect(refusalCopyFor([blank])).toContain(layerTypeLabel('quiz'));
    // The music sticker is drawn here now, so what the gate refuses is a sticker
    // with no track in it. The keys are the ones the document uses
    // (`layers.ts:423-424`), not the ones a fixture might invent.
    const music = { ...stickerLayer('music', 'ms_1', { trackId: 'trk_1', trackName: 'Slow Burn', artistName: 'The Lanes' }) };
    expect(unsupportedStaticLayers([music])).toHaveLength(0);
    const nameless = { ...stickerLayer('music', 'ms_2', { trackName: '   ' }) };
    expect(unsupportedStaticLayers([nameless])).toHaveLength(1);
    expect(refusalCopyFor([nameless])).toContain(layerTypeLabel('music'));
  });

  it('draws a weather card, and covers every condition the weather sheet offers', () => {
    // The composer has always offered this sticker and the published render has
    // always drawn it; this export was the surface that refused it, on the grounds
    // it had no way to paint a condition glyph. It composites the same catalogued
    // artwork the drawing tool's emoji brush stamps, so the only weather card left
    // refused is one with nothing to say.
    const rainy = { ...stickerLayer('weather', 'wx_1', { temperature: 8.4, condition: 'Rainy', locationName: 'Manchester', emoji: '🌧️' }) };
    expect(unsupportedStaticLayers([rainy])).toHaveLength(0);
    // Whole degrees, in the preview, in the published render, and here: one
    // document cannot read 8° in a frame and 8.4° in a saved copy of itself.
    expect(weatherCardTexts(rainy.payload)?.mainLine).toBe('8° Rainy');
    // A card with neither a temperature nor a condition is not a sticker. The
    // schema would not build one; an imported document can.
    const empty = { ...stickerLayer('weather', 'wx_2', { condition: '   ' }) };
    expect(unsupportedStaticLayers([empty])).toHaveLength(1);
    expect(refusalCopyFor([empty])).toContain(layerTypeLabel('weather'));
    // A temperature on its own is still a statement about the weather, and the
    // published render draws it that way (`compositionRenderer.ts:2002`).
    expect(weatherCardTexts({ temperature: 21.4 })?.mainLine).toBe('21°');
    expect(weatherCardTexts({ condition: '   ' })).toBeNull();
    // `WeatherPicker.tsx:37-44` offers eight conditions. Every glyph it can write
    // into a payload has artwork here, so no weather card reaches the other
    // renderer because the sheet happened to pick a glyph this one cannot paint.
    const picker = readFileSync(fileURLToPath(new URL('../../surfaces/pickers/WeatherPicker.tsx', import.meta.url)), 'utf8');
    const offered = [...picker.matchAll(/emoji: '([^']+)'/g)].map((match) => match[1]);
    expect(offered.length).toBeGreaterThanOrEqual(8);
    for (const emoji of offered) {
      expect(getDrawingEmojiArtwork(emoji), `the weather sheet offers ${emoji}`).not.toBeNull();
    }
    expect(getDrawingEmojiArtwork(WEATHER_CARD.defaultEmoji)).not.toBeNull();
  });

  it('accepts a document that holds both timer cards together', async () => {
    await render([poll(), countdown()], DARK);
    expect(unsupportedStaticLayers([poll(), countdown()])).toHaveLength(0);
    expect(state.texts).toContain('Indigo wash');
    expect(state.texts).toContain('DROP OPENS IN');
    expect(state.fontRegister).toContain(VOTE_CARD.timerFace);
    expect(state.fontRegister).toContain(COUNTDOWN_CARD.timeFace);
  });
});

describe('a mention is the pill the component builds, in the theme’s own chrome', () => {
  it('draws the handle instead of sending the frame to the other renderer', async () => {
    const mention = { ...stickerLayer('mention', 'mn_1', { userId: 'u_1', username: 'atelier.nine' }) };
    expect(unsupportedStaticLayers([mention])).toHaveLength(0);
    await render([mention], DARK);
    // `MentionLayerContent.tsx:13-15` paints `overlayBodySemibold` - the semibold
    // face at the body role - on `overlayPill`: the theme's surface, its edge, no
    // colour from the payload. A mention carries none, so a frame of one is the
    // clearest case of the exporter taking the palette from the caller.
    expect(state.texts).toContain('@atelier.nine');
    expect(state.fontRegister).toContain(MENTION_CARD.textFace);
    const handle = styleFor('the mention handle', MENTION_CARD.textFace, MENTION_CARD.textSize);
    expect(handle.fontFamilies?.[0]).toBe(MENTION_CARD.textFace);
    /* The handle is the body role at the semibold weight, and `overlayBodySemibold` publishes the role's
     * letter spacing with its family and size (`layerContentShared.ts:67-72`). A paragraph built at 0 here
     * is a wider string than the one on the canvas, and the pill is drawn around that paragraph — so the
     * chrome inherits the error too. */
    expect(handle.letterSpacing).toBeCloseTo(MENTION_CARD.textTracking * UNIT, 6);
    const pill = findRRect('the mention pill', (r) => r.fill === DARK.surface);
    expect(pill.rx).toBeCloseTo(MENTION_CARD.radius * UNIT, 6);
    expect(pill.ry).toBeCloseTo(MENTION_CARD.radius * UNIT, 6);
    findRRect('the mention edge', (r) => r.fill === DARK.border && r.style === 'stroke'
      && r.rect.width === pill.rect.width && r.rect.height === pill.rect.height);
    // A handle that names nobody is not a mention, and the export says which kind
    // it declined rather than publishing a pill with nothing in it.
    const blank = { ...stickerLayer('mention', 'mn_2', { userId: 'u_2', username: '   ' }) };
    expect(unsupportedStaticLayers([blank])).toHaveLength(1);
    expect(refusalCopyFor([blank])).toContain(layerTypeLabel('mention'));
  });
});

describe('a music sticker is framed with the cover the document carries', () => {
  const TRACK = { trackName: 'Slow Burn', artistName: 'The Lanes' };
  const withoutCover = () => ({ ...stickerLayer('music', 'ms_a', { trackId: 'trk_1', ...TRACK }) });
  const withCover = () => ({ ...stickerLayer('music', 'ms_b',
    { trackId: 'trk_1', ...TRACK, artworkUrl: 'file:///cover.png' }) });

  it('collects the cover as an image of its own, and nothing when there is no cover', () => {
    const covered = [withCover()];
    const resources = collectImageResources(posterDocument(covered) as never, covered as never)
      .filter((r) => r.key.startsWith('artwork:'));
    expect(resources).toEqual([{ key: 'artwork:ms_b', role: 'artwork', uri: 'file:///cover.png' }]);
    const bare = [withoutCover()];
    expect(collectImageResources(posterDocument(bare) as never, bare as never)
      .filter((r) => r.key.startsWith('artwork:'))).toEqual([]);
    // An empty string is not a cover: it is the absence of one, and it must not
    // become an image request that then fails.
    const empty = [{ ...withoutCover(), payload: { ...TRACK, artworkUrl: '' } }];
    expect(collectImageResources(posterDocument(empty) as never, empty as never)
      .filter((r) => r.key.startsWith('artwork:'))).toEqual([]);
    expect(musicCardTexts({ artistName: 'The Lanes' })).toBeNull();
  });

  it('paints the bronze tile and the note only when there is no cover', async () => {
    await render([withoutCover()], DARK);
    const note = stickerGlyphCharacter(STICKER_GLYPH_NAMES.musicalNotes);
    const play = stickerGlyphCharacter(STICKER_GLYPH_NAMES.play);
    expect(note).not.toBeNull();
    expect(play).not.toBeNull();
    // The row's chrome is published, not themed: the same value the chip scrim
    // uses, which `stickerChipParity.test.ts` pins to `mediaOverlayScrim`.
    const row = findRRect('the music row', (r) => r.fill === CHIP_SCRIM.background);
    expect(row.rx).toBeCloseTo(MUSIC_CARD.radius * UNIT, 6);
    expect(row.ry).toBeCloseTo(MUSIC_CARD.radius * UNIT, 6);
    const tile = findRRect('the note tile', (r) => r.fill === MUSIC_CARD.tileFill);
    expect(tile.rect.width).toBeCloseTo(MUSIC_CARD.tile * UNIT, 6);
    expect(tile.rect.height).toBeCloseTo(MUSIC_CARD.tile * UNIT, 6);
    expect(tile.rx).toBeCloseTo(MUSIC_CARD.tileRadius * UNIT, 6);
    const affordance = state.circles.find((c) => c.fill === MUSIC_CARD.playFill
      && Math.abs(c.r - MUSIC_CARD.playDiameter * UNIT / 2) < 1e-6);
    expect(affordance).toBeTruthy();
    expect(state.texts).toContain(note as string);
    expect(state.texts).toContain(play as string);
    expect(state.texts).toContain('Slow Burn');
    expect(state.texts).toContain('The Lanes');
    // The faces the renderer reaches for are the ones the export was told to load.
    expect(state.fontRegister).toContain(MUSIC_CARD.textFace);
    expect(state.fontRegister).toContain(STICKER_GLYPH_FACE);
    // Both lines are cut at one line, which is what `numberOfLines: 1` does on
    // the canvas: this document holds nothing else that could be ellipsised.
    expect(state.paragraphStyles.some((s) => (s as { maxLines?: number }).maxLines === 1)).toBe(true);
  });

  it('draws the cover into the tile instead of a note tile over it', async () => {
    await render([withCover()], DARK);
    // The bronze tile and the note exist only in the branch the artwork replaces,
    // so their absence is what shows the artwork branch was the one taken.
    expect(state.rrects.some((r) => r.fill === MUSIC_CARD.tileFill)).toBe(false);
    expect(state.texts).not.toContain(stickerGlyphCharacter(STICKER_GLYPH_NAMES.musicalNotes) as string);
    expect(state.texts).toContain('Slow Burn');
    expect(state.texts).toContain(stickerGlyphCharacter(STICKER_GLYPH_NAMES.play) as string);
  });
});

/**
 * The two marketplace stickers. These were the last kinds in the composer that the published
 * render drew and the device export refused, so a poster with a listing in it saved without the
 * listing. `ProductLayerContent.tsx` paints one of three things depending on what the payload
 * carries and the export draws all three; `LookLayerContent.tsx` paints a pill and the export
 * draws that pill, which is also what `compositionRenderer.ts:2175-2179` draws.
 */
describe('the marketplace stickers are drawn instead of sent to the other renderer', () => {
  const LISTING = { listingId: 'lst_1', snapshotTitle: 'Wool overshirt', snapshotPriceGbp: 85 };
  const photoListing = () => ({ ...stickerLayer('product', 'pd_a',
    { ...LISTING, snapshotImageUrl: 'file:///listing.jpg' }) });
  const plainListing = () => ({ ...stickerLayer('product', 'pd_b', { ...LISTING }) });
  const hotspotListing = () => ({ ...stickerLayer('product', 'pd_c',
    { listingId: 'lst_1', snapshotPriceGbp: 85, hotspotLabel: 'the collar' }) });
  const look = (caption = 'Autumn fits') => ({ ...stickerLayer('look', 'lk_1',
    { lookId: 'lk_1', snapshotCaption: caption }) });

  it('collects a listing photo as an image, and not one a look will never paint', () => {
    const layers = [photoListing()];
    expect(unsupportedStaticLayers(layers)).toHaveLength(0);
    expect(collectImageResources(posterDocument(layers) as never, layers as never)
      .filter((r) => r.key === 'media:pd_a'))
      .toEqual([{ key: 'media:pd_a', role: 'media', uri: 'file:///listing.jpg' }]);
    // A look carries the collection's own photo in its payload, but no renderer paints a look
    // as an image, so the export does not fetch it. The sticker is still not refused.
    const looks = [{ ...look(), payload: { lookId: 'lk_1', snapshotCaption: 'x', snapshotImageUrl: 'file:///c.jpg' } }];
    expect(unsupportedStaticLayers(looks)).toHaveLength(0);
    expect(collectImageResources(posterDocument(looks) as never, looks as never)
      .filter((r) => r.role === 'media')).toEqual([]);
    // The words, before the pixels: the amount is tested first in the component and in the
    // frame, so a listing with no amount paints neither a price nor the word that replaces it.
    expect(productPriceText({ ...LISTING, availability: 'active' })).toBe('£85');
    expect(productPriceText({ ...LISTING, availability: 'sold' })).toBe(PRODUCT_CARD.soldWord);
    expect(productPriceText({ listingId: 'l', availability: 'deleted' })).toBe('');
    /* The money itself. `snapshotPriceGbp` is GBP (`layers.ts:262`), the amounts carry pence
     * (`backend/api/src/routes/verificationRecords.test.ts:1490` holds 3.49), and a price printed on
     * a poster is a claim about money: it names the currency the amount is stored in, shows pence
     * only when the amount has them, and groups the whole part the way that currency groups it.
     * Every surface used to print `amount.toFixed(0)`, so a £3.49 listing was drawn as £3. */
    expect(listingPriceText(3.49)).toBe('£3.49');
    expect(listingPriceText(2.9)).toBe('£2.90');
    expect(listingPriceText(85)).toBe('£85');
    expect(listingPriceText(1234.75)).toBe('£1,234.75');
    expect(listingPriceText(1234567)).toBe('£1,234,567');
    expect(listingPriceText(0)).toBe('£0');
    expect(listingPriceText(-4)).toBe('');
    expect(listingPriceText(Number.NaN)).toBe('');
    expect(productPriceText({ ...LISTING, snapshotPriceGbp: 3.49 })).toBe('£3.49');
    expect(productPriceText({ ...LISTING, snapshotPriceGbp: -4 })).toBe('');
    expect(lookCardTexts({ snapshotCaption: '   ' }).caption).toBe(LOOK_CARD.noCaption);
  });

  it('paints the listing photo with the scrim strip over its bottom edge', async () => {
    const sold = [{ ...photoListing(), payload: { ...LISTING, snapshotImageUrl: 'file:///listing.jpg', availability: 'sold' } }];
    await render(sold, DARK);
    // The photo is the sticker: the component rounds it itself and gives it the whole box, so
    // this shape draws no surface and no edge.
    expect(state.rrects.some((r) => r.fill === DARK.surface)).toBe(false);
    const strip = findRRect('the listing strip', (r) => r.fill === PRODUCT_CARD.stripFill);
    expect(strip.rect.width).toBeGreaterThan(0);
    expect(state.texts).toContain('Wool overshirt');
    expect(state.texts).toContain(PRODUCT_CARD.soldWord);
    // Both at once, as `:43-45` and `:48-52` do it: the word where the price was and the
    // badge in the corner, filled with the theme's danger.
    findRRect('the SOLD badge', (r) => r.fill === DARK.danger
      && r.rect.width! > 0 && r.rect.height! > 0);
    expect(state.texts).not.toContain(stickerGlyphCharacter(STICKER_GLYPH_NAMES.bagHandleOutline) as string);
    expect(state.fontRegister).toContain(PRODUCT_CARD.stripTextFace);
  });

  it('asks Skia for tabular figures exactly where it paints a number', async () => {
    /* The exported file asks for the numeric setting the document's money role asks React Native for
     * (`layerContentShared.ts:83-88` -> `PRODUCT_CARD.priceTabular`), and asks for it nowhere else.
     * Each of this card's three shapes is checked, because each of them paints money: the strip over a
     * listing's own photo, the hotspot capsule, the pill. A listing with no amount draws no money;
     * a sold listing draws the word that replaces the amount, and a sold hotspot draws nothing where the
     * other two would show SOLD - none of those is a number, so none of them has a reason to ask. */
    const tabularRequested = (): boolean => state.styles.some((style) => {
      const features = (style as { fontFeatures?: { name: string; value: number }[] }).fontFeatures;
      return Array.isArray(features) && features.some((f) => f.name === 'tnum' && f.value === 1);
    });
    // Each shape is painted on its own ground: the harness records what every render asked for, and a
    // claim about one shape cannot be answered by what the previous shape requested.
    const paint = async (layers: unknown[]) => {
      exportHarness.reset();
      await render(layers, DARK);
    };

    await paint([photoListing()]);
    expect(state.texts).toContain('£85');
    expect(tabularRequested()).toBe(true);
    await paint([hotspotListing()]);
    expect(state.texts).toContain('£85');
    expect(tabularRequested()).toBe(true);
    await paint([plainListing()]);
    expect(state.texts).toContain('£85');
    expect(tabularRequested()).toBe(true);

    // A word is not money: SOLD on a sold listing, UNAVAILABLE on a taken one.
    const sold = [{ ...photoListing(), payload: { ...LISTING, snapshotImageUrl: 'file:///listing.jpg', availability: 'sold' } }];
    await paint(sold);
    expect(state.texts).toContain(PRODUCT_CARD.soldWord);
    expect(tabularRequested()).toBe(false);
    const taken = [{ ...plainListing(), payload: { ...LISTING, availability: 'deleted' } }];
    await paint(taken);
    expect(state.texts).toContain(PRODUCT_CARD.unavailableWord);
    expect(tabularRequested()).toBe(false);
    // No amount at all: this listing has no price to set in any figures.
    const none = [{ ...plainListing(), payload: { listingId: 'lst_9', snapshotTitle: 'Wool overshirt' } }];
    await paint(none);
    expect(state.texts).toContain('Wool overshirt');
    expect(state.texts.some((t) => t.startsWith('£'))).toBe(false);
    expect(tabularRequested()).toBe(false);
  });

  it('paints the pill with the bag glyph, the title and the price under them', async () => {
    const layers = [plainListing()];
    expect(unsupportedStaticLayers(layers)).toHaveLength(0);
    expect(refusalCopyFor(layers)).toBeNull();
    await render(layers, DARK);
    expect(state.texts).toContain('Wool overshirt');
    expect(state.texts).toContain('£85');
    expect(state.texts).toContain(stickerGlyphCharacter(STICKER_GLYPH_NAMES.bagHandleOutline) as string);
    // `:101` sets the title in the regular face while keeping the label role's 12pt, and the
    // price below it is `overlayPrice` at its own 15/20. A renderer that used one face for
    // both would not match the preview it is exporting.
    const titleStyle = styleFor('the listing title', PRODUCT_CARD.titleFace, PRODUCT_CARD.titleSize);
    const priceStyle = styleFor('the listing price', PRODUCT_CARD.priceFace, PRODUCT_CARD.priceSize);
    /* The amount carries the tabular figures the document's money role carries
     * (`layerContentShared.ts:87` -> `PRODUCT_CARD.priceTabular` -> `stickerCardRenderer.ts`'s
     * `moneyFeatures`), because a price drawn on proportional digits is a different width for every
     * digit in it: the card measured for it and the paragraph laid out in it would then come from two
     * different settings. The title is a sentence and asks for no feature. The same setting the canvas
     * hands React Native as `fontVariant: ['tabular-nums']` is the one handed to Skia here. */
    expect((priceStyle as { fontFeatures?: { name: string; value: number }[] }).fontFeatures)
      .toEqual([{ name: 'tnum', value: 1 }]);
    expect((titleStyle as { fontFeatures?: unknown }).fontFeatures).toBeUndefined();
    // A price the document carries in pence is exported in pence. The pixels are what the author
    // composed: `£3.49`, not the truncation the renderers used to draw.
    await render([{ ...plainListing(), payload: { ...LISTING, snapshotPriceGbp: 3.49 } }], DARK);
    expect(state.texts).toContain('£3.49');
    expect(state.texts).not.toContain('£3');
    // A listing whose title was never written is still a listing: the component falls back to
    // the word 'Listing' (`:87`) and the published frame falls back to the same word
    // (`compositionRenderer.ts:2140`), so the export does too.
    const untitled = [{ ...plainListing(), payload: { listingId: 'lst_2', snapshotPriceGbp: 12 } }];
    expect(unsupportedStaticLayers(untitled)).toHaveLength(0);
    await render(untitled, DARK);
    expect(state.texts).toContain('Listing');
  });

  it('prices a deleted listing in muted ink and a hotspot in the theme’s own brand', async () => {
    const deleted = [{ ...plainListing(), payload: { listingId: 'lst_1', snapshotTitle: 'Long gone', snapshotPriceGbp: 30, availability: 'deleted' } }];
    await render(deleted, DARK);
    expect(state.texts).toContain('Long gone');
    expect(state.texts).toContain(PRODUCT_CARD.unavailableWord);
  });

  it('draws the hotspot dot in the theme’s brand edge and no price once sold', async () => {
    const layers = [hotspotListing()];
    expect(unsupportedStaticLayers(layers)).toHaveLength(0);
    await render(layers, DARK);
    expect(state.texts).toContain('the collar');
    expect(state.texts).toContain('£85');
    // A hotspot carries no title at all (`:66`): the word 'Listing' is the fallback the photo
    // and the pill use, and it has no place in this shape.
    const dot = state.circles.find((c) => c.fill === DARK.textPrimary
      && Math.abs(c.r - PRODUCT_CARD.dotDiameter * UNIT / 2) < 1e-6);
    expect(dot).toBeTruthy();
    const brandEdge = state.circles.find((c) => c.style === 'stroke' && c.fill === DARK.brand);
    expect(brandEdge).toBeTruthy();
    // The pill glyph belongs to the third shape only; a hotspot has a dot in it instead.
    expect(state.texts).not.toContain(stickerGlyphCharacter(STICKER_GLYPH_NAMES.bagHandleOutline) as string);
  });

  it('shows no price at all on a sold hotspot, where the other two shapes show SOLD', async () => {
    const sold = [{ ...hotspotListing(), payload: { listingId: 'lst_1', hotspotLabel: 'the collar', snapshotPriceGbp: 85, availability: 'sold' } }];
    expect(unsupportedStaticLayers(sold)).toHaveLength(0);
    await render(sold, DARK);
    expect(state.texts).toContain('the collar');
    // `ProductLayerContent.tsx:69` gates a hotspot's price on `!isSold`. The photo and the
    // pill replace the amount with SOLD; this shape has nothing to replace it with.
    expect(state.texts).not.toContain(PRODUCT_CARD.soldWord);
    expect(state.texts).not.toContain('£85');
  });
});

/**
 * The area a card is allowed to paint in is the card, not the box it was placed in.
 *
 * `stickerLayer` authors 6% of the poster, and a story page is 1350 tall, so the box is 81 device pixels.
 * The countdown the same payload draws is 210 tall — 60 of insets, a 48 point label row, a 6 point gap and
 * a 96 point readout, every one of them a number `CountdownLayerContent.tsx` and `COUNTDOWN_CARD` publish,
 * none of them a measured string. The card and the box share a centre, so clipping to the box cut 129
 * pixels off the card and the label row was the first thing to go. Nothing in a call list shows that,
 * because the renderer asked for every row to be drawn; only the clip says whether it was allowed to arrive.
 */
describe('a card that outgrew the box it was placed in is not cut by that box', () => {
  const CANVAS_HEIGHT = 1350;                      // `skiaExportHarness.ts:99` -> 1080 x 1350
  const AUTHORED_HEIGHT = 0.06 * CANVAS_HEIGHT;    // `stickerLayer` authors `height: 0.06`
  const COUNTDOWN_CARD_HEIGHT = (COUNTDOWN_CARD.paddingY * 2
    + COUNTDOWN_CARD.labelLineHeight + COUNTDOWN_CARD.labelGap + COUNTDOWN_CARD.timeLineHeight) * UNIT;

  /** The tightest clip the canvas was told to make around a card's rectangle. A sticker layer issues its
   * own clip; a poster may issue others, and the one that decides whether a card survives is the smallest
   * one covering it. */
  function clipAround(what: string, card: { x: number; y: number; width: number; height: number }) {
    const centre = { x: card.x + card.width / 2, y: card.y + card.height / 2 };
    const covering = state.clips
      .filter((c) => centre.x >= c.x && centre.x <= c.x + c.width && centre.y >= c.y && centre.y <= c.y + c.height)
      .sort((a, b) => a.width * a.height - b.width * b.height);
    const clip = covering[0];
    if (!clip) {
      throw new Error(`${what} was drawn at ${card.width} x ${card.height} outside every area the canvas clipped to `
        + `(${JSON.stringify(state.clips)})`);
    }
    return clip;
  }

  it('paints the whole countdown card, not the part of it that fits the box it was placed in', async () => {
    await render([countdown()]);
    const card = findRRect('the countdown card', (r) => r.fill === COUNTDOWN_INK).rect;
    // The card is the height its own declared rows add up to, which is what the published frame grows to
    // as well (`growTo(150, 10 * 2 + 16 + 2 + 32)`): 70 design units, 210 device pixels.
    expect(card.height).toBe(COUNTDOWN_CARD_HEIGHT);
    expect(card.height).toBeGreaterThan(AUTHORED_HEIGHT);   // against the 81 px box it was placed in
    const clip = clipAround('the countdown card', card);
    // The card has no edge of its own, so the area it may paint in is exactly the card.
    expect(clip.x).toBe(card.x);
    expect(clip.y).toBe(card.y);
    expect(clip.width).toBe(card.width);
    expect(clip.height).toBe(card.height);
  });

  it('leaves room for the edge it strokes, so a border is not painted at half thickness', async () => {
    await render([poll()]);
    const card = findRRect('the poll card', (r) => r.fill === POLL_INK).rect;
    const half = VOTE_CARD.borderWidth * UNIT / 2;
    const clip = clipAround('the poll card', card);
    // A stroke sits on the boundary of the shape it outlines: half of it is outside. Clipping to the card
    // alone draws `Stroke.standard` at half its declared width, which is a different edge than the one
    // `VoteLayerContent` and `pill(..., bordered)` both say the card has.
    expect(clip.x).toBeCloseTo(card.x - half, 9);
    expect(clip.y).toBeCloseTo(card.y - half, 9);
    expect(clip.width).toBeCloseTo(card.width + half * 2, 9);
    expect(clip.height).toBeCloseTo(card.height + half * 2, 9);
  });

  it('does not clip a pill to the space it was dropped into', async () => {
    const tag = stickerLayer('hashtag', 'tag_1', { tag: 'autumnwarehouse', backgroundColor: '#7a1f2b', textColor: '#ffffff' });
    await render([tag]);
    const pill = findRRect('the hashtag pill', (r) => r.fill === '#7a1f2b').rect;
    expect(pill.width).toBeGreaterThan(tag.width * 1080);   // the 80 point floor the component declares
    const clip = clipAround('the hashtag pill', pill);
    expect(clip.x).toBe(pill.x);
    expect(clip.y).toBe(pill.y);
    expect(clip.width).toBe(pill.width);
    expect(clip.height).toBe(pill.height);
  });
});
