/**
 * stickerChipParity — the hashtag pill the exporter draws is the pill the
 * composer draws.
 *
 * `modules/thryft-media-export` is a Nitrogen module and cannot import
 * `src/theme`, so the exporter keeps its own copy of the numbers. That is only
 * safe while the two copies agree, which is what this file enforces — the same
 * way `textFaceParityContract.test.ts` enforces that the exporter can only ask
 * for faces the app actually bundles.
 *
 * Every assertion names the file the number comes from. If a designer moves a
 * sticker's padding in the composer, this test fails and the export changes in
 * the same commit, instead of the saved frame disagreeing with the composed one.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// `stickerChipGeometry` is deliberately free of Skia: the export gate asks it
// what a sticker needs without loading a rendering surface. This file tests the
// numbers, so it must not need one either.
import { HASHTAG_CHIP, hashtagChipText } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { TEXT_FONT_MODULES } from '../../../../modules/thryft-media-export/src/textFonts';
import { Space, Radius } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';

const composer = readFileSync(
  fileURLToPath(new URL('../../studio/layers/HashtagLayerContent.tsx', import.meta.url)),
  'utf8',
);

describe('the hashtag pill agrees with the composer that draws it', () => {
  it('uses the spacing and corner the sticker component applies', () => {
    expect(composer).toMatch(/paddingHorizontal: Space\.smMd/);
    expect(composer).toMatch(/paddingVertical: Space\.sm/);
    expect(composer).toMatch(/borderRadius: Radius\.md/);
    expect(HASHTAG_CHIP.paddingX).toBe(Space.smMd);
    expect(HASHTAG_CHIP.paddingY).toBe(Space.sm);
    expect(HASHTAG_CHIP.radius).toBe(Radius.md);
  });

  it('keeps the floor width the component sets on the pill', () => {
    const declared = composer.match(/minWidth:\s*(\d+)/)?.[1];
    expect(declared).toBeDefined();
    expect(HASHTAG_CHIP.minWidth).toBe(Number(declared));
  });

  it('sets the label the way the meta role resolves it at the size the component asks for', () => {
    expect(composer).toMatch(/fontFamily: TypographyV2\.meta\.fontFamily/);
    expect(composer).toMatch(/fontSize: TypographyV2\.caption\.size/);
    expect(HASHTAG_CHIP.fontSize).toBe(TypographyV2.caption.size);
    expect(HASHTAG_CHIP.lineHeight).toBe(TypographyV2.meta.lineHeight);
    expect(HASHTAG_CHIP.letterSpacing).toBe(TypographyV2.meta.letterSpacing);
  });

  it('asks for a face the export can load, in the weight the meta role names', () => {
    expect(TypographyV2.meta.weight).toBe('500');
    expect(HASHTAG_CHIP.fontId).toContain('_500Medium');
    expect(TEXT_FONT_MODULES[HASHTAG_CHIP.fontId]).toBeTypeOf('function');
  });

  it('draws the mark and the tag, and refuses to draw a pill with nothing on it', () => {
    expect(hashtagChipText({ tag: 'trailjacket' })).toBe('#trailjacket');
    expect(hashtagChipText({ tag: '  vintage  ' })).toBe('#vintage');
    expect(hashtagChipText({ tag: '' })).toBeNull();
    expect(hashtagChipText({ tag: '   ' })).toBeNull();
    expect(hashtagChipText({})).toBeNull();
    expect(hashtagChipText({ tag: 42 })).toBeNull();
  });
});
