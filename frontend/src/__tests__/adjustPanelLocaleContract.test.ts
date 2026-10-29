/**
 * The image-adjustment panel in the poster and Look editors exposes twelve
 * sliders. Their names used to come from English strings inside the parameter
 * list, and the panel's own reset button and screen-reader hints were inline
 * English, so the whole panel rendered English in the twelve non-English
 * locales the app ships.
 *
 * These tests bind the panel to the locale catalogue: the control names are i18n
 * keys, the keys exist in every locale the app loads, the rendered English is
 * the same wording the panel rendered before (so nothing changed for the people
 * who already saw it), and no locale invents a placeholder the panel does not
 * pass. Nothing here renders React - the contract is read out of the sources
 * that define it, which is how the rest of the i18n coverage in this repository
 * is written.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = resolve(HERE, '../i18n/locales');
const PRESETS = resolve(HERE, '../creator/tools/effects/EffectPresets.ts');
const PANEL = resolve(HERE, '../creator/tools/effects/AdjustPanel.tsx');

const LOCALES = ['en', 'es', 'fr', 'de', 'hi', 'pt', 'ar', 'ja', 'ko', 'ru', 'tr', 'zh', 'id'];

/** Parameters whose labels the panel renders. Order is the on-screen order. */
const PARAMETER_IDS = ['exposure', 'contrast', 'highlights', 'shadows', 'temperature', 'tint', 'saturation', 'vibrance', 'fade', 'vignette', 'sharpness', 'grain'];

/** Panel-level copy the panel renders alongside the sliders. */
const PANEL_KEYS = ['reset', 'resetControl', 'resetControlHint', 'sliderHint'];

/** The exact English the panel rendered before this change. */
const ENGLISH_BASELINE: Record<string, string> = {
  exposure: 'Exposure',
  contrast: 'Contrast',
  saturation: 'Saturation',
  temperature: 'Temperature',
  tint: 'Tint',
  fade: 'Fade',
  vignette: 'Vignette',
  reset: 'Reset',
};

/** Locales whose labels must not be plain ASCII, so English cannot hide in them. */
const NON_LATIN = ['hi', 'ar', 'ja', 'ko', 'ru', 'zh'];

function readLocale(locale: string) {
  return JSON.parse(readFileSync(resolve(LOCALES_DIR, `${locale}.json`), 'utf8')) as {
    creator?: { adjust?: Record<string, string> };
  };
}

function adjustOf(locale: string) {
  const block = readLocale(locale).creator?.adjust;
  if (!block) {
    throw new Error(`${locale}.json defines no creator.adjust block`);
  }
  return block;
}

const presets = readFileSync(PRESETS, 'utf8');
const panel = readFileSync(PANEL, 'utf8');

