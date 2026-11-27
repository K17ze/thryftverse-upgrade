/**
 * stickerChipParity — the pills the exporter draws are the pills the composer
 * draws.
 *
 * `modules/thryft-media-export` is a Nitrogen module and cannot import
 * `src/theme`, so the exporter keeps its own copy of the numbers. That is only
 * safe while the two copies agree, which is what this file enforces — the same
 * way `textFaceParityContract.test.ts` enforces that the exporter can only ask
 * for faces the app actually bundles.
 *
 * Every assertion names the file the number comes from. If a designer moves a
 * sticker's padding, changes which glyph a sticker uses, or re-tints the scrim
 * in one theme, this test fails and the export has to change in the same
 * commit, instead of the saved frame quietly disagreeing with the composed one.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// `stickerChipGeometry` is deliberately free of Skia: the export gate asks it
// what a sticker needs without loading a rendering surface. This file tests the
// numbers, so it must not need one either.
import {
  CHIP_GEOMETRY, CHIP_ROW, CHIP_SCRIM, HASHTAG_CHIP, LOCATION_CHIP, TIME_CHIP, LINK_CHIP,
  hashtagChipText, locationChipText, timeChipText, linkChipText, linkChipHost,
} from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { ICON_FONT_MODULES, STICKER_GLYPH_FACE, STICKER_GLYPH_NAMES, STICKER_GLYPH_CODEPOINTS, stickerGlyphCharacter } from '../../../../modules/thryft-media-export/src/stickerGlyphs';
import { TEXT_FONT_MODULES } from '../../../../modules/thryft-media-export/src/textFonts';
import { Space, Radius, IconGrammar } from '../../../theme/designTokens';
import { getIconName } from '../../../theme/iconTokens';
import { TypographyV2 } from '../../../theme/typography.v2';

const read = (relative: string) => readFileSync(
  fileURLToPath(new URL(relative, import.meta.url)),
  'utf8',
);

const hashtag = read('../../canvas/layers/HashtagLayerContent.tsx');
const location = read('../../canvas/layers/LocationLayerContent.tsx');
const time = read('../../canvas/layers/TimeLayerContent.tsx');
const link = read('../../canvas/layers/LinkLayerContent.tsx');
const palette = read('../../../theme/coreTokens.generated.ts');
const glyphSource = read('../../../../modules/thryft-media-export/src/stickerGlyphs.ts');
const deviceChips = read('../../../../modules/thryft-media-export/src/stickerChipRenderer.ts');

function minWidthOf(source: string): number {
  const declared = source.match(/minWidth:\s*(\d+)/)?.[1];
  if (!declared) throw new Error('the sticker component no longer declares a floor width');
  return Number(declared);
}

describe('every sticker pill shares the inset and label the composer applies', () => {
  for (const [name, source] of [['hashtag', hashtag], ['location', location], ['time', time], ['link', link]] as const) {
    it(`${name} uses the corner, the gap and the label role the component applies`, () => {
      expect(source).toMatch(/borderRadius: Radius\.md/);
      expect(source).toMatch(/gap: Space\.sm/);
      expect(source).toMatch(/fontFamily: TypographyV2\.meta\.fontFamily/);
      expect(source).toMatch(/fontSize: TypographyV2\.caption\.size/);
    });
  }

  it('the three narrow pills share the inset they share, and the link pill keeps the wider one it declares', () => {
    // `HashtagLayerContent.tsx:15-16`, `LocationLayerContent.tsx:19-20` and
    // `TimeLayerContent.tsx:25-26` all write `Space.smMd` / `Space.sm`;
    // `LinkLayerContent.tsx:16-17` writes `Space.md` / `Space.smMd`. The inset
    // belongs to the kind, so the export carries it per kind.
    for (const source of [hashtag, location, time]) {
      expect(source).toMatch(/paddingHorizontal: Space\.smMd/);
      expect(source).toMatch(/paddingVertical: Space\.sm/);
    }
    expect(link).toMatch(/paddingHorizontal: Space\.md/);
    expect(link).toMatch(/paddingVertical: Space\.smMd/);

    expect(CHIP_GEOMETRY.paddingX).toBe(Space.smMd);
    expect(CHIP_GEOMETRY.paddingY).toBe(Space.sm);
    expect(HASHTAG_CHIP.paddingX).toBe(Space.smMd);
    expect(LOCATION_CHIP.paddingX).toBe(Space.smMd);
    expect(TIME_CHIP.paddingX).toBe(Space.smMd);
    expect(LINK_CHIP.paddingX).toBe(Space.md);
    expect(LINK_CHIP.paddingY).toBe(Space.smMd);
    expect(CHIP_ROW.gap).toBe(Space.sm);
  });

  it('each pill keeps the floor width its own component sets', () => {
    expect(HASHTAG_CHIP.minWidth).toBe(minWidthOf(hashtag));
    expect(LOCATION_CHIP.minWidth).toBe(minWidthOf(location));
    expect(TIME_CHIP.minWidth).toBe(minWidthOf(time));
    expect(LINK_CHIP.minWidth).toBe(minWidthOf(link));
  });

  it('the label is set the way the meta role resolves it at the size the components ask for', () => {
    expect(CHIP_GEOMETRY.fontSize).toBe(TypographyV2.caption.size);
    expect(CHIP_GEOMETRY.lineHeight).toBe(TypographyV2.meta.lineHeight);
    expect(TypographyV2.meta.weight).toBe('500');
    expect(CHIP_GEOMETRY.fontId).toContain('_500Medium');
    expect(TEXT_FONT_MODULES[CHIP_GEOMETRY.fontId]).toBeTypeOf('function');
  });

  /* What those two fields are *not* a licence for is the rest of the role. Each of the four pill
   * components writes `fontFamily` and `fontSize` onto a plain style object and hands it to `Text`;
   * none of them writes a letter spacing, and React Native carries the property as `Float.NaN` until a
   * style names one (`TextAttributeProps.kt:81`) and installs a tracking span only for a number
   * (`TextLayoutManager.kt:292-294`). The labels are therefore drawn with no tracking - which is a
   * geometry fact, not a cosmetic one: a hashtag 34 characters long was 5.1px wider than the one the
   * author saw, and a pill is sized from the words inside it. The same distinction is what the shipped
   * apps draw: Coinbase's copy of the library declares the prop's default as `0.0f`, and Snapchat's
   * caption renderer writes the tracking its style carries only when it differs from what the view
   * already has (`CaptionCarouselTextView.a`, read out of `snapchat-base.apk`). */
  it('a pill label carries no tracking none of the four components names', () => {
    for (const [name, source] of [['hashtag', hashtag], ['location', location], ['time', time], ['link', link]] as const) {
      expect(source, `${name} no longer sets its label through a style object this test can read`)
        .toMatch(/style=\{\{\s*fontFamily: TypographyV2\.meta\.fontFamily,/);
      expect(source, `${name} now names a letter spacing the export has to follow`).not.toMatch(/letterSpacing/);
      expect(source, `${name} now names a line height the export has to follow`).not.toMatch(/lineHeight:/);
    }
    // The meta role's own tracking belongs to the role. Where a component applies the role - the look
    // caption at `LookLayerContent.tsx:17`, a poll's options - `stickerCardGeometry.ts` names it, and
    // `stickerCardParity.test.ts` checks those. Here the value is the one no style asked for.
    expect(CHIP_GEOMETRY.letterSpacing).toBe(0);
    for (const chip of [HASHTAG_CHIP, LOCATION_CHIP, TIME_CHIP, LINK_CHIP]) {
      expect(chip.letterSpacing).toBe(0);
    }
  });

  it('a glyph in a pill is the size the icon grammar publishes for a metadata row', () => {
    for (const source of [location, time]) expect(source).toMatch(/size=\{IconGrammar\.metadata\}/);
    expect(CHIP_ROW.glyphSize).toBe(IconGrammar.metadata);
  });
});

