/**
 * Text face parity contract.
 *
 * Three files used to decide what a person could set text in, and none of them
 * agreed with the renderer:
 *   - `creator/tools/text/FontRegistry.ts` offered ten "fonts" that resolved to
 *     five typefaces, two of them the same file at two sizes.
 *   - `components/poster/text/fontRegistry.ts` offered six system faces Android
 *     does not have, plus a "Mono" option wired to Inter regular.
 *   - `modules/thryft-media-export/src/textFonts.ts` — the list the export
 *     renderer reads, and throws against — had never heard of four faces the
 *     poster editor was already offering.
 *
 * This test holds one rule: what a picker offers, what a document stores, and
 * what the exporter draws are the same set of faces, and every one of them is a
 * file this app actually ships.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { TEXT_FACES, TEXT_FACE_WEIGHTS, textFaceForWeight } from '../../modules/thryft-media-export/src/textFaces';
import { TEXT_FONT_MODULES } from '../../modules/thryft-media-export/src/textFonts';
import { TEXT_STYLES, authorTextTypography, resolveTextTypography } from '../../modules/thryft-media-export/src/textTypography';
import { CURATED_FONTS, FONT_CATEGORIES, fontChoices, treatmentChoices } from '../creator/tools/text/FontRegistry';
import { TEXT_STYLE_PRESETS } from '../creator/tools/text/textStylePresets';
import { FONT_MAP, FONT_OPTIONS } from '../components/poster/text/fontRegistry';

const here = dirname(fileURLToPath(import.meta.url));
const frontendRoot = resolve(here, '..', '..');
const textFontsSource = readFileSync(
  resolve(frontendRoot, 'modules', 'thryft-media-export', 'src', 'textFonts.ts'),
  'utf8',
);

/** Every style id people's documents may already name. Renaming one is a break. */
const STORED_STYLE_IDS = [
  'clean', 'compact', 'headline', 'squeeze', 'poster', 'editorial', 'deco', 'bubble', 'handwritten', 'signature',
];

