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
import { getIconName } from '../../../theme/iconTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { CARD, COUNTDOWN_CARD, EMOJISLIDER_CARD, LOOK_CARD, MENTION_CARD, MUSIC_CARD, PRODUCT_CARD, QUESTION_CARD, QUIZ_CARD, VOTE_CARD, WEATHER_CARD, META_TEXT_TRACKING, listingPriceText, quizCardTexts } from '../../../../modules/thryft-media-export/src/stickerCardGeometry';
import { formatCountdownRemaining, formatTimerLabel, remainingUntilMs } from '../../../../modules/thryft-media-export/src/stickerTimeFormats';
import { STICKER_GLYPH_NAMES, STICKER_GLYPH_CODEPOINTS } from '../../../../modules/thryft-media-export/src/stickerGlyphs';
import { STICKER_INKS, stickerInkFor } from '../../surfaces/pickers/stickerInk';
import { CHIP_SCRIM } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { contrastRatio } from '../../color/ColorMath';
import { parseHexToColor } from '../../color/ColorParser';
import type { ThemeColors } from '../../../theme/ThemeContext';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
const card = read('../../canvas/layers/QuestionLayerContent.tsx');
const shared = read('../../canvas/layers/layerContentShared.ts');
const picker = read('../../surfaces/pickers/QuestionPicker.tsx');
const pickerShared = read('../../surfaces/pickers/pickerShared.tsx');
const schema = read('../../core/projectStore/composition/layers.ts');
const faces = read('../../../../modules/thryft-media-export/src/textFaces.ts');
const fontModules = read('../../../../modules/thryft-media-export/src/textFonts.ts');
const deviceCards = read('../../../../modules/thryft-media-export/src/stickerCardRenderer.ts');
const deviceChips = read('../../../../modules/thryft-media-export/src/stickerChipRenderer.ts');
const weatherSrc = read('../../canvas/layers/WeatherLayerContent.tsx');
const musicSrc = read('../../canvas/layers/MusicLayerContent.tsx');
const lookSrc = read('../../canvas/layers/LookLayerContent.tsx');
const productSrc = read('../../canvas/layers/ProductLayerContent.tsx');

/**
 * Contrast measured with the same WCAG maths the production rule uses
 * (`creator/color/ColorMath.ts`). The earlier version of this file computed
 * luminance without the sRGB transfer function and reported `#C9A46A` under
 * `#ffffff` as 1.51:1; measured properly it is 2.33:1. Both are failures - the
 * number that gets written down should be the one the standard defines.
 */
