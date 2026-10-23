/**
 * questionCardExport — a question box in a poster is drawn, not refused.
 *
 * The card is three things at once: a frame with an edge, a prompt in the ink the
 * document carries, and a response row with two icons in it. `layers.ts:284-290`
 * already stores the frame's background and the prompt's colour, and
 * `QuestionPicker.tsx:31-44` always writes them as a pair, so those two are read
 * from the payload. Everything else - the row, the ring, the two glyphs - is the
 * theme's, which is why `exportDocumentImage` now passes the caller's colours
 * through and why this file asserts the frame carries *those* hexes. What it must
 * never do is invent colours of its own, so the absence of a palette is a named
 * refusal rather than a guess.
 *
 * Numbers come from `skiaExportHarness.ts`; a 1080-wide story makes one authored
 * point 3 device pixels, so every assertion below is arithmetic a real export
 * would perform. Paragraph heights are the harness answering "how tall is the
 * line box I asked for" - the composition rule is what is asserted, not a pixel.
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
import { unsupportedStaticLayers } from '../../../../modules/thryft-media-export/src/imageResources';
import { CARD, QUESTION_CARD, type OverlayPalette } from '../../../../modules/thryft-media-export/src/stickerCardGeometry';
import { STICKER_GLYPH_FACE, STICKER_GLYPH_NAMES, stickerGlyphCharacter } from '../../../../modules/thryft-media-export/src/stickerGlyphs';
import { imageSaveFailureCopy } from '../mediaExportService';
import { layerTypeLabel } from '../../shared/layerUtils';

const UNIT = EXPORT_UNIT;

/**
 * The palette a screen in a given theme would pass. Read out of the published
 * tokens rather than typed here, because the point of the argument is that the
 * exporter carries whichever theme the document is being painted in.
 */
const tokens = readFileSync(fileURLToPath(new URL('../../../theme/coreTokens.generated.ts', import.meta.url)), 'utf8');
function publishedTheme(index: 0 | 1): OverlayPalette {
  const pick = (key: string): string => {
    const found = [...tokens.matchAll(new RegExp(`[^A-Za-z]${key}: '([^']+)'`, 'g'))].map((m) => m[1]);
    if (found.length < 2) throw new Error(`${key} is not published for both themes`);
    return found[index];
  };
  return {
    surface: pick('surface'),
    surfaceAlt: pick('surfaceAlt'),
    border: pick('border'),
    textPrimary: pick('textPrimary'),
    textSecondary: pick('textSecondary'),
    textMuted: pick('textMuted'),
    success: pick('success'),
    successSubtle: pick('successSubtle'),
    successBorder: pick('successBorder'),
    successText: pick('successText'),
  };
}
const DARK = publishedTheme(0);
const LIGHT = publishedTheme(1);

const question = (payload: Record<string, unknown> = {}) => stickerLayer('question', 'q_1', {
  prompt: 'Where did you hike this?',
  placeholder: 'Type something...',
  backgroundColor: '#9b0202',
  textColor: '#ffffff',
  ...payload,
});
const render = (layers: unknown[], palette: OverlayPalette | undefined = DARK) =>
  jsExportImage(JSON.stringify(posterDocument(layers)), 'page', storyIntent, 'job', undefined, palette);

beforeEach(() => exportHarness.reset());