describe('the face catalog is the single source of what is renderable', () => {
  it('lists each typeface once, and every weight belongs to exactly one face', () => {
    const roots = TEXT_FACES.map((face) => face.root);
    expect(new Set(roots).size).toBe(roots.length);
    expect(new Set(roots).size).toBe(TEXT_FACES.length);

    const weights = TEXT_FACE_WEIGHTS;
    expect(new Set(weights).size).toBe(weights.length);
    for (const face of TEXT_FACES) {
      expect(face.weights.length).toBeGreaterThan(0);
      for (const weight of face.weights) {
        expect(weight.startsWith(`${face.root}_`)).toBe(true);
        expect(textFaceForWeight(weight)?.id).toBe(face.id);
      }
    }
  });

  it('has no face the exporter cannot draw and no font file no face claims', () => {
    const declared = new Set(TEXT_FACE_WEIGHTS);
    const exportable = new Set(Object.keys(TEXT_FONT_MODULES));
    const missingFromExport = [...declared].filter((weight) => !exportable.has(weight));
    const undeclaredInExport = [...exportable].filter((weight) => !declared.has(weight));
    expect(missingFromExport).toEqual([]);
    expect(undeclaredInExport).toEqual([]);
  });

  it('points at real font files in the installed packages', () => {
    const required = [...textFontsSource.matchAll(/require\('@expo-google-fonts\/([^']+)'\)/g)].map((match) => match[1]);
    expect(required.length).toBe(Object.keys(TEXT_FONT_MODULES).length);
    for (const packagedPath of required) {
      expect(existsSync(join(frontendRoot, 'node_modules', '@expo-google-fonts', packagedPath)),
        `the app offers a face whose file is not installed: ${packagedPath}`).toBe(true);
    }
  });
});

describe('the creator font rail', () => {
  it('offers one entry per distinct typeface', () => {
    const offered = fontChoices();
    const faces = offered.map((font) => font.faceId);
    expect(new Set(faces).size).toBe(faces.length);
    // A face is offered at most once; weight is the editor's bold control, not a second font.
    expect(offered.length).toBe(faces.length);
    expect(offered.every((font) => font.kind === 'face')).toBe(true);
    const types = offered.map((font) => font.family);
    expect(new Set(types).size).toBe(types.length);
  });

  it('never offers a treatment as a font, and only applies treatments to offered faces', () => {
    const treatments = treatmentChoices();
    expect(treatments.map((font) => font.id).sort()).toEqual(['compact', 'squeeze']);
    expect(treatments.every((font) => font.kind === 'treatment')).toBe(true);
    const offeredFaces = new Set(fontChoices().map((font) => font.faceId));
    for (const treatment of treatments) {
      expect(offeredFaces.has(treatment.faceId),
        `${treatment.id} treats a face that is not offered`).toBe(true);
    }
  });

  it('resolves every offered style to a face the export renderer can draw', () => {
    for (const font of CURATED_FONTS) {
      expect(TEXT_FONT_MODULES[font.family], `${font.id} resolves to ${font.family}, which cannot be rendered`).toBeDefined();
      expect(textFaceForWeight(font.family)?.id).toBe(font.faceId);
      expect(FONT_CATEGORIES).toContain(font.category);
    }
  });

  /**
   * The one rule that makes the two paragraphs above a product guarantee rather
   * than a catalogue audit: the id a person taps on the rail is run through the
   * same resolver the canvas and the exporter run. A rail entry, the preset it
   * writes into the document, and the resolved face must name one face and one
   * line height, or the edited text and the published text are different type.
   * This case came from `creator/core/projectStore/textTypography.test.ts`, where
   * it was the record layer importing the feature that authors the catalogue.
   */
  it('resolves the rail entry, the preset it writes and the renderer to the same face and line height', () => {
    for (const font of CURATED_FONTS) {
      const preset = TEXT_STYLE_PRESETS.find((p) => p.id === font.id)!;
      const resolved = resolveTextTypography(authorTextTypography({ textStyle: font.id }), 360);
      expect(font.family, `${font.id} names a face the resolver does not select`).toBe(resolved.fontId);
      expect(preset.fontFamily, `${preset.id} writes a different face than the rail offers`).toBe(resolved.fontId);
      expect(font.lineHeightMultiplier, `${font.id} promises a line height the resolver does not apply`).toBe(resolved.lineHeight);
    }
  });

  it('promises no weight or italic the installed face does not have', () => {
    for (const font of CURATED_FONTS) {
      const face = TEXT_FACES.find((entry) => entry.id === font.faceId)!;
      const bundled = face.weights.map((weight) => Number(weight.match(/_(\d{3})/)![1]));
      for (const weight of font.weights) {
        expect(bundled, `${font.id} offers weight ${weight} of ${face.typeface}`).toContain(weight);
      }
      expect(font.italicAvailable).toBe(face.weights.some((weight) => weight.endsWith('_Italic')));
    }
  });

  it('reaches the faces the poster editor was already offering', () => {
    const offered = new Set(fontChoices().map((font) => textFaceForWeight(font.family)?.typeface));
    for (const typeface of ['Pacifico', 'Lobster', 'Dancing Script']) {
      expect([...offered], `${typeface} is bundled but not offered in the creator`).toContain(typeface);
    }
    expect(FONT_OPTIONS.some((option) => option.typeface === 'Press Start 2P')).toBe(true);
    expect(TEXT_FONT_MODULES.PressStart2P_400Regular, 'the poster offers a pixel face the exporter cannot draw').toBeDefined();
  });
});

describe('the poster text overlay picker', () => {
  it('offers no face Android cannot draw and no property the face does not have', () => {
    const absentPlatformFaces = ['impact', 'georgia', 'times', 'helvetica', 'courier', 'system'];
    for (const key of absentPlatformFaces) {
      expect(FONT_MAP, `FONT_MAP still maps ${key}, a face Android does not have`).not.toHaveProperty(key);
      expect(FONT_OPTIONS.some((option) => option.key === key)).toBe(false);
    }
    for (const option of FONT_OPTIONS) {
      expect(option.label.toLowerCase(), `${option.key} is labelled ${option.label}`).not.toContain('mono');
      expect(option.label.toLowerCase()).not.toContain('system');
    }
  });

  it('maps every option to a weight the export renderer can draw', () => {
    const typefaces = new Set(TEXT_FACES.map((face) => face.typeface));
    const seenWeights = new Set<string>();
    for (const option of FONT_OPTIONS) {
      const family = FONT_MAP[option.key as keyof typeof FONT_MAP];
      expect(family, `${option.key} has no mapped face`).toBeDefined();
      expect(TEXT_FONT_MODULES[family], `${option.key} maps to ${family}, which cannot be rendered`).toBeDefined();
      expect(seenWeights.has(family), `${option.key} duplicates the weight another option already offers`).toBe(false);
      seenWeights.add(family);
      const face = textFaceForWeight(family);
      expect(face, `${family} is not a face in the catalog`).toBeDefined();
      expect(option.typeface).toBe(face!.typeface);
      expect(typefaces.has(option.typeface)).toBe(true);
    }
  });
});

describe('stored documents keep resolving', () => {
  it("keeps every text style id a person's document may already name", () => {
    expect(Object.keys(TEXT_STYLES).sort()).toEqual([...STORED_STYLE_IDS].sort());
  });

  it('resolves every stored style to a shipped face at a plausible size', () => {
    for (const [id, style] of Object.entries(TEXT_STYLES)) {
      expect(TEXT_FONT_MODULES[style.fontId], `stored style ${id} cannot be exported`).toBeDefined();
      expect(style.size).toBeGreaterThanOrEqual(11);
      expect(style.size).toBeLessThanOrEqual(28);
      expect(style.lineHeight).toBeGreaterThanOrEqual(1.1);
      expect(style.lineHeight).toBeLessThanOrEqual(1.45);
      expect(Math.abs(style.spacing)).toBeLessThanOrEqual(1.5);
    }
  });
});