const contrast = (a: string, b: string) => contrastRatio(parseHexToColor(a)!, parseHexToColor(b)!);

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
    // The prompt is centred by the component, not only by the two renderers. `overlayPill` centres the
    // box its Text shrinks to; each line inside it is centred only because the component says so, and
    // `emitText`/`buildCardParagraph` centre their lines the same way.
    expect(card).toMatch(/textAlign: 'center'/);
    expect(TypographyV2.bodyStrong.fontFamily).toBe(FontFamily.semibold);

    expect(QUESTION_CARD.promptSize).toBe(TypographyV2.bodyStrong.size);
    expect(QUESTION_CARD.promptLineHeight).toBe(TypographyV2.bodyStrong.lineHeight);
    expect(QUESTION_CARD.promptFace).toBe('Inter_600SemiBold');
  });

  it('the placeholder is the meta size over the family the component sets', () => {
    expect(card).toMatch(/fontFamily: TypographyV2\.bodyStrong\.fontFamily, fontSize: TypographyV2\.meta\.size/);
    // The answer hint is one line in the preview because it is one line in the row: `numberOfLines={1}`
    // is the same decision `fitLabel` makes in the published frame and the export's paragraph bound makes
    // here, and without it a long hint would grow the row the send ring is centred in.
    expect(card).toMatch(/numberOfLines=\{1\}/);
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
    expect(shared).toMatch(/overlayInputAffordance: \{[\s\S]*?gap: Space\.xsSm,[\s\S]*?backgroundColor: colors\.surfaceAlt,[\s\S]*?borderRadius: Radius\.md,[\s\S]*?paddingHorizontal: Space\.smPlus,[\s\S]*?paddingVertical: Space\.sm,/);
    expect(QUESTION_CARD.affordancePaddingX).toBe(Space.smPlus);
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

describe('the card carries its own ink, chosen from the ground it sits on', () => {
  const pickers = {
    QuestionPicker: read('../../surfaces/pickers/QuestionPicker.tsx'),
    CountdownPicker: read('../../surfaces/pickers/CountdownPicker.tsx'),
    LinkPicker: read('../../surfaces/pickers/LinkPicker.tsx'),
    HashtagPicker: read('../../surfaces/pickers/HashtagPicker.tsx'),
    TimePicker: read('../../surfaces/pickers/TimePicker.tsx'),
    WeatherPicker: read('../../surfaces/pickers/WeatherPicker.tsx'),
  };
  // `stickerInkFor` reads only `scrimTextPrimary` when a sticker carries no ground.
  const theme = { textPrimary: '#000000', scrimTextPrimary: '#FFFFFF' } as unknown as ThemeColors;

  it('the prompt colour is stored, defaulted, and legible against its own default ground', () => {
    expect(schema).toMatch(/const QuestionLayerPayloadSchema = z\.object\(\{[\s\S]*?backgroundColor: z\.string\(\)\.default\('#9b0202'\),[\s\S]*?textColor: z\.string\(\)\.default\('#ffffff'\),/);
    expect(contrast('#9b0202', '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('no sticker schema defaults a ground together with an ink that fails on it', () => {
    // A payload can reach a renderer without ever passing through a sheet: an
    // import, a draft created elsewhere, a partial edit. The defaults are the
    // pair those documents get, so they are measured here too.
    const pairs = [...schema.matchAll(/backgroundColor: z\.string\(\)\.default\('(#[0-9a-fA-F]{6})'\),\s*textColor: z\.string\(\)\.default\('(#[0-9a-fA-F]{6})'\)/g)]
      .map((m) => [m[1], m[2]]);
    const coloured = [...schema.matchAll(/(?:color|sliderColor): z\.string\(\)\.default\('(#[0-9a-fA-F]{6})'\),\s*textColor: z\.string\(\)\.default\('(#[0-9a-fA-F]{6})'\)/g)]
      .map((m) => [m[1], m[2]]);
    const defaults = [...pairs, ...coloured];
    expect(defaults.length, 'the sticker defaults are the pairs a document can reach a renderer with').toBeGreaterThanOrEqual(3);
    for (const [ground, ink] of defaults) {
      expect(contrast(ground, ink), `${ground} with ${ink}`).toBeGreaterThanOrEqual(4.5);
    }
    // And the ink the schema defaults to is the ink the sheet would choose for
    // that ground, so the two ways a document is made cannot disagree.
    for (const [ground, ink] of defaults) {
      expect(stickerInkFor(ground, theme), ground).toBe(ink);
    }
  });

  it('no picker writes one fixed ink onto every ground it offers', () => {
    for (const [name, source] of Object.entries(pickers)) {
      expect(source, name).not.toMatch(/textColor: TEXT_COLORS\[0\]/);
      expect(source, name).toMatch(/textColor: (ink|stickerInkFor\()/);
    }
    // A ground the sheet holds is handed to the rule, and the same value paints
    // the preview and the payload - the sheet cannot show one pair and the
    // document carry another.
    for (const name of ['QuestionPicker', 'CountdownPicker'] as const) {
      expect(pickers[name]).toMatch(/const ink = stickerInkFor\((bgColor|color), colors\);/);
      expect(pickers[name]).toMatch(/textColor: ink \}/);
    }
    expect(pickers.LinkPicker).toMatch(/textColor: stickerInkFor\(bgColor, colors\)/);
    expect(pickers.HashtagPicker).toMatch(/textColor: stickerInkFor\(DEFAULT_STICKER_BG_COLOR, colors\)/);
    // A time or weather chip carries no ground field of its own, and it is not
    // painted on the theme surface: both layer components paint it on the media
    // scrim, and the export paints it on `CHIP_SCRIM.background`. The ink has to
    // be chosen against that scrim, which is the same rgba in both palettes and
    // is paired with the theme's scrim ink everywhere. Choosing `textPrimary` -
    // an ink guaranteed legible on `surface` - would set black words on a dark
    // scrim in the light theme.
    for (const name of ['TimePicker', 'WeatherPicker'] as const) {
      expect(pickers[name]).toMatch(/textColor: stickerInkFor\(undefined, colors\)/);
    }
    for (const name of ['TimeLayerContent', 'WeatherLayerContent'] as const) {
      expect(read(`../../canvas/layers/${name}.tsx`))
        .toMatch(/backgroundColor: payload\.backgroundColor \?\? colors\.mediaOverlayScrim,/);
    }

    const tokens = read('../../../theme/coreTokens.generated.ts');
    const scrims = [...tokens.matchAll(/mediaOverlayScrim: '([^']+)'/g)].map((m) => m[1]);
    const scrimInks = [...tokens.matchAll(/scrimTextPrimary: '(#[0-9A-Fa-f]{6})'/g)].map((m) => m[1]);
    expect(scrims.length, 'both palettes must publish the media scrim').toBeGreaterThanOrEqual(2);
    expect(new Set(scrims)).toEqual(new Set(['rgba(0,0,0,0.6)']));
    expect(scrimInks.length).toBeGreaterThanOrEqual(2);
    expect(new Set(scrimInks).size).toBe(1);
    // The value a sheet writes, the value the theme publishes and the value the
    // export bakes are one value.
    expect(CHIP_SCRIM.background).toBe(scrims[0]);
    expect(CHIP_SCRIM.text).toBe(scrimInks[0]);
    expect(stickerInkFor(undefined, theme)).toBe(CHIP_SCRIM.text);
  });

  it('every ground those sheets offer has an ink that clears WCAG AA on it', () => {
    const defaultGround = pickerShared.match(/export const DEFAULT_STICKER_BG_COLOR = '(#[0-9a-fA-F]{6})'/)?.[1];
    expect(defaultGround, 'the sticker default ground is no longer a hex constant').toBeTruthy();
    const grounds = new Set<string>([defaultGround!]);
    for (const source of Object.values(pickers)) {
      for (const list of source.matchAll(/\[('[^\]]*?#[0-9a-fA-F]{6}'[^\]]*?)\]/g)) {
        for (const hex of list[1].matchAll(/'#[0-9a-fA-F]{6}'/g)) grounds.add(hex[0].slice(1, -1));
      }
      // A swatch row may also declare its grounds as named entries — `{ color: '#C9A46A',
      // name: 'warmGold' }` in `LinkPicker.tsx`, so that the colour painted, the colour written
      // into the payload and the name read aloud are one record. Reading only the bare-array
      // shape under-counts the grounds a person is actually offered.
      for (const hex of source.matchAll(/color:\s*'(#[0-9a-fA-F]{6})'/g)) grounds.add(hex[1]);
    }
    // The neutral pair the rule may choose from is the pair the swatch list
    // publishes; nothing else is offered as an ink.
    const inkChoices = [...pickerShared.matchAll(/export const TEXT_COLORS = \[([^\]]+)\]/g)]
      .flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((q) => q[1]));
    for (const ink of STICKER_INKS) expect(inkChoices).toContain(ink);

    expect(grounds.size).toBeGreaterThanOrEqual(8);
    for (const ground of grounds) {
      const ink = stickerInkFor(ground, theme);
      expect(STICKER_INKS).toContain(ink);
      // 4.5:1, not 3:1: a sticker label is 12-15px (`typography.v2` caption and
      // meta), which is normal text by WCAG 2.2.
      expect(contrast(ground, ink), `${ground} with ${ink}`).toBeGreaterThanOrEqual(4.5);
    }
    // The pairing that used to be fixed into every saved frame.
    expect(stickerInkFor('#C9A46A', theme)).toBe('#000000');
    expect(contrast('#C9A46A', '#ffffff')).toBeLessThan(3);
    expect(stickerInkFor('#1a1a1a', theme)).toBe('#ffffff');
    expect(stickerInkFor('#9b0202', theme)).toBe('#ffffff');
  });
});

/**
 * The poll and the countdown, added in the next round of the same work: the
 * option grid, the open-time badge, the countdown's own chrome, and the two clock
 * strings that both renderers need and previously computed separately.
 */

/** The body of one style in `createOverlayStyles`, so a property is never
 * matched against the style next to it in the same object. */
function overlayStyle(name: string): string {
  const found = shared.match(new RegExp(`    ${name}: \\{([\\s\\S]*?)\\n    \\},`));
  if (!found) throw new Error(`${name} is no longer a style createOverlayStyles publishes`);
  return found[1];
}
const installedGlyphs = () => JSON.parse(
  read('../../../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json'),
) as Record<string, number>;
const bodyOf = (source: string, name: string) => {
  const found = source.match(new RegExp(`${name}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`));
  if (!found) throw new Error(`${name} is no longer stated in that file`);
  return found[1];
};
/** Names and whitespace aside: the same computation, stated twice, is caught. */
const normalize = (source: string) => source
  .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
  .replace(/:\s*(?:number|string|readonly\s+\w+)/g, '')
  .replace(/\b(?:remainingMs|remaining|total)\b/g, 'T')
  .replace(/_/g, '')
  .replace(/\s+/g, ' ')
  .trim();

describe('the poll is the shared option style', () => {
  const vote = read('../../canvas/layers/VoteLayerContent.tsx');

  it('its frame is the shared pill at the width the component asks for', () => {
    expect(vote).toMatch(/o\.overlayPill, \{ gap: Space\.sm, minWidth: 160 \}/);
    expect(vote).toMatch(/payload\.backgroundColor && \{ backgroundColor: payload\.backgroundColor \}/);
    expect(VOTE_CARD.minWidth).toBe(160);
    expect(VOTE_CARD.gap).toBe(Space.sm);
    expect(VOTE_CARD.paddingX).toBe(Space.sm);
  });

  it('its chips are the option style createOverlayStyles publishes', () => {
    const chip = overlayStyle('overlayOption');
    expect(chip).toMatch(/backgroundColor: colors\.surfaceAlt,/);
    expect(chip).toMatch(/borderRadius: Radius\.md,/);
    expect(chip).toMatch(/borderWidth: Stroke\.standard,/);
    expect(chip).toMatch(/borderColor: colors\.border,/);
    expect(chip).toMatch(/paddingVertical: Space\.sm,/);
    expect(chip).toMatch(/paddingHorizontal: Space\.md,/);
    expect(chip).toMatch(/minWidth: 60,/);
    expect(chip).toMatch(/maxWidth: '48%',/);

    expect(VOTE_CARD.optionPaddingX).toBe(Space.md);
    expect(VOTE_CARD.optionPaddingY).toBe(Space.sm);
    expect(VOTE_CARD.optionRadius).toBe(Radius.md);
    expect(VOTE_CARD.optionBorderWidth).toBe(Stroke.standard);
    expect(VOTE_CARD.optionMinWidth).toBe(60);
    expect(VOTE_CARD.optionMaxFraction).toBe(0.48);
    expect(VOTE_CARD.optionGap).toBe(Space.sm);
  });

  it('its grid is two columns, the rule the published render states', () => {
    expect(VOTE_CARD.maxOptionsPerRow).toBe(2);
    // And the document cannot offer a fifth option to overflow with.
    expect(schema).toMatch(/options: z\.array\([\s\S]*?\)\.min\(2\)\.max\(4\)/);
    // The published render reaches the same grid, and it caps each chip with the component's own
    // `maxWidth: '48%'` instead of dividing the card between columns.
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    expect(server).toContain('const cols = Math.min(Math.max(options.length, 1), 2);');
    expect(server).toContain("const optW = Math.min(0.48 * contentW, (contentW - gap * (cols - 1)) / cols);");
    expect(server).toContain("maxWidth: '48%'");
    // A third of a wide row is inside the 48% cap, so the export cannot derive
    // the canvas's wrapping from the style alone: it takes the published grid.
    // That difference is stated in the last block of this file, not hidden.
    const widestRow = 360 - VOTE_CARD.paddingX * 2; // the whole authored canvas
    expect(VOTE_CARD.optionMaxFraction * widestRow * 3).toBeGreaterThan(widestRow);
    expect(widestRow / 3).toBeLessThan(VOTE_CARD.optionMaxFraction * widestRow);
  });

  it('the question and the labels are set in the families the component names', () => {
    expect(shared).toMatch(/overlayBodySemibold: \{[\s\S]*?fontFamily: FontFamily\.semibold,[\s\S]*?fontSize: TypographyV2\.body\.size,/);
    expect(vote).toMatch(/o\.overlayBodySemibold, \{ textAlign: 'center', flexShrink: 1 \}/);
    expect(vote).toMatch(/o\.overlayLabel, \{ fontFamily: FontFamily\.medium, fontSize: TypographyV2\.caption\.size \}\]\} numberOfLines=\{1\}/);
    expect(VOTE_CARD.titleFace).toBe(FontFamily.semibold);
    expect(VOTE_CARD.titleSize).toBe(TypographyV2.body.size);
    expect(VOTE_CARD.titleLineHeight).toBe(TypographyV2.body.lineHeight);
    expect(VOTE_CARD.optionFace).toBe(FontFamily.medium);
    expect(VOTE_CARD.optionSize).toBe(TypographyV2.caption.size);
    expect(VOTE_CARD.optionLineHeight).toBe(TypographyV2.caption.lineHeight);
    // The badge's text is the meta size in the family the component overrides to.
    expect(vote).toMatch(/o\.overlayLabel, \{ fontFamily: TypographyV2\.body\.fontFamily \}/);
    expect(VOTE_CARD.timerFace).toBe(TypographyV2.body.fontFamily);
    expect(VOTE_CARD.timerLabelSize).toBe(TypographyV2.meta.size);
    expect(VOTE_CARD.timerLabelLineHeight).toBe(TypographyV2.meta.lineHeight);
    // Every face a poll is set in is one this export can load.
    for (const face of [VOTE_CARD.titleFace, VOTE_CARD.optionFace, VOTE_CARD.timerFace]) {
      expect(fontModules).toContain(`${face}: () => require(`);
      expect(faces).toContain(`'${face}'`);
    }
  });

  it('the open-time badge is the shared badge with the stopwatch the component asks for', () => {
    expect(vote).toMatch(/name="timer-outline" size=\{IconGrammar\.badge\} color=\{colors\.textPrimary\}/);
    const badge = overlayStyle('overlayTimerBadge');
    expect(badge).toMatch(/gap: Space\.xxs,/);
    expect(badge).toMatch(/backgroundColor: colors\.surfaceAlt,/);
    expect(badge).toMatch(/borderRadius: Radius\.md,/);
    expect(badge).toMatch(/paddingHorizontal: Space\.sm,/);
    expect(badge).toMatch(/paddingVertical: Space\.xxs,/);
    expect(VOTE_CARD.timerGlyph).toBe(STICKER_GLYPH_NAMES.timer);
    expect(VOTE_CARD.timerGlyphSize).toBe(IconGrammar.badge);
    expect(VOTE_CARD.timerPaddingX).toBe(Space.sm);
    expect(VOTE_CARD.timerPaddingY).toBe(Space.xxs);
    expect(VOTE_CARD.timerGap).toBe(Space.xxs);
    expect(VOTE_CARD.timerRadius).toBe(Radius.md);
    // A stopwatch and a clock face are different icons; the poll uses the one the
    // component draws, from the installed table.
    expect(installedGlyphs()[STICKER_GLYPH_NAMES.timer]).toBe(STICKER_GLYPH_CODEPOINTS[STICKER_GLYPH_NAMES.timer]);
    expect(STICKER_GLYPH_NAMES.timer).not.toBe(STICKER_GLYPH_NAMES.time);
  });
});

describe('the quiz card is the one the component composes', () => {
  const quiz = read('../../canvas/layers/QuizLayerContent.tsx');

  it('its frame, header row and option list are the numbers the component writes', () => {
    expect(quiz).toMatch(/o\.overlayPill, \{ gap: Space\.smMd, minWidth: 180 \}/);
    expect(quiz).toMatch(/flexDirection: 'row', alignItems: 'center', gap: Space\.sm \}/);
    expect(quiz).toMatch(/<View style=\{\{ gap: Space\.sm \}\}>/);
    expect(quiz).toMatch(/size=\{TypographyV2\.sectionTitle\.size\}/);
    expect(QUIZ_CARD.minWidth).toBe(180);
    expect(QUIZ_CARD.headGap).toBe(Space.smMd);
    expect(QUIZ_CARD.emojiGap).toBe(Space.sm);
    expect(QUIZ_CARD.optionGap).toBe(Space.sm);
    expect(QUIZ_CARD.emojiSize).toBe(TypographyV2.sectionTitle.size);
  });

  it('its question is overlayBody with the section-title family over it, tracking included', () => {
    expect(quiz).toMatch(/o\.overlayBody, \{ fontFamily: TypographyV2\.sectionTitle\.fontFamily, flex: 1 \}/);
    // `overlayBody` is a role applied whole - it declares the body's letterSpacing itself.
    expect(overlayStyle('overlayBody')).toMatch(/letterSpacing: TypographyV2\.body\.letterSpacing/);
    expect(TypographyV2.sectionTitle.fontFamily).toBe(FontFamily.semibold);
    expect(QUIZ_CARD.questionFace).toBe('Inter_600SemiBold');
    expect(QUIZ_CARD.questionSize).toBe(TypographyV2.body.size);
    expect(QUIZ_CARD.questionLineHeight).toBe(TypographyV2.body.lineHeight);
    expect(QUIZ_CARD.questionTracking).toBe(TypographyV2.body.letterSpacing);
  });

  it('its options and its correct mark are the shared option styles', () => {
    const option = overlayStyle('overlayOption');
    const optionText = overlayStyle('overlayOptionText');
    const correctText = overlayStyle('overlayOptionTextCorrect');
    const badge = overlayStyle('overlayCorrectBadge');
    expect(option).toMatch(/paddingVertical: Space\.sm,/);
    expect(option).toMatch(/paddingHorizontal: Space\.md,/);
    expect(option).toMatch(/borderRadius: Radius\.md,/);
    expect(option).toMatch(/borderWidth: Stroke\.standard,/);
    expect(optionText).toMatch(/fontFamily: TypographyV2\.body\.fontFamily,/);
    expect(optionText).toMatch(/fontSize: TypographyV2\.caption\.size,/);
    expect(optionText).toMatch(/letterSpacing: TypographyV2\.caption\.letterSpacing,/);
    expect(correctText).toMatch(/fontFamily: TypographyV2\.meta\.fontFamily,/);
    expect(badge).toMatch(/width: 18,[\s\S]*?height: 18,[\s\S]*?borderRadius: Radius\.full,/);
    expect(QUIZ_CARD.optionPaddingX).toBe(Space.md);
    expect(QUIZ_CARD.optionPaddingY).toBe(Space.sm);
    expect(QUIZ_CARD.optionRadius).toBe(Radius.md);
    expect(QUIZ_CARD.optionBorderWidth).toBe(Stroke.standard);
    expect(QUIZ_CARD.optionFace).toBe(TypographyV2.body.fontFamily);
    expect(QUIZ_CARD.optionSize).toBe(TypographyV2.caption.size);
    expect(QUIZ_CARD.optionLineHeight).toBe(TypographyV2.caption.lineHeight);
    expect(QUIZ_CARD.optionTracking).toBe(TypographyV2.caption.letterSpacing);
    expect(QUIZ_CARD.correctFace).toBe(TypographyV2.meta.fontFamily);
    expect(QUIZ_CARD.badgeSize).toBe(18);
  });

  it('the correct mark is the size the component gives it, drawn as a path on both renderers', () => {
    // `concept="check" size="micro"` in the component resolves through iconTokens to Ionicons
    // `checkmark` at IconSize.micro - which is what IconGrammar.badge aliases (`designTokens.ts:671`).
    // The glyph table this export carries has no checkmark entry on purpose: the mark is stroked as
    // two line segments here and on the published frame (`compositionRenderer.ts`'s check path), a
    // documented approximation rather than a font lookup. This pins the approximation's numbers.
    const tokens = read('../../../theme/iconTokens.ts');
    expect(quiz).toMatch(/concept="check" size="micro"/);
    expect(tokens).toMatch(/check: \{ outline: 'checkmark'/);
    expect(installedGlyphs().checkmark).toBeTypeOf('number');
    expect(STICKER_GLYPH_CODEPOINTS).not.toHaveProperty('checkmark');
    expect(QUIZ_CARD.badgeMarkSize).toBe(IconGrammar.badge);
    expect(QUIZ_CARD.badgeMarkWeight).toBe(2);
    expect(deviceCards).toContain('QUIZ_CARD.badgeMarkSize * unit * 0.34');
    expect(deviceCards).toContain('QUIZ_CARD.badgeMarkWeight * unit');
  });

  it('a quiz with no question or no surviving option is not drawn, and a dropped answer unmarks its row', () => {
    expect(schema).toMatch(/options: z\.array\(z\.object\(\{ id: z\.string\(\), label: z\.string\(\)\.min\(1\)\.max\(50\) \}\)\)\.min\(2\)\.max\(4\)/);
    expect(schema).toMatch(/emoji: z\.string\(\)\.default\('🎯'\)/);
    expect(quizCardTexts({ question: '', options: [{ id: 'a', label: 'yes' }] })).toBeNull();
    expect(quizCardTexts({ question: 'Tea or coffee?', options: [{ id: 'a', label: ' ' }] })).toBeNull();
    // The same blank-label drop `parseStickerOptions` applies on the published frame.
    expect(quizCardTexts({
      question: 'Tea or coffee?',
      options: [{ id: 'a', label: 'tea' }, { id: 'b', label: ' ' }],
      correctOptionId: 'b', emoji: '',
    })).toEqual({ question: 'Tea or coffee?', emoji: QUIZ_CARD.defaultEmoji,
      options: [{ id: 'a', label: 'tea' }], correctOptionId: 'b' });
  });
});

describe('the countdown card is the one the component composes', () => {
  const clock = read('../../canvas/layers/CountdownLayerContent.tsx');

  it('its chrome is its own style, and every number is read from it', () => {
    expect(clock).toMatch(/borderRadius: Radius\.lg,/);
    expect(clock).toMatch(/paddingHorizontal: Space\.md \+ 2,/);
    // `Space.sm + 2` was renamed to the rung it already equalled (10) by the
    // alias codemod (wave-33-A); the value, and therefore this parity, is unchanged.
    expect(clock).toMatch(/paddingVertical: Space\.smPlus,/);
    expect(clock).toMatch(/minWidth: 150,/);
    expect(clock).toMatch(/gap: Space\.xs,/);
    expect(clock).toMatch(/marginBottom: Space\.xxs\s*[,}]/);
    expect(COUNTDOWN_CARD.radius).toBe(Radius.lg);
    expect(COUNTDOWN_CARD.paddingX).toBe(Space.md + 2);
    expect(COUNTDOWN_CARD.paddingY).toBe(Space.smPlus);
    expect(COUNTDOWN_CARD.minWidth).toBe(150);
    expect(COUNTDOWN_CARD.iconGap).toBe(Space.xs);
    expect(COUNTDOWN_CARD.labelGap).toBe(Space.xxs);
    expect(clock).toMatch(/concept="clock" size=\{IconGrammar\.badge\} color=\{payload\.textColor\}/);
    expect(COUNTDOWN_CARD.glyph).toBe(getIconName('clock'));
    expect(COUNTDOWN_CARD.glyphSize).toBe(IconGrammar.badge);
    expect(installedGlyphs()[COUNTDOWN_CARD.glyph]).toBe(STICKER_GLYPH_CODEPOINTS[COUNTDOWN_CARD.glyph]);
  });

  it('its type is the meta label and the screen-title readout the roles publish', () => {
    expect(clock).toMatch(/letterSpacing: 0\.3,/);
    expect(clock).toMatch(/textTransform: 'uppercase'\s*[,}]/);
    expect(clock).toMatch(/fontVariant: \['tabular-nums'\],/);
    expect(clock).toMatch(/letterSpacing: 0\.5\s*[,}]/);
    expect(COUNTDOWN_CARD.labelSize).toBe(TypographyV2.meta.size);
    expect(COUNTDOWN_CARD.labelLineHeight).toBe(TypographyV2.meta.lineHeight);
    expect(COUNTDOWN_CARD.labelTracking).toBe(0.3);
    expect(COUNTDOWN_CARD.timeSize).toBe(TypographyV2.screenTitle.size);
    expect(COUNTDOWN_CARD.timeLineHeight).toBe(TypographyV2.screenTitle.lineHeight);
    expect(COUNTDOWN_CARD.timeTracking).toBe(0.5);
    // The published frame reads the same numbers the component's style sheet declares, and it now reads
    // them through the same measuring helpers the other cards use: the label is upper-cased because the
    // style says so, the row is a 16-unit line box and the readout a 32-unit one, the tracking is the
    // value the style publishes, the card has the floor the component names, and the interval carries the
    // tabular setting the style asks for — which is what `timeTabular` in this table is for.
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    expect(server).toContain('const labelSize = 12 * u; const labelLine = 16 * u; const labelTrack = 0.3 * u;');
    expect(server).toContain('const timeSize = 24 * u; const timeLine = 32 * u; const timeTrack = 0.5 * u;');
    expect(server).toContain('growTo(150, 10 * 2 + 16 + 2 + 32);');          // minWidth 150, insets + one row + Space.xxs + one line
    expect(server).toContain('label.toUpperCase()');
    expect(server).toContain('spacing: labelTrack');
    expect(server).toContain('blockLines(timeStr, timeSize, contentW, timeTrack, timeFace, true)');
    expect(server).toContain('spacing: timeTrack, tabular: true');
    expect(server).toMatch(/pill\(bg, 12 \* u, false\)\];\s*\/\/ Radius\.lg/);
    expect(COUNTDOWN_CARD.timeSize).toBe(24);
    expect(COUNTDOWN_CARD.radius).toBe(12);
    expect(COUNTDOWN_CARD.timeTabular).toBe(true);
    // And the exported file sets the same paragraph the same way, through Skia's own font-feature list.
    expect(deviceCards).toContain("COUNTDOWN_CARD.timeTabular ? [{ name: 'tnum', value: 1 }] : undefined");
  });

  it('its words are painted in the ink the document carries, in the preview too', () => {
    // The icon always used `payload.textColor`; the label and the readout
    // inherited the platform default, so a countdown showed two inks at once and
    // a saved frame could not match what was composed.
    expect(clock).toMatch(/\[countdownStyles\.label, \{ color: payload\.textColor \}\]/);
    expect(clock).toMatch(/\[countdownStyles\.time, \{ color: payload\.textColor \}\]/);
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    // The ink the document carries is the ink the export paints. When a payload
    // carries none, the renderer measures one against the ground it is about to
    // draw on rather than assuming white — `defaultInkOn` is that measurement,
    // and it is what a countdown with the default gold ground gets today.
    expect(server).toContain("const fg = svgSolidColor(p['textColor'], defaultInkOn(bg, STICKER_TEXT));");
  });
});

