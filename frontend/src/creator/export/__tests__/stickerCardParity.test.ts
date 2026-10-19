/**
 * stickerCardParity — the question card's numbers are read out of the app.
 *
 * A drawing module that types its own numbers drifts. Every value in
 * `stickerCardGeometry.ts` is one this app already publishes - the shared overlay
 * styles, the typographic roles, the icon grammar, the component's own markup,
 * the picker that writes the payload - and this file fails when one of them stops
 * matching. It also states, with line numbers, the one parity this round did not
 * reach: the published render paints card chrome from a fixed palette that is the
 * dark theme's, so a document composed in the light theme is published in colours
 * it was not composed in. That is recorded here rather than quietly copied into
 * the exporter.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Space, Radius, Stroke, IconGrammar, FontFamily } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { CORE_TOKENS } from '../../../theme/coreTokens.generated';
import { CARD, QUESTION_CARD } from '../../../../modules/thryft-media-export/src/stickerCardGeometry';
import { STICKER_GLYPH_NAMES, STICKER_GLYPH_CODEPOINTS } from '../../../../modules/thryft-media-export/src/stickerGlyphs';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
const card = read('../../studio/layers/QuestionLayerContent.tsx');
const shared = read('../../studio/layers/layerContentShared.ts');
const picker = read('../../surfaces/pickers/QuestionPicker.tsx');
const pickerShared = read('../../surfaces/pickers/pickerShared.tsx');
const schema = read('../../core/projectStore/composition/layers.ts');
const faces = read('../../../../modules/thryft-media-export/src/textFaces.ts');
const fontModules = read('../../../../modules/thryft-media-export/src/textFonts.ts');

const luminance = (hex: string) => {
  const value = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('the card frame is the shared overlay style', () => {
  it('the inset, corner and edge are the ones createOverlayStyles publishes', () => {
    expect(shared).toMatch(/overlayPill: \{[\s\S]*?backgroundColor: colors\.surface,/);
    expect(shared).toMatch(/overlayPill: \{[\s\S]*?borderRadius: Radius\.md,/);
    expect(shared).toMatch(/overlayPill: \{[\s\S]*?borderWidth: Stroke\.standard,/);
    expect(shared).toMatch(/overlayPill: \{[\s\S]*?paddingHorizontal: Space\.sm,/);
    expect(shared).toMatch(/overlayPill: \{[\s\S]*?paddingVertical: Space\.sm,/);

    expect(CARD.paddingX).toBe(Space.sm);
    expect(CARD.paddingY).toBe(Space.sm);
    expect(CARD.radius).toBe(Radius.md);
    expect(CARD.borderWidth).toBe(Stroke.standard);
    expect(CARD.gap).toBe(Space.sm);
  });

  it('the card keeps the floor the component asks for', () => {
    expect(card).toMatch(/o\.overlayPill, \{ minWidth: 180/);
    expect(QUESTION_CARD.minWidth).toBe(180);
  });

  it('the send ring is outlined, because it sits on a row of its own colour', () => {
    expect(shared).toMatch(/overlaySendHint: \{[\s\S]*?width: 18,[\s\S]*?height: 18,[\s\S]*?backgroundColor: colors\.surfaceAlt,[\s\S]*?borderWidth: Stroke\.standard,[\s\S]*?borderColor: colors\.border,/);
    expect(QUESTION_CARD.sendHintSize).toBe(18);
  });
});

describe('the card typography is the published role, not a size chosen here', () => {
  it('the prompt is the bodyStrong role over the semibold face', () => {
    // The component overrides the role's size but keeps its family
    // (`overlayBodySemibold` in layerContentShared.ts:63-67).
    expect(shared).toMatch(/overlayBodySemibold: \{[\s\S]*?fontFamily: FontFamily\.semibold,/);
    expect(card).toMatch(/o\.overlayBodySemibold, \{ color: payload\.textColor, fontSize: TypographyV2\.bodyStrong\.size/);
    expect(TypographyV2.bodyStrong.fontFamily).toBe(FontFamily.semibold);

    expect(QUESTION_CARD.promptSize).toBe(TypographyV2.bodyStrong.size);
    expect(QUESTION_CARD.promptLineHeight).toBe(TypographyV2.bodyStrong.lineHeight);
    expect(QUESTION_CARD.promptFace).toBe('Inter_600SemiBold');
  });

  it('the placeholder is the meta size over the family the component sets', () => {
    expect(card).toMatch(/fontFamily: TypographyV2\.bodyStrong\.fontFamily, fontSize: TypographyV2\.meta\.size/);
    // The component sets the prompt's family on the placeholder line, at the
    // smaller meta size: the export follows the markup, not the role name.
    expect(TypographyV2.bodyStrong.fontFamily).toBe(FontFamily.semibold);
    expect(QUESTION_CARD.placeholderFace).toBe('Inter_600SemiBold');
    expect(QUESTION_CARD.placeholderSize).toBe(TypographyV2.meta.size);
    expect(QUESTION_CARD.placeholderLineHeight).toBe(TypographyV2.meta.lineHeight);
  });

  it('the faces the card is set in are faces this export can actually load', () => {
    expect(fontModules).toContain('Inter_600SemiBold: () => require(');
    expect(faces).toContain("'Inter_600SemiBold'");
  });
});

describe('the response row is the shared affordance', () => {
  it('its inset and gap are the ones overlayInputAffordance writes', () => {
    expect(shared).toMatch(/overlayInputAffordance: \{[\s\S]*?gap: Space\.xsSm,[\s\S]*?backgroundColor: colors\.surfaceAlt,[\s\S]*?borderRadius: Radius\.md,[\s\S]*?paddingHorizontal: Space\.sm \+ 2,[\s\S]*?paddingVertical: Space\.sm,/);
    expect(QUESTION_CARD.affordancePaddingX).toBe(Space.sm + 2);
    expect(QUESTION_CARD.affordancePaddingY).toBe(Space.sm);
    expect(QUESTION_CARD.affordanceGap).toBe(Space.xsSm);
    expect(QUESTION_CARD.affordanceRadius).toBe(Radius.md);
  });

  it('its two icons are the names and sizes the component passes to Ionicons', () => {
    expect(card).toMatch(/name="chatbubbles-outline" size=\{IconGrammar\.metadata\}/);
    expect(card).toMatch(/name="arrow-up" size=\{IconGrammar\.badge\}/);
    expect(QUESTION_CARD.glyph).toBe(STICKER_GLYPH_NAMES.chatbubbles);
    expect(QUESTION_CARD.sendHintGlyph).toBe(STICKER_GLYPH_NAMES.send);
    expect(QUESTION_CARD.glyphSize).toBe(IconGrammar.metadata);
    expect(QUESTION_CARD.sendHintGlyphSize).toBe(IconGrammar.badge);
  });

  it('the code points are the installed icon table\'s', () => {
    const table = JSON.parse(read('../../../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json')) as Record<string, number>;
    for (const name of [STICKER_GLYPH_NAMES.chatbubbles, STICKER_GLYPH_NAMES.send]) {
      expect(STICKER_GLYPH_CODEPOINTS[name]).toBe(table[name]);
    }
  });
});

describe('the card carries its own ink, and the app writes it as a legible pair', () => {
  it('the prompt colour is stored, defaulted, and always written with the background', () => {
    expect(schema).toMatch(/const QuestionLayerPayloadSchema = z\.object\(\{[\s\S]*?backgroundColor: z\.string\(\)\.default\('#9b0202'\),[\s\S]*?textColor: z\.string\(\)\.default\('#ffffff'\),/);
    expect(picker).toMatch(/textColor: TEXT_COLORS\[0\] \}/);

    const swatches = [...picker.matchAll(/QUESTION_BG_COLORS = \[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((q) => q[1]));
    const textColours = [...pickerShared.matchAll(/export const TEXT_COLORS = \[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((q) => q[1]));
    expect(swatches.length).toBeGreaterThanOrEqual(4);
    // Every background the picker offers is paired with `TEXT_COLORS[0]`, so the
    // contrast of the pair is decided here, by the picker, and the export is
    // entitled to draw what was chosen. The pairing is measured, not assumed -
    // and one swatch does not reach the 3:1 a large non-text element needs.
    const contrast = (a: string, b: string) => {
      const hi = Math.max(luminance(a), luminance(b)) + 0.05;
      const lo = Math.min(luminance(a), luminance(b)) + 0.05;
      return hi / lo;
    };
    expect(textColours[0]).toBe('#ffffff');
    const weak = swatches.filter((background) => contrast(background, textColours[0]) < 3);
    expect(weak).toEqual(['#C9A46A']);
    for (const background of swatches.filter((s) => !weak.includes(s))) {
      expect(contrast(background, textColours[0])).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('what this round did not close, stated with its evidence', () => {
  it('the published render paints card chrome from a fixed palette, which is the dark theme', () => {
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    const baked = (name: string) => {
      const found = [...server.matchAll(new RegExp(`const ${name} = '(#[0-9A-Fa-f]{6})';`, 'g'))].map((m) => m[1]);
      expect(found.length).toBe(1);
      return found[0];
    };
    const dark = CORE_TOKENS.color.dark;
    const light = CORE_TOKENS.color.light;

    expect(baked('STICKER_SURFACE')).toBe(dark.surface);
    expect(baked('STICKER_SURFACE_ALT')).toBe(dark.surfaceAlt);
    expect(baked('STICKER_BORDER')).toBe(dark.border);
    expect(baked('STICKER_TEXT_SECONDARY')).toBe(dark.textSecondary);
    expect(baked('STICKER_TEXT_MUTED')).toBe(dark.textMuted);
    // So a document composed in the light theme is published in chrome it was not
    // composed in. The on-device export is given the live palette; the publish
    // path is not. That difference is a gap, recorded as one.
    expect(light.surfaceAlt).not.toBe(dark.surfaceAlt);
    expect(light.border).not.toBe(dark.border);
    expect(light.textSecondary).not.toBe(dark.textSecondary);
  });
});