describe('the icon half of a pill comes from the icon set the interface uses', () => {
  it('exports the Ionicons glyphs resolved by the component concepts', () => {
    expect(location).toContain('concept="location"');
    expect(time).toContain('concept="clock"');
    expect(link).toContain('concept="link"');
    expect(STICKER_GLYPH_NAMES.location).toBe(getIconName('location'));
    expect(STICKER_GLYPH_NAMES.time).toBe(getIconName('clock'));
    expect(STICKER_GLYPH_NAMES.link).toBe(getIconName('link'));
    expect(LOCATION_CHIP.glyph).toBe(STICKER_GLYPH_NAMES.location);
    expect(TIME_CHIP.glyph).toBe(STICKER_GLYPH_NAMES.time);
    expect(LINK_CHIP.glyph).toBe(STICKER_GLYPH_NAMES.link);
  });

  it('the font file is the same one the interface imports for its own icon component', () => {
    const ioniconsEntry = resolve(dirname(fileURLToPath(new URL('../../../../node_modules/@expo/vector-icons/build/Ionicons.js', import.meta.url))), '.');
    const imported = readFileSync(fileURLToPath(new URL('../../../../node_modules/@expo/vector-icons/build/Ionicons.js', import.meta.url)), 'utf8');
    const fontSpecifier = imported.match(/from\s+'(\.[^']*\.ttf)'/)?.[1];
    if (!fontSpecifier) throw new Error('the icon component no longer imports a font file the way this export expects');
    const resolved = resolve(ioniconsEntry, fontSpecifier);
    expect(existsSync(resolved)).toBe(true);
    expect(glyphSource).toContain(`@expo/vector-icons/build/${fontSpecifier.replace(/^\.\//, '')}`);
    expect(ICON_FONT_MODULES[STICKER_GLYPH_FACE]).toBeTypeOf('function');
  });

  it('a glyph resolves through the installed name table, and a missing name resolves to nothing', () => {
    const glyphMap = JSON.parse(read('../../../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json'));
    for (const name of Object.values(STICKER_GLYPH_NAMES)) {
      expect(STICKER_GLYPH_CODEPOINTS[name]).toBe(glyphMap[name]);
      expect(stickerGlyphCharacter(name)).toBe(String.fromCodePoint(glyphMap[name]));
    }
    expect(Object.keys(STICKER_GLYPH_CODEPOINTS).every((name) => glyphMap[name] === STICKER_GLYPH_CODEPOINTS[name])).toBe(true);
    expect(stickerGlyphCharacter('')).toBeNull();
    expect(stickerGlyphCharacter('not-a-glyph')).toBeNull();
  });

  it('the scrim these pills use is published identically in every theme, which is why the export may copy it', () => {
    const scrims = [...palette.matchAll(/mediaOverlayScrim:\s*'([^']+)'/g)].map((m) => m[1]);
    const texts = [...palette.matchAll(/scrimTextPrimary:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(scrims.length).toBeGreaterThan(1);
    expect(texts.length).toBeGreaterThan(1);
    expect(new Set(scrims).size).toBe(1);
    expect(new Set(texts).size).toBe(1);
    expect(CHIP_SCRIM.background).toBe(scrims[0]);
    expect(CHIP_SCRIM.text).toBe(texts[0]);
    // The location pill reads these from the theme; the time pill falls back to
    // the same two values, so a saved frame carries what the person saw.
    expect(location).toMatch(/backgroundColor:\s*colors\.mediaOverlayScrim/);
    expect(location).toMatch(/color=\{colors\.scrimTextPrimary\}/);
    expect(TIME_CHIP.backgroundFallback).toBe(CHIP_SCRIM.background);
    expect(TIME_CHIP.textFallback).toBe(CHIP_SCRIM.text);
  });
});

describe('a pill with nothing written on it is not drawn', () => {
  it('the mark and the text are read from the payload, and an empty one is refused', () => {
    expect(hashtagChipText({ tag: 'trailjacket' })).toBe('#trailjacket');
    expect(hashtagChipText({ tag: '  vintage  ' })).toBe('#vintage');
    expect(hashtagChipText({ tag: '' })).toBeNull();
    expect(hashtagChipText({})).toBeNull();
    expect(locationChipText({ placeName: ' Kyoto ' })).toBe('Kyoto');
    expect(locationChipText({ placeName: '' })).toBeNull();
    expect(locationChipText({})).toBeNull();
    expect(linkChipText({ ctaText: ' Shop the jacket ' })).toBe('Shop the jacket');
    // `ctaText` may legitimately be empty under `composition/layers.ts:311`.
    expect(linkChipText({ ctaText: '' })).toBeNull();
    expect(linkChipText({})).toBeNull();
    expect(timeChipText({ displayTime: 'not-a-time' })).toBeNull();
    expect(timeChipText({ displayTime: '' })).toBeNull();
    expect(timeChipText({})).toBeNull();
    const fixed = new Date('2026-10-18T15:04:00.000Z');
    expect(timeChipText({ displayTime: fixed.toISOString(), format: 'date' }))
      .toBe(fixed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
  });
});

/* The link pill is two lines in the composer: the call to action, and under it the hostname the
 * URL resolves to, drawn in the meta family at the meta size and dimmed (`LinkLayerContent.tsx:38-47`).
 * `drawLinkLayer` and the published renderer still paint it one line high — the destination a reader
 * needs most is the line they do not draw. `LINK_CHIP` now carries the second line's numbers and
 * `linkChipHost` carries the read, so this describe pins the geometry the renderer closes the gap
 * with, and the gap itself: the last test here fails on purpose the day either side moves. */
describe('the link pill names the destination its call to action points at', () => {
  it('the hostname is resolved the way the component resolves it', () => {
    // `LinkLayerContent.tsx:19-26` — the same read, kept on the export side so
    // the pill cannot resolve a host the composer would have hidden.
    expect(link).toMatch(/new URL\(payload\.url\)\.hostname \|\| null/);
    expect(linkChipHost({ url: 'https://www.thryft.shop/products/co-ord-set?utm_source=story' }))
      .toBe('www.thryft.shop');
    expect(linkChipHost({ url: 'https://example.com:8080/x' })).toBe('example.com');
    expect(linkChipHost({ url: 'not a url' })).toBeNull();
    expect(linkChipHost({ url: '' })).toBeNull();
    expect(linkChipHost({ url: 42 })).toBeNull();
    expect(linkChipHost({})).toBeNull();
  });

  it('the line draws with the numbers the component writes', () => {
    // The host style (`LinkLayerContent.tsx:43`) is built the way every label
    // on these pills is — named fields on a plain object — so the same "no
    // tracking rides along" rule applies to it that applies to the label above.
    expect(link).toMatch(/fontFamily: TypographyV2\.meta\.fontFamily, fontSize: TypographyV2\.meta\.size, color: payload\.textColor, opacity: 0\.72/);
    expect(LINK_CHIP.hostSize).toBe(TypographyV2.meta.size);
    expect(LINK_CHIP.hostLineHeight).toBe(TypographyV2.meta.lineHeight);
    expect(LINK_CHIP.hostOpacity).toBe(0.72);
    expect(LINK_CHIP.hostTracking).toBe(0);
    // The column the two lines sit in (`:38`) carries no `gap`, so the host
    // packs directly under the call to action.
    expect(link).toMatch(/<View style=\{\{ flexShrink: 1 \}\}>/);
    expect(link).not.toMatch(/flexShrink: 1,\s*gap/);
    expect(LINK_CHIP.hostGap).toBe(0);
    // And the a11y label already announces the pair the canvas composes —
    // the words the drawn pill is missing.
    expect(link).toMatch(/[\[]\s*t\('layers\.linkName'\),\s*cta,\s*host\s*\]/);
  });

  it('both renderers still paint the pill one line high — pinned until they close the gap', () => {
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    // One text line, one line box, on the device side…
    expect(deviceChips).toContain('paddingY * 2 + lineBox');
    expect(deviceChips).not.toContain('linkChipHost');
    // …and a single `centeredRow` for the kind on the published side.
    expect(server.match(/centeredRow\('link'/g) ?? []).toHaveLength(1);
    expect(server).not.toContain('hostname');
  });
});