describe('the two clock strings are stated once', () => {
  const vote = read('../../canvas/layers/VoteLayerContent.tsx');
  const clock = read('../../canvas/layers/CountdownLayerContent.tsx');
  const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
  const formats = read('../../../../modules/thryft-media-export/src/stickerTimeFormats.ts');

  it('neither component computes its own copy any more', () => {
    expect(vote).toMatch(/from '\.\.\/\.\.\/\.\.\/\.\.\/modules\/thryft-media-export\/src\/stickerTimeFormats'/);
    expect(vote).toContain('formatTimerLabel(payload.timerMs!)');
    expect(vote).not.toMatch(/Math\.round\([^)]*\/ 1000\)/);
    expect(vote).not.toMatch(/3600/);
    expect(clock).toMatch(/from '\.\.\/\.\.\/\.\.\/\.\.\/modules\/thryft-media-export\/src\/stickerTimeFormats'/);
    expect(clock).toContain('formatCountdownRemaining(remaining)');
    expect(clock).not.toMatch(/padStart\(2, '0'\)/);
    expect(clock).not.toMatch(/3600000/);
  });

  it('the badge rule is the published render\'s, line for line', () => {
    expect(normalize(bodyOf(formats, 'formatTimerLabel')))
      .toBe(normalize(bodyOf(server, 'formatTimerLabel')));
    for (const [ms, text] of [[45_000, '45s'], [1_800_000, '30m'], [14_400_000, '4h'], [59_499, '59s'], [3_599_499, '59m'], [3_599_999, '1h']] as const) {
      expect(formatTimerLabel(ms)).toBe(text);
    }
  });

  it('the countdown rule is the published render\'s, and it bakes rather than ticks', () => {
    const ours = normalize(bodyOf(formats, 'formatCountdownRemaining'));
    const theirs = normalize(server
      .match(/const hours = Math\.floor\(remaining \/ 3600000\);[\s\S]*?const timeStr = days > 0[\s\S]*?:[^\n]*\n/)![0]);
    expect(ours).toContain(theirs.replace(/^const /, ''));
    expect(formatCountdownRemaining((2 * 86_400 + 4 * 3600 + 11 * 60) * 1000)).toBe('2d 4h 11m');
    expect(formatCountdownRemaining((7 * 3600 + 23 * 60 + 5) * 1000)).toBe('07:23:05');
    expect(formatCountdownRemaining(0)).toBe('00:00:00');
    expect(formatCountdownRemaining(-60_000)).toBe('00:00:00');
    // An unreadable end time is a finished countdown, which is what the published
    // render draws for the same payload (`compositionRenderer.ts:1861-1862`).
    expect(remainingUntilMs('', 1_000)).toBe(0);
    expect(remainingUntilMs('2026-10-20T18:00:00.000Z', Date.parse('2026-10-20T18:00:00.000Z') - 10_000)).toBe(10_000);
    expect(remainingUntilMs('2026-10-20T18:00:00.000Z', Date.parse('2026-10-20T18:00:00.000Z') + 10_000)).toBe(0);
  });
});