function parameterBlock(source: string) {
  const start = source.indexOf('export const ADJUST_PARAMETERS');
  expect(start, 'ADJUST_PARAMETERS is no longer defined in EffectPresets.ts').toBeGreaterThan(-1);
  const end = source.indexOf('] as const;', start);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('adjustment parameters describe controls, not English words', () => {
  const block = parameterBlock(presets);

  it('names a locale key for every control the panel renders', () => {
    for (const id of PARAMETER_IDS) {
      expect(block, `parameter "${id}" lost its titleKey`).toContain(
        `{ id: '${id}', titleKey: 'adjust.${id}'`,
      );
    }
  });

  it('carries no label text in the parameter list any more', () => {
    expect(block).not.toMatch(/name:\s*'/);
    for (const value of Object.values(ENGLISH_BASELINE)) {
      if (value === 'Reset') continue;
      expect(block, `EffectPresets.ts still carries the literal label "${value}"`).not.toContain(
        `'${value}'`,
      );
    }
  });

  it('keeps the ranges the evaluator and the export path already agree on', () => {
    for (const id of PARAMETER_IDS) {
      const line = block.split('\n').find((entry) => entry.includes(`id: '${id}'`));
      expect(line, `parameter "${id}" is missing from the list`).toBeTruthy();
      const bidirectional = ['exposure', 'contrast', 'highlights', 'shadows', 'temperature', 'tint', 'saturation', 'vibrance'].includes(id);
      if (bidirectional) {
        expect(line).toContain('min: -1, max: 1, default: 0');
      } else {
        expect(line).toContain('min: 0, max: 1, default: 0');
      }
    }
  });

  it('states that every parameter renders through the LUT pipeline', () => {
    // Highlights, shadows and sharpness are offered now — they render through
    // the canonical colour pipeline (colorPipeline -> baked 3D LUT -> develop
    // shader), not a color matrix. The file must keep saying so.
    expect(presets).toContain('highlights');
    expect(presets).toContain('shadows');
    expect(presets).toContain('sharpness');
    expect(presets).toContain('NAMED_FILTER_RECIPES');
  });
});

describe('every adjustment control resolves in every locale', () => {
  it.each(LOCALES)('%s defines the full adjust block', (locale) => {
    const block = adjustOf(locale);
    for (const key of [...PARAMETER_IDS, ...PANEL_KEYS]) {
      const value = block[key];
      expect(typeof value, `${locale}.json: adjust.${key} is missing`).toBe('string');
      // Two characters is a legitimate label in a compact script (色温, 暗角),
      // so the floor here is "a real label", not a Latin word length.
      expect((value ?? '').trim().length, `${locale}.json: adjust.${key} is empty}`).toBeGreaterThan(1);
    }
  });

  it('gives every locale the same key set', () => {
    const reference = Object.keys(adjustOf('en')).sort().join(',');
    for (const locale of LOCALES) {
      expect(Object.keys(adjustOf(locale)).sort().join(','), `${locale}.json key set differs`).toBe(
        reference,
      );
    }
    expect(reference).toBe([...PARAMETER_IDS, ...PANEL_KEYS].sort().join(','));
  });

  it('leaves the English wording exactly as the panel rendered it before', () => {
    const block = adjustOf('en');
    for (const [key, value] of Object.entries(ENGLISH_BASELINE)) {
      expect(block[key], `adjust.${key} changed the English label`).toBe(value);
    }
  });

  it.each(NON_LATIN)('renders %s in its own script, not in carried-over English', (locale) => {
    const block = adjustOf(locale);
    for (const key of PARAMETER_IDS) {
      const value = block[key];
      expect(/[^\u0000-\u007F]/.test(value), `${locale}.json: adjust.${key} is still ASCII`).toBe(true);
    }
  });

  it('never leaves an untranslated control name identical to English outside Latin scripts', () => {
    const en = adjustOf('en');
    for (const locale of LOCALES) {
      if (locale === 'en' || NON_LATIN.includes(locale)) continue;
      const block = adjustOf(locale);
      const identical = PARAMETER_IDS.filter((key) => block[key] === en[key]);
      // Cognates are legitimate (Sättigung vs Saturation, Contraste vs Contrast)
      // but a locale where every single control name is identical to English is
      // a locale where the copy was not written.
      expect(
        identical.length,
        `${locale}.json: ${identical.length} of ${PARAMETER_IDS.length} control names are the English strings`,
      ).toBeLessThan(PARAMETER_IDS.length);
    }
  });

  it('uses only the interpolation the panel actually passes', () => {
    for (const locale of LOCALES) {
      const block = adjustOf(locale);
      for (const key of [...PARAMETER_IDS, ...PANEL_KEYS]) {
        if (key === 'sliderHint') {
          expect(block[key], `${locale}.json: adjust.sliderHint must interpolate {{label}}`).toContain(
            '{{label}}',
          );
          continue;
        }
        expect(block[key], `${locale}.json: adjust.${key} interpolates a value the panel does not pass`).not.toMatch(
          /\{\{/,
        );
      }
    }
  });
});

describe('the panel reads its copy from the catalogue', () => {
  it('uses the creator namespace', () => {
    expect(panel).toContain("useAppTranslation('creator')");
  });

  it('labels every slider from its parameter entry', () => {
    expect(panel).toContain('t(param.titleKey)');
    expect(panel).not.toContain('label={param.name}');
  });

  it('holds no inline English accessibility copy', () => {
    expect(panel).not.toMatch(/accessibilityLabel="/);
    expect(panel).not.toMatch(/accessibilityHint="/);
    expect(panel).not.toMatch(/accessibilityHint="Adjusts/);
  });

  it('resolves the reset control and its hint from the catalogue too', () => {
    expect(panel).toContain("t('adjust.resetControl')");
    expect(panel).toContain("t('adjust.resetControlHint')");
    expect(panel).toContain("t('adjust.reset')");
    expect(panel).toContain("t('adjust.sliderHint'");
  });

  it('does not add keys nothing renders', () => {
    const defined = Object.keys(adjustOf('en'));
    const unused = defined.filter(
      (key) => !panel.includes(`adjust.${key}`) && !presets.includes(`adjust.${key}`),
    );
    expect(unused, `keys defined but never referenced: ${unused.join(', ')}`).toEqual([]);
  });
});