describe('a question card in an on-device export', () => {
  it('draws the frame in the document colours and the row in the theme the export was given', async () => {
    const result = await render([question()]);

    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    // The frame: filled with the payload background, outlined with the theme edge.
    expect(state.rrects.some((r) => r.fill === '#9b0202' && r.style === undefined)).toBe(true);
    const outline = state.rrects.find((r) => r.fill === DARK.border && r.style === 'stroke');
    expect(outline).toBeDefined();
    expect(outline!.strokeWidth).toBe(QUESTION_CARD.borderWidth * UNIT);
    expect(outline!.rx).toBe(CARD.radius * UNIT);
    // The response row: the theme's alt surface, inset by the card padding.
    const frame = state.rrects.find((r) => r.fill === '#9b0202')!;
    const row = state.rrects.find((r) => r.fill === DARK.surfaceAlt);
    expect(row).toBeDefined();
    expect(row!.rect.width).toBe(frame.rect.width - 2 * CARD.paddingX * UNIT);
    expect(row!.rx).toBe(QUESTION_CARD.affordanceRadius * UNIT);
  });

  it('paints the prompt in the ink the document carries, in the semibold role the component sets', async () => {
    await render([question({ textColor: '#123456' })]);

    const prompt = state.styles.find((s) => s.fontFamilies?.[0] === QUESTION_CARD.promptFace && s.color === '#123456');
    expect(prompt).toBeDefined();
    expect(prompt!.fontSize).toBe(QUESTION_CARD.promptSize * UNIT);
    expect(prompt!.heightMultiplier).toBeCloseTo(QUESTION_CARD.promptLineHeight / QUESTION_CARD.promptSize, 6);
    expect(state.texts).toContain('Where did you hike this?');
    // The theme's own ink was not used for it, even though it was supplied.
    expect(state.styles.some((s) => s.color === DARK.textPrimary)).toBe(false);
  });

  it('draws both icons of the response row from the icon face the interface uses', async () => {
    await render([question()]);

    expect(state.texts).toContain(stickerGlyphCharacter(STICKER_GLYPH_NAMES.chatbubbles));
    expect(state.texts).toContain(stickerGlyphCharacter(STICKER_GLYPH_NAMES.send));
    expect(stickerGlyphCharacter(STICKER_GLYPH_NAMES.chatbubbles)).toBe(String.fromCodePoint(0xF218));
    expect(stickerGlyphCharacter(STICKER_GLYPH_NAMES.send)).toBe(String.fromCodePoint(0xF145));
    const chat = state.styles.find((s) => s.fontFamilies?.[0] === STICKER_GLYPH_FACE && s.fontSize === QUESTION_CARD.glyphSize * UNIT);
    expect(chat?.color).toBe(DARK.textSecondary);
    const send = state.styles.find((s) => s.fontFamilies?.[0] === STICKER_GLYPH_FACE && s.fontSize === QUESTION_CARD.sendHintGlyphSize * UNIT);
    expect(send?.color).toBe(DARK.textMuted);
  });

  it('outlines the send ring so the affordance is actually visible on a row of its own colour', async () => {
    await render([question()]);

    const filled = state.circles.find((c) => c.fill === DARK.surfaceAlt && c.style === undefined);
    expect(filled).toBeDefined();
    expect(filled!.r).toBe(QUESTION_CARD.sendHintSize / 2 * UNIT);
    const ring = state.circles.find((c) => c.fill === DARK.border && c.style === 'stroke');
    expect(ring).toBeDefined();
    expect(ring!.strokeWidth).toBe(QUESTION_CARD.borderWidth * UNIT);
  });

  it('lays the placeholder out in the space the two icons do not take', async () => {
    await render([question()]);

    const affordance = state.rrects.find((r) => r.fill === DARK.surfaceAlt)!;
    const expectText = 'Type something...';
    expect(state.texts).toContain(expectText);
    const placeholder = state.styles.find((s) => s.color === DARK.textSecondary && s.fontSize === QUESTION_CARD.placeholderSize * UNIT);
    expect(placeholder).toBeDefined();
    const inner = affordance.rect.width - 2 * QUESTION_CARD.affordancePaddingX * UNIT
      - QUESTION_CARD.glyphSize * UNIT - QUESTION_CARD.sendHintSize * UNIT - 2 * QUESTION_CARD.affordanceGap * UNIT;
    expect(state.layouts).toContain(inner);
  });

  it('honours the card floor, and grows the frame to the height its own content needs', async () => {
    await render([{ ...question(), height: 0.05 }]);

    const frame = state.rrects.find((r) => r.fill === '#9b0202')!;
    expect(frame.rect.width).toBe(QUESTION_CARD.minWidth * UNIT);
    // padding + prompt line box + gap + response row, at three device pixels a point.
    const content = 2 * CARD.paddingY * UNIT
      + QUESTION_CARD.promptSize * UNIT * (QUESTION_CARD.promptLineHeight / QUESTION_CARD.promptSize)
      + CARD.gap * UNIT
      + (2 * QUESTION_CARD.affordancePaddingY * UNIT + QUESTION_CARD.placeholderLineHeight * UNIT);
    expect(frame.rect.height).toBe(content);
    // and it never shrinks below the box the author sized it to
    exportHarness.reset();
    await render([{ ...question(), width: 0.9, height: 0.4 }]);
    const bigger = state.rrects.find((r) => r.fill === '#9b0202')!;
    expect(bigger.rect.width).toBe(0.9 * 1080);
    expect(bigger.rect.height).toBe(0.4 * 1350);
  });

  it('gives a light-theme document the light chrome, not a palette it preferred', async () => {
    await render([question()], LIGHT);

    expect(state.rrects.some((r) => r.fill === LIGHT.surfaceAlt)).toBe(true);
    expect(state.rrects.some((r) => r.fill === LIGHT.border && r.style === 'stroke')).toBe(true);
    expect(state.styles.some((s) => s.color === LIGHT.textSecondary)).toBe(true);
    // The card's own colours did not move with the theme.
    expect(state.rrects.some((r) => r.fill === '#9b0202')).toBe(true);
    expect(state.styles.some((s) => s.color === '#ffffff')).toBe(true);
  });

  it('refuses a card with no prompt, and names the kind it refused', () => {
    const blank = stickerLayer('question', 'q_2', { prompt: '   ', placeholder: 'x', backgroundColor: '#1a1a1a', textColor: '#ffffff' });
    expect(unsupportedStaticLayers([blank as never]).map((l) => l.id)).toEqual(['q_2']);
    const copy = imageSaveFailureCopy(
      Object.assign(new Error('refused'), { name: 'ImageExportCapabilityError', cause: 'unsupported_layers', layerTypes: ['question'] }),
      'poster',
    );
    expect(copy).toContain(layerTypeLabel('question', 'poster'));
  });

  it('keeps a card whose placeholder was cleared, because the row is still the row', async () => {
    const cleared = question({ placeholder: '   ' });
    expect(unsupportedStaticLayers([cleared as never])).toEqual([]);
    await render([cleared]);
    expect(state.texts).toContain('Where did you hike this?');
    expect(state.texts).not.toContain('Type something...');
    // The row and its icons are still drawn.
    expect(state.rrects.some((r) => r.fill === DARK.surfaceAlt)).toBe(true);
    expect(state.circles.length).toBeGreaterThanOrEqual(2);
  });

  it('refuses to invent colours: a card without a palette is a named failure', async () => {
    // Written against `jsExportImage` directly, because `render` supplies the
    // palette this test is asking about.
    const json = JSON.stringify(posterDocument([question()]));
    await expect(jsExportImage(json, 'page', storyIntent, 'job', undefined, undefined)).rejects.toThrow(/palette/);
    // A frame with no card needs no palette, and still exports.
    exportHarness.reset();
    const plain = stickerLayer('hashtag', 'tag_1', { tag: 'trailjacket', backgroundColor: '#101010', textColor: '#fafafa' });
    const result = await jsExportImage(JSON.stringify(posterDocument([plain])), 'page', storyIntent, 'job');
    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
  });

  it('loads the semibold face only for a frame that has a card', async () => {
    await render([question()]);
    expect(state.fontRegister).toContain(QUESTION_CARD.promptFace);
    expect(state.fontRegister).toContain(STICKER_GLYPH_FACE);

    exportHarness.reset();
    await render([stickerLayer('link', 'link_1', { url: 'https://thryft.example/j', ctaText: 'Shop', backgroundColor: '#C9A46A', textColor: '#FFFFFF' })]);
    expect(state.fontRegister).not.toContain(QUESTION_CARD.promptFace);
  });
});