describe('the mention pill is the one the component composes', () => {
  const mention = read('../../canvas/layers/MentionLayerContent.tsx');
  const shared = read('../../canvas/layers/layerContentShared.ts');
  const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');

  it('its chrome is its own insets and its type is the body role at the semibold weight', () => {
    expect(mention).toMatch(/paddingHorizontal: Space\.smMd,/);
    expect(mention).toMatch(/paddingVertical: Space\.xs\s*[,}]/);
    expect(mention).toContain('o.overlayPill');
    expect(mention).toContain('o.overlayBodySemibold');
    /* The style it reaches for is the body role with the semibold family over it, and it publishes the
     * role's tracking with them. A table that copied only the family and the size — which is what this
     * one did — draws the same words at a different width, and the pill is drawn around that width. */
    expect(shared).toMatch(/overlayBodySemibold: \{[\s\S]*?fontFamily: FontFamily\.semibold,[\s\S]*?letterSpacing: TypographyV2\.body\.letterSpacing,/);
    expect(MENTION_CARD.paddingX).toBe(Space.smMd);
    expect(MENTION_CARD.paddingY).toBe(Space.xs);
    expect(MENTION_CARD.textFace).toBe(FontFamily.semibold);
    expect(MENTION_CARD.textSize).toBe(TypographyV2.body.size);
    expect(MENTION_CARD.textLineHeight).toBe(TypographyV2.body.lineHeight);
    expect(MENTION_CARD.textTracking).toBe(TypographyV2.body.letterSpacing);
    expect(MENTION_CARD.radius).toBe(Radius.md);
    expect(MENTION_CARD.borderWidth).toBe(Stroke.standard);
  });

  it('both renderers set the handle in that tracking, and centre the block rather than its lines', () => {
    expect(deviceCards).toContain("'left', MENTION_CARD.textTracking,");
    // The exported file centres the *block* by the width its widest line measured, which is what a row with
    // `alignItems: 'center'` does to its child. A paragraph justified line by line is the same picture for
    // one line and a different one as soon as it wraps.
    expect(deviceCards).toContain('(contentWidth - handle.getMaxWidth()) / 2');
    // The frame reads the same numbers through the same measuring path it uses for the other cards, and
    // grows the box for the rows a wide handle needs instead of drawing them through the chrome.
    expect(server).toContain('const handleTrack = STICKER_BODY_TEXT_TRACKING * u;');
    expect(server).toContain('const lines = blockLines(handle, handleSize, room, handleTrack, handleFace);');
    expect(server).toContain('const blockW = Math.max(1, ...lines.map((line) => roomFor(line, handleSize, handleTrack, handleFace)));');
    expect(server).toContain('growTo(null, padY * 2 + Math.round(contentH / u));');   // no width floor: the component names none
    expect(server).toContain('const left = Math.max(padX, (layerW - blockW) / 2);');
  });
});

describe('the slider row is the one the component composes', () => {
  const slider = read('../../canvas/layers/EmojiSliderLayerContent.tsx');
  const shared = read('../../canvas/layers/layerContentShared.ts');
  const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');

  it('its heading is the body role at the semibold weight and its row is a track that flexes', () => {
    expect(slider).toMatch(/minWidth: 200,/);
    expect(slider).toMatch(/marginBottom: Space\.smMd, textAlign: 'center'/);
    expect(slider).toContain('o.overlayBodySemibold');
    expect(slider).toMatch(/gap: Space\.smMd/);
    expect(slider).toContain('size={TypographyV2.display.size}');
    expect(slider).toContain('o.overlayTrack');
    expect(slider).toContain('o.overlayThumb');
    expect(slider).toContain('borderColor: payload.sliderColor');
    // The row's own parts, declared in the shared sheet the component reaches for: a track that takes
    // whatever the row has left, and a thumb that is a fixed circle sitting at half of it.
    expect(shared).toMatch(/overlayTrack: \{\s*flex: 1,\s*height: 6,/);
    expect(shared).toMatch(/overlayThumb: \{\s*width: 14,\s*height: 14,[\s\S]*?borderWidth: 2,[\s\S]*?left: '50%',\s*marginLeft: -7,/);
    // The end label asks for a family and a size and nothing else. Both renderers draw it that way: a
    // label set in the meta role's 0.15 tracking is a different string than the one this paints.
    const endStyle = slider.match(/<Text style=\{\{([^}]*)\}\}>/);
    expect(endStyle).toBeTruthy();
    expect(endStyle![1]).toContain('fontFamily: TypographyV2.display.fontFamily');
    expect(endStyle![1]).toContain('fontSize: TypographyV2.meta.size');
    expect(endStyle![1]).not.toContain('letterSpacing');
    expect(endStyle![1]).not.toContain('lineHeight');

    expect(EMOJISLIDER_CARD.minWidth).toBe(200);
    expect(EMOJISLIDER_CARD.headingGap).toBe(Space.smMd);
    expect(EMOJISLIDER_CARD.rowGap).toBe(Space.smMd);
    expect(EMOJISLIDER_CARD.emojiSize).toBe(TypographyV2.display.size);
    expect(EMOJISLIDER_CARD.headingFace).toBe(FontFamily.semibold);
    expect(EMOJISLIDER_CARD.headingSize).toBe(TypographyV2.body.size);
    expect(EMOJISLIDER_CARD.headingLineHeight).toBe(TypographyV2.body.lineHeight);
    expect(EMOJISLIDER_CARD.headingTracking).toBe(TypographyV2.body.letterSpacing);
    expect(EMOJISLIDER_CARD.trackHeight).toBe(6);
    expect(EMOJISLIDER_CARD.trackRadius * 2).toBe(6);            // Radius.full across the box it rounds
    expect(EMOJISLIDER_CARD.thumbSize).toBe(14);
    expect(EMOJISLIDER_CARD.thumbBorderWidth).toBe(2);
    expect(EMOJISLIDER_CARD.fillFraction).toBe(0.5);
    expect(EMOJISLIDER_CARD.endLabelFace).toBe(FontFamily.bold);
    expect(EMOJISLIDER_CARD.endLabelSize).toBe(TypographyV2.meta.size);
    // The line box the component does not name is the meta role's own, and both renderers use that one.
    expect(EMOJISLIDER_CARD.endLabelLineHeight).toBe(TypographyV2.meta.lineHeight);
  });

  it('both renderers measure the label before the track is given what is left', () => {
    expect(deviceCards).toContain('const reservedEnd = endLabel ? endLabel.getMaxWidth() + rowGap : 0;');
    expect(deviceCards).toContain('const trackX = x + paddingX + emojiBox.width + rowGap;');
    expect(deviceCards).toContain('const trackWidth = Math.max(20 * unit, x + cardWidth - paddingX - reservedEnd - trackX);');
    expect(deviceCards).toContain('const rowHeight = Math.max(emojiBox.height, EMOJISLIDER_CARD.thumbSize * unit);');
    // The frame reads the same fields through the same measuring path it uses for every other card, and
    // grows the card for the rows a wrapped heading needs - the floor first, because the wrap is measured
    // against the width the card ends up having.
    expect(server).toContain('growTo(200, 0);');
    expect(server).toContain('const headingTrack = STICKER_BODY_TEXT_TRACKING * u;');
    expect(server).toContain('blockLines(question, headingSize, contentW, headingTrack, headingFace)');
    expect(server).toContain('Math.max(...endLines.map((line) => roomFor(line, endSize, 0, endFace))) + rowGap');
    expect(server).toContain('const rowH = Math.max(emojiSize, thumbBox);');
    expect(server).toContain('const trackW = Math.max(20 * u, layerW - pad - endW - trackX);');
    expect(server).toContain('{ weight: 700, spacing: 0 }');
    expect(server).not.toContain('const qH = qSize * 1.45');   // no invented line box for a wrapped heading
    expect(server).not.toContain('approxTextWidth(endLabel');  // no estimate for a fixed child of a flexing row
  });
});

  /* Letter spacing is a declared property of a text style, not something a renderer supplies on the
   * style's behalf. The components in this lane draw their text two different ways, and the export
   * has to tell them apart. `WeatherLayerContent.tsx:25,29` and `MusicLayerContent.tsx:56,60` write a
   * plain object - a family, a size, a colour, an opacity - and name no letter spacing; the app draws
   * those words with none, because React Native holds `letterSpacing` as `Float.NaN` until a style
   * names one (`TextAttributeProps.kt:81`) and installs a `CustomLetterSpacingSpan` only for a number
   * (`TextLayoutManager.kt:292-294`). The apps in `.flagship/references` draw the same line: Coinbase's
   * copy of the library declares the property's default as `0.0f`
   * (`@Rf.a(defaultFloat = 0.0f, name = "letterSpacing")` on `ReactTextViewManager.setLetterSpacing`),
   * Instagram resets the field to `0.0f` when it recycles a text view (`X/C00960XQx.java:38`,
   * `C0nGK.java:858`), eBay builds a navigation label by copying a design-system `TextStyle` and naming
   * only the fields it wants (`NavigationRailKt.java:284`), and Snapchat writes the tracking its caption
   * style carries only when it differs from what the view already has, treating a null one as `0.0f`
   * (`CaptionCarouselTextView.a` and `defpackage/j5l.java:471`, read out of `snapchat-base.apk`).
   * The other half is the opposite case: a component that *applies* a role applies it whole. */
describe('a price on a poster is the same money on every surface', () => {
  /* `snapshotPriceGbp` names the currency the amount is stored in (`layers.ts:262`); the backend keeps
   * that column as NUMERIC(18,4) (`lib/moneyFormat.ts:4`) and the values carry pence -
   * `routes/verificationRecords.test.ts:1490` holds 3.49 and `routes/orderFulfilment.test.ts:260` holds 2.9.
   * A price printed onto a poster is a claim about money, and a claim about money names the currency it is
   * denominated in. The shipped reference apps hold it the same way: Depop’s international currency
   * formatter takes the currency in its own signature - `com.depop.ymf.a(BigDecimal, Currency, boolean)`
   * calls `numberFormat.setCurrency(currency)` and its third argument decides whether a trailing “.00” is
   * removed (`clt.r(str2, getMonetaryDecimalSeparator() + "00", "")`) - read out of com.depop/base.apk
   * through REA, evidence ev_21400e9f0b5797f3943a1f8d7b831dbb434d9196e6a33397caddcd8ac5e420c6; eBay’s
   * price view state keeps `currency.currencyCode` beside the amount with a named `showCurrencySymbolAlways`
   * flag (`platform/ui/view/common/price/PriceState.java:88`) and every price field resolves through
   * `currencyAmount.getCurrencyCode()` into `EbayCurrency` (`platform/ui/compose/common/price/PriceFieldKt.java:571`);
   * Coinbase caps the digits rather than fixing them (`new DecimalFormat("#.##")`, `w0/f.java:21`) and picks
   * the maximum by magnitude with 2 as the floor for ordinary amounts (`p022c9/b.java:81-89`).
   *
   * This is the rule the app already keeps for money everywhere else: `currencyFormattingFollowsReaderLanguage.test.ts:4`
   * states that “a currency's convention belongs to the currency: GBP writes £1,234.56”, and
   * `marketDatesFollowTheReader.test.ts:94` records “a £ amount keeps its currency's conventions” as a decision made on
   * purpose. The sticker was the surface that did not hold it - and it is the one surface where an amount is not a live
   * quote but ink on an image: the published frame has no reader’s session and no FX bridge in front of it, so the only
   * money it can print is the money the document carries. Keeping the composer on the same money is what keeps the
   * exported pixels the document the author composed.
   *
   * The composer was the surface out of line. It prefixed every price with `useFormattedPrice().currencySymbol`
   * - the display currency of whoever happened to be looking - on an amount the document stores in pounds, and
   * every surface printed `amount.toFixed(0)`, so a £3.49 listing came out as £3. One rule now states the
   * money in `stickerCardGeometry.ts`, and the published frame mirrors it.
   */
  const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');

  it('writes the amount in the currency the document stores it in', () => {
    expect(PRODUCT_CARD.priceSymbol).toBe('£');
    expect(listingPriceText(85)).toBe('£85');
    expect(listingPriceText(0)).toBe('£0');
    expect(listingPriceText(3.49)).toBe('£3.49');
    expect(listingPriceText(2.9)).toBe('£2.90');
    expect(listingPriceText(1234.75)).toBe('£1,234.75');
    expect(listingPriceText(1234567)).toBe('£1,234,567');
    expect(listingPriceText(-4)).toBe('');
    expect(listingPriceText(Number.POSITIVE_INFINITY)).toBe('');
  });

  it('draws the amount the document carries, not the currency of whoever is looking', () => {
    // No hand-formatted money left in the component, and no viewer’s display currency on a
    // document’s amount: every price line goes through the one rule the renderers use.
    expect(productSrc).not.toContain('.snapshotPriceGbp.toFixed(');
    expect(productSrc).not.toContain('import { useFormattedPrice }');
    expect(productSrc.match(/listingPriceText\(/g)).toHaveLength(6);
  });

  it('leaves the published frame with the same money the export draws', () => {
    expect(server).toContain('function stickerListingPriceText(amount: unknown): string {');
    expect(server).toContain("stickerListingPriceText(p['snapshotPriceGbp'])");
    expect(server).not.toContain('£${num(');
  });

  /* Naming the currency is half of being a price. The digits have to hold still.
   *
   * `typography.v2.ts:279-283` makes tabular figures a property of every money role this design system
   * publishes - `priceHero`, `priceList`, `numericMeta` - and `typographyV2Style:306-308` is the one
   * function that turns the role's flag into the style React Native actually sets. `designTokens.ts:444`
   * states it plainly for the numeric token roles ("Inter supports tnum via fontVariant"). The
   * marketplace already does this to the price of the very listing a sticker depicts
   * (`browseStyles.ts:295`, `HomeDiscoveryCard.tsx:338`), as do the countdown's interval and every
   * money figure in the wallet, the auction rail and the co-own dossier. The sticker's price was the
   * money in this app set in proportional figures - and after the rule above it can carry pence and
   * thousands separators, which is exactly where proportional digits move: `£1,234.75` is a different
   * width from `£1,111.11`, and a card measured around it is measured per glyph instead of per column.
   *
   * The reference applications treat a price as something to be measured, not assumed. eBay's
   * `com.ebay.mobile.platform.ui.view.common.price.PriceView` is a widget of its own: its `onDraw`
   * measures the number it is about to paint with `Layout.getDesiredWidth(hint, getPaint())` and places
   * the currency symbol against that measurement (`desiredWidth + getSymbolPaddingWidth()`), inside
   * `clipBounds`, with a `symbolPaint`, a `currencySymbolTextSize` and a `getSymbolWidth()` of its own -
   * read out of com.ebay.mobile/base.apk through REA (evidence ev_6bd96091fa7ca8578bea2fe5004c8caf8bb26305f2b45c18372541da8ba035cb,
   * body_status available, fell_back false, overload_count 1; the class inventory behind it is
   * ev_5947b7deacc74baabdc8a0d6f5e781ff30b4aa9661914a51fd6f9efcad482308, in
   * .flagship/w131/rea-ebay-priceview-class.json and .flagship/w131/rea-ebay-priceview-ondraw.json).
   * A layout that measures money cannot hold it still if the money changes width with its own digits.
   */
  it('sets the amount in the figures the design system gives to money', () => {
    const roles = read('../../../theme/typography.v2.ts');
    const tokens = read('../../../theme/designTokens.ts');
    const browse = read('../../../components/browse/browseStyles.ts');
    const discovery = read('../../../components/discover/HomeDiscoveryCard.tsx');
    // The policy exists, is applied through one function, and is what the marketplace already does.
    // Wave 90 moved the pair into the shared fragment: typographyV2Style's tabular
    // branch now applies TABULAR_NUMERAL_FRAGMENT — the one place both forms are
    // written — instead of hand-assigning the two keys. Same policy, one writer.
    expect(roles).toContain('TABULAR_FIGURE_ROLES');
    expect(roles).toContain('TABULAR_NUMERAL_FRAGMENT');
    expect(roles).toMatch(/if \(t\.tabularFigures\) \{[\s\S]*?TABULAR_NUMERAL_FRAGMENT/);
    expect(tokens).toContain("fontVariant: ['tabular-nums']");
    // The block moved to multi-line form when browse styles were extracted into
    // their factory (2026-11-01) — the requirement is unchanged: the grid price
    // role paints with `textPrimary` ink and carries tabular figures.
    expect(browse).toMatch(/priceText: \{[^}]*color: colors\.textPrimary[^}]*fontVariant: \['tabular-nums'\]/);
    expect(discovery).toContain("fontVariant: ['tabular-nums']");
    // The sticker's money role carries it too, under the name of what it paints, and the role it
    // replaced is gone rather than left behind as a second way to write the same thing.
    expect(shared).toContain('overlayPrice: {');
    expect(shared).toContain("fontVariant: ['tabular-nums']");
    expect(shared).not.toMatch(/overlayAccent\s*:\s*\{/);
    expect(productSrc.match(/o\.overlayPrice/g)).toHaveLength(3);
    expect(productSrc).not.toContain('o.overlayAccent');
    expect(PRODUCT_CARD.priceTabular).toBe(true);
  });

  it('sets the amount untracked, because the price role names no letter spacing', () => {
    /* `overlayPrice` publishes four fields - a colour, the meta family, the body size and the
     * tabular flag (`layerContentShared.ts:83-88`) - and no `letterSpacing`, so an amount on the
     * canvas carries none. `PRODUCT_CARD.priceTracking` used to claim the meta role's 0.15 anyway,
     * which drew every exported amount a fraction of a point per digit wider than the one the
     * author saw - the same bug class the chip labels at `stickerChipParity.test.ts` had. */
    const price = overlayStyle('overlayPrice');
    expect(price).toMatch(/fontFamily: TypographyV2\.meta\.fontFamily,/);
    expect(price).toMatch(/fontSize: TypographyV2\.body\.size,/);
    expect(price).not.toContain('letterSpacing');
    expect(PRODUCT_CARD.priceTracking).toBe(0);
    expect(PRODUCT_CARD.priceFace).toBe(TypographyV2.meta.fontFamily);
    expect(PRODUCT_CARD.priceSize).toBe(TypographyV2.body.size);
    expect(PRODUCT_CARD.priceLineHeight).toBe(TypographyV2.body.lineHeight);
    // And the run that draws the pill's price takes the table's field.
    expect(deviceCards).toContain('PRODUCT_CARD.priceTracking, moneyFeatures(texts.price)');
  });

  it('asks each renderer for the feature exactly where a number is painted', () => {
    // The exported file: the feature is built once from the table's flag and handed to the paragraph at
    // each of the three shapes, and only when the string is an amount rather than the word that stands
    // in for one on a sold or taken listing.
    expect(deviceCards).toContain("name: 'tnum', value: 1");
    expect(deviceCards.match(/moneyFeatures\(texts\.price\)/g)).toHaveLength(3);
    // The published frame: the measurement and the drawing take the same setting, at all three shapes,
    // and a SOLD or UNAVAILABLE word is excluded by the same test both renderers use.
    expect(server.match(/, isAmount\)/g)).toHaveLength(3);
    expect(server.match(/\{ tabular: isAmount \}/g)).toHaveLength(3);
    expect(server).toContain('const isAmount = priceText !== \'\' && !isSold && !isDeleted;');
  });
});

describe('every surface that prints the amount of a listing prints the same money', () => {
  /* A money rule is worth nothing if each surface is free to re-derive it.
   *
   * Depop's app is built the other way round, and it is the shipped artifact that says so.
   * `com.depop.ymf` is a single class - `public final class ymf implements xmf`, constructed from a
   * `NumberFormat` and its `DecimalFormatSymbols` - created once at `com.depop.mc8.java:532-533`
   * (`public static ymf G() { return new ymf(K(), w()); }`) and then *injected*: it appears as a field
   * or a constructor parameter of some forty classes (`b74, bci, d7p, dtq, ecs, fjk, fxk, hjd, hk9, hsw,
   * iuk, j9s, jeb, kci, kpo, l74, l8r, nln, oq2, pan, sdr, shn, sks, tvc, vj9, ypo, yxt, zf4, zuk`),
   * and the screens that show money call it instead of formatting money themselves -
   * `partial_refunds/app/PartialRefundsFragment.java:131,306,367` and
   * `partial_refunds/view/RefundFixedAmountCell.java:176` all call `ymf.a(bigDecimal, currency, false)`.
   * Read out of com.depop/base.apk in the extracted tree already in this workspace; the body of that one
   * method is evidence ev_21400e9f0b5797f3943a1f8d7b831dbb434d9196e6a33397caddcd8ac5e420c6, whose third
   * argument is what decides whether a trailing “.00” is stripped. eBay keeps the currency beside the
   * amount for the same reason (`platform/ui/view/common/price/PriceState.java:88` holds
   * `currency.currencyCode`) and measures the number before it paints it (`PriceView.onDraw`,
   * evidence ev_6bd96091fa7ca8578bea2fe5004c8caf8bb26305f2b45c18372541da8ba035cb).
   *
   * Thryftverse had the rule and two surfaces deriving money for themselves. The renderer that draws a
   * sticker on a *published post* prefixed `useFormattedPrice().currencySymbol` onto
   * `snapshotPriceGbp.toFixed(0)`: a viewer's display currency on an amount the document stores in
   * pounds, with the pence thrown away - so a £3.49 listing read as £3 in the app while the published
   * frame it was previewing said £3.49. The composer's Price action printed `£${price.toFixed(2)}`: a
   * forced `.00` on a whole amount and no grouping on a large one, with a dollar glyph on a sterling
   * amount, beside a sticker that said `£85` and `£1,234.75`. Both now call `listingPriceText`, the
   * same function the composer, the exported file and the published frame use, and the money line in the
   * post's sticker carries the numeric setting every other money line in this app carries.
   */
  const posterLayer = read('../../../components/poster/PosterStickerLayer.tsx');
  const toolRail = read('../../poster/posterToolRailConfig.ts');

  it('the published post prints the money the document carries, not the money of whoever is looking', () => {
    expect(posterLayer).toContain("import { listingPriceText } from '../../../modules/thryft-media-export/src/stickerCardGeometry'");
    expect(posterLayer).toContain('listingPriceText(sticker.payload.snapshotPriceGbp)');
    expect(posterLayer).not.toMatch(/snapshotPriceGbp[^\n]*\.toFixed\(/);
    expect(posterLayer).not.toMatch(/styles\.listingPrice\}>\{currencySymbol\}/);
    expect(posterLayer).toContain("fontVariant: ['tabular-nums'] as ['tabular-nums'],");
  });

  it('the composer reads out the price the sticker it is beside actually shows', () => {
    expect(toolRail).toContain("import { listingPriceText } from '../../../modules/thryft-media-export/src/stickerCardGeometry'");
    expect(toolRail).toContain('listingPriceText(amount)');
    expect(toolRail).not.toContain('.toFixed(');
    // A glyph is a claim about money too: a dollar mark on an amount the document names in pounds.
    expect(toolRail).not.toContain('logo-usd');
    expect(toolRail).toContain("'pricetag-outline'");
  });
});

describe('a line built from named fields is drawn untracked; a role applied is applied whole', () => {
  it('the weather and music lines carry only the fields their components name', () => {
    for (const [name, source] of [['weather', weatherSrc], ['music', musicSrc]] as const) {
      expect(source, `${name} no longer sets its text through a style object this test can read`)
        .toMatch(/fontFamily: TypographyV2\.meta\.fontFamily,/);
      expect(source, `${name} now names a letter spacing the export has to follow`).not.toMatch(/letterSpacing/);
    }
    expect(WEATHER_CARD.mainTracking).toBe(0);
    expect(WEATHER_CARD.locationTracking).toBe(0);
    expect(MUSIC_CARD.textTracking).toBe(0);
    // The values above are what the drawing code is handed, not just what the table records.
    for (const field of ['WEATHER_CARD.mainTracking', 'WEATHER_CARD.locationTracking', 'MUSIC_CARD.textTracking']) {
      expect(deviceCards).toContain(field);
    }
  });

  it('where a component applies a role, the role is applied with the tracking it carries', () => {
    expect(lookSrc).toMatch(/overlayLabel/);
    expect(LOOK_CARD.textTracking).toBe(TypographyV2.meta.letterSpacing);
    expect(VOTE_CARD.optionTracking).toBe(TypographyV2.meta.letterSpacing);
    expect(QUIZ_CARD.optionTracking).toBe(TypographyV2.caption.letterSpacing);
    expect(QUESTION_CARD.promptTracking).toBe(TypographyV2.body.letterSpacing);
  });
});

describe('no sticker surface is cut by the box it was placed in', () => {
  const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');

  it('every card clips to its own rectangle, and the frame grows to that same one', () => {
    /* A published frame sizes a card to what the card carries and hands back the whole raster. The exported
     * file may only paint inside the area it clips to, so a card clipped to the authored box loses the rows
     * it grew for - and because the card and the box share a centre, what it loses is the top and the
     * bottom: the first and last lines of a wrapped prompt. Clipping to the card, widened by half the edge
     * the card strokes, is the same shape the frame drew: a stroke sits half outside the boundary it
     * outlines, and a clip at the boundary paints `Stroke.standard` at half its declared width. */
    expect(server).toContain('const growTo = (minWidth: number | null, minHeight: number): void => {');
    const clips = deviceCards.match(/clipCardArea\(canvas, \{ x, y, width: cardWidth, height: cardHeight \}/g) ?? [];
    expect(clips).toHaveLength(10);                                  // every card renderer in the module
    expect(deviceCards).not.toContain('cx - boxWidth / 2, y: cy - boxHeight / 2');
    expect(deviceChips).toContain('clipCardArea(canvas, { x, y, width: chipWidth, height: chipHeight }, 0);');
    expect(deviceChips).not.toContain('cx - boxWidth / 2, y: cy - boxHeight / 2');
    expect(deviceCards).toContain('const pad = Math.max(0, edgeWidth) / 2;');
  });
});

describe('what the poll and the countdown did not close', () => {
  it('a poll\'s tallies are drawn by the published frame and the viewer, not the composer', () => {
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    expect(server).toContain('const hasResults = votes !== null && votes.length >= options.length && votes.some((v) => v > 0);');
    // No component in the composer reads `payload.votes`, so an export of a
    // document that has tallies draws bare chips - the same picture the composer
    // shows. Where tallies belong in a draft is a product decision, recorded.
    expect(read('../../canvas/layers/VoteLayerContent.tsx')).not.toMatch(/payload\.votes/);
  });

  it('a lone option is capped and centred the same way on both surfaces', () => {
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    // This was recorded as a gap: the published frame used to give a leftover option a whole column and
    // leave it at the left edge while the composed row centred a capped chip. The frame now caps at the
    // style's own `maxWidth: '48%'` and centres a row that is not full, in the same expression the
    // export uses. The two rules are the same rule.
    expect(server).toContain('const optW = Math.min(0.48 * contentW, (contentW - gap * (cols - 1)) / cols);');
    expect(server).toContain('const px = (inThisRow === cols ? pad : pad + (contentW - rowW) / 2)');
    expect(deviceCards).toContain('const rowStart = inThisRow === columns');
    expect(deviceCards).toContain('(contentWidth - rowWidth) / 2');
    const contentWidth = 180 - VOTE_CARD.paddingX * 2; // a 540-pixel export at scale 1
    const twoColumns = (contentWidth - VOTE_CARD.optionGap) / 2;
    const capped = VOTE_CARD.optionMaxFraction * contentWidth;
    // On a full row the column split is what binds; on a leftover the cap is. Which one wins follows
    // from the same pair of numbers on both surfaces.
    expect(twoColumns).toBeLessThan(capped);
    expect(Math.min(capped, contentWidth)).toBe(capped);
    expect(capped).toBeLessThan(contentWidth);
    // What is still open is the canvas’s own wrapping: `flex: 1` over a 60-unit floor rewraps only when
    // a third of the row falls under that floor, which no geometry table can know without measuring a
    // label. Both renderers keep the published two columns, and the gap registry says so.
    expect(VOTE_CARD.optionMinWidth * 3 + VOTE_CARD.optionGap * 2 + VOTE_CARD.optionPaddingX * 2 * 3)
      .toBeGreaterThan(contentWidth);
  });

  it('both surfaces reserve the same badge for the same words', () => {
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    // Recorded as a gap: the published frame used to size the timer badge from a rough `approxTextWidth`
    // estimate plus 24 units, narrower than the badge the export drew for the same text. Both now take
    // the shape `overlayTimerBadge` actually has - `paddingX` on either side of the glyph and its gap -
    // and both measure the label in the tracking the meta role declares.
    expect(server).toContain('const badgePadX = 8 * u;');
    expect(server).toContain('const badgeInset = badgePadX + 12 * u + 2 * u;');
    expect(server).toContain('const badgeW = timerLabel ? badgeInset + timerRoom + badgePadX : 0;');
    expect(server).toContain('const timerRoom = timerLabel ? Math.max(1, roomFor(timerLabel, optSize)) : 0;');
    const reservedByTheStyle = VOTE_CARD.timerPaddingX * 2 + VOTE_CARD.timerGlyphSize + VOTE_CARD.timerGap;
    expect(reservedByTheStyle).toBe(8 * 2 + 12 + 2);
    expect(VOTE_CARD.timerLabelTracking).toBe(META_TEXT_TRACKING);
    expect(deviceCards).toContain("texts.timerLabel, contentWidth, 'left', VOTE_CARD.timerLabelTracking)");
    // The measurement method still differs - shaped text through Skia there, the sum of glyph advances
    // here, which is the conservative direction for a fit - and that stays in the gap registry.
  });
});

describe('what the listing card and the response row did not close', () => {
  it('the strip and the hotspot still draw a price in the label\u2019s tracking', () => {
    /* The prices on the photo strip and the hotspot are set in `overlayPrice` too
     * (`ProductLayerContent.tsx:58,87`), which names no letter spacing - but both runs are handed
     * the tracking of the `overlayLabel` line they sit beside, and so is the SOLD word the strip
     * paints in the price's place (`:61`). `PRODUCT_CARD.priceTracking` is the field those runs
     * should take; swapping the argument is `stickerCardRenderer.ts`'s change, and these three
     * call sites are what it touches when it lands. */
    expect(deviceCards).toContain('PRODUCT_CARD.stripTextTracking, moneyFeatures(texts.price)');
    expect(deviceCards).toContain('PRODUCT_CARD.hotspotTextTracking, moneyFeatures(texts.price)');
    expect(deviceCards).toContain("CHIP_SCRIM.text, PRODUCT_CARD.soldWord, cardWidth, 'center', undefined, PRODUCT_CARD.stripTextTracking");
    // What `overlayLabel` and `overlayPrice` actually carry - the label is tracked, the price is not.
    expect(overlayStyle('overlayLabel')).toMatch(/letterSpacing: TypographyV2\.meta\.letterSpacing/);
    expect(overlayStyle('overlayPrice')).not.toContain('letterSpacing');
    expect(PRODUCT_CARD.priceTracking).toBe(0);
    /* The published frame carries the same pair twice over: its pill price is `15 * u` where the
     * role's size is 14 (`compositionRenderer.ts:2925`), and every price run - strip, hotspot, pill,
     * the strip's SOLD word, the badge's - is set through `emitText`/`roomFor`/`fitLabel`, whose
     * default spacing is the meta tracking (`:2111`, `:2137`, `:2152`). The backend is outside this
     * module's reach; the table now publishes the numbers that close it there too. */
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    expect(server).toContain('const priceSize = 15 * u;');
    expect(server).toContain('const spacing = opts?.spacing ?? STICKER_META_TEXT_TRACKING * u;');
  });

  it('the response row is two units shorter in both renderers than the preview draws it', () => {
    /* `overlayInputAffordance` centres its children (`layerContentShared.ts:137-145`), and the send
     * ring at 18 is the tallest of them - taller than the chat glyph at 16 and the hint line's 16
     * box - so the preview's row is `paddingY * 2 + sendHintSize` = 34. Both renderers reserve
     * `paddingY * 2 + placeholderLineHeight` = 32 (`stickerCardRenderer.ts`'s `affordanceHeight`,
     * `compositionRenderer.ts`'s `affordanceDesignH`): the chrome draws two units thin and the
     * centre the contents align to sits one unit off. The reservation formula is the renderers'
     * to change; these are the numbers it balances against when it does. */
    expect(QUESTION_CARD.sendHintSize).toBe(18);
    expect(QUESTION_CARD.placeholderLineHeight).toBe(TypographyV2.meta.lineHeight);
    expect(QUESTION_CARD.glyphSize).toBe(IconGrammar.metadata);
    const previewRow = QUESTION_CARD.affordancePaddingY * 2
      + Math.max(QUESTION_CARD.sendHintSize, QUESTION_CARD.glyphSize, QUESTION_CARD.placeholderLineHeight);
    const reserved = QUESTION_CARD.affordancePaddingY * 2 + QUESTION_CARD.placeholderLineHeight;
    expect(previewRow).toBe(34);
    expect(reserved).toBe(32);
    expect(deviceCards).toContain('QUESTION_CARD.affordancePaddingY * 2 * unit + QUESTION_CARD.placeholderLineHeight * unit');
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    expect(server).toContain('const affordanceDesignH = 8 * 2 + 16;');
  });
});
