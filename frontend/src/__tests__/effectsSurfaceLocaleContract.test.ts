/**
 * effectsSurfaceLocaleContract.test.ts
 *
 * The effects surface is one product surface reached from two editors: the
 * poster's effects sheet (creator/poster/sheetStack/EffectsSheets.tsx) and the
 * Look composer's effects panel (creator/creator/look/composer/LookBottomSurfaces.tsx),
 * sharing the filter rail (EffectPreviewRail), the filter thumbnails
 * (EffectPreviewThumb) and the auto-adjust control (AutoAdjustButton).
 *
 * Until now the sliders in that surface were translated while the surface
 * around them was not: the panel title, the close hints, the "Style effects"
 * entry, the filter rail's own labels, the per-preset preview labels, the
 * intensity control and the auto-adjust chip were English literals, so a reader
 * in any of the twelve other locales got a half-translated panel - which is
 * worse for comprehension than either language on its own.
 *
 * This test is what enforces the binding. The repository types translation
 * namespaces as Record<string, string> (i18n/locales/index.ts), so `t()`
 * accepts any key and the compiler catches none of this.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const read = (...parts: string[]) => readFileSync(resolve(here, ...parts), 'utf8');
const localePath = (locale: string) => read('..', 'i18n', 'locales', `${locale}.json`);

const LOCALES = ['en', 'es', 'fr', 'de', 'hi', 'pt', 'ar', 'ja', 'ko', 'ru', 'tr', 'zh', 'id'];
const NON_LATIN = ['hi', 'ar', 'ja', 'ko', 'ru', 'zh'];

const SURFACE_FILES = [
  ['..', 'creator', 'poster', 'sheetStack', 'EffectsSheets.tsx'],
  ['..', 'creator', 'look', 'composer', 'LookBottomSurfaces.tsx'],
  ['..', 'creator', 'tools', 'effects', 'EffectPreviewRail.tsx'],
  ['..', 'creator', 'tools', 'effects', 'EffectPreviewThumb.tsx'],
  ['..', 'creator', 'tools', 'effects', 'AutoAdjustButton.tsx'],
  ['..', 'creator', 'tools', 'effects', 'LutImportRow.tsx'],
  ['..', 'creator', 'tools', 'effects', 'ToneCurveEditor.tsx'],
] as const;

/**
 * The English values the surface rendered as literals before this change.
 * Asserting them keeps a localisation pass from silently rewording the product.
 */
const ENGLISH_BASELINE: Record<string, string> = {
  title: 'Effects',
  closeHint: 'Closes the effects panel',
  doneHint: 'Close effects panel',
  styleEntry: 'Style effects',
  styleEntryHint: 'Browse photo effects',
  rail: 'Filter presets',
  railHint:
    'Swipe horizontally to browse filters. Press and hold to compare with original.',
  intensity: 'Filter intensity',
  intensityHint: 'Adjusts the filter strength',
  none: 'No filter',
  noneHint: 'Removes any applied filter',
  thumbLabel: '{{name}} filter preview',
  thumbHint: 'Applies the {{name}} filter to your photo',
  auto: 'Auto',
  applied: 'Applied',
  autoLabel: 'Auto color correction',
  autoRemoveHint: 'Remove auto color correction',
  autoApplyHint: 'Apply one-tap color correction',
  empty: 'Select a photo',
};

type LocaleTree = { [key: string]: string | LocaleTree };

const parseLocale = (locale: string) => JSON.parse(localePath(locale)) as {
  creator: { effects: LocaleTree & { done: string }; crop: { done: string } };
};

function stringLeaves(tree: LocaleTree, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[prefix + key, value]] : stringLeaves(value, prefix + key + '.'));
}

const effectsOf = (locale: string) => Object.fromEntries(stringLeaves(parseLocale(locale).creator.effects));

const parsed = new Map(LOCALES.map((locale) => [locale, effectsOf(locale)]));

describe('effects surface locale contract', () => {
  it('defines an effects block in every locale this app ships', () => {
    for (const locale of LOCALES) {
      expect(parsed.get(locale), `creator.effects for ${locale}`).toBeTruthy();
    }
  });

  it('defines the same set of keys in every locale', () => {
    const reference = Object.keys(parsed.get('en')!).sort().join('|');
    expect(reference.split('|').length).toBeGreaterThanOrEqual(20);
    for (const locale of LOCALES) {
      expect(Object.keys(parsed.get(locale)!).sort().join('|'), locale).toBe(reference);
    }
  });

  it('gives every key a real value in every locale', () => {
    for (const locale of LOCALES) {
      const effects = parsed.get(locale)!;
      for (const key of Object.keys(effects)) {
        expect(typeof effects[key], `${locale}: effects.${key} must be a string`).toBe('string');
        expect(effects[key].trim(), `${locale}: effects.${key} is blank`).not.toBe('');
        expect(effects[key].trim()).not.toBe(key);
      }
    }
  });

  it('keeps the English wording identical to the strings the surface rendered before', () => {
    const effects = parsed.get('en')!;
    for (const [key, value] of Object.entries(ENGLISH_BASELINE)) {
      expect(effects[key], `en: effects.${key} was reworded`).toBe(value);
    }
  });

  it('does not carry the English wording into locales that use another script', () => {
    for (const locale of NON_LATIN) {
      const effects = parsed.get(locale)!;
      const carried = Object.keys(ENGLISH_BASELINE).filter(
        (key) => effects[key] === ENGLISH_BASELINE[key],
      );
      // Two-letter CJK labels and short forms legitimately differ; a locale
      // that kept *every* English string would be untranslated copy.
      expect(carried.length, `${locale}: kept ${carried.length} English strings: ${carried.join(', ')}`)
        .toBeLessThan(Object.keys(ENGLISH_BASELINE).length);
    }
  });

  it('renders labels in the script each locale is written in', () => {
    for (const locale of NON_LATIN) {
      const effects = parsed.get(locale)!;
      const nonAscii = Object.keys(effects).filter((key) => /[^\x00-\x7F]/.test(effects[key]));
      expect(
        nonAscii.length,
        `${locale}: only ${nonAscii.length} of ${Object.keys(effects).length} labels are non-ASCII`,
      ).toBeGreaterThanOrEqual(Math.ceil(Object.keys(effects).length * 0.6));
    }
  });

  it('keeps the same interpolation variables as the source locale for every leaf', () => {
    const variables = (message: string) => [...message.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(([, name]) => name).sort();
    const reference = effectsOf('en');
    for (const locale of LOCALES) {
      const effects = parsed.get(locale)!;
      for (const [key, message] of Object.entries(reference)) {
        expect(variables(effects[key]), `${locale} effects.${key}`).toEqual(variables(message));
      }
    }
    expect(variables(reference['curves.pointValue'])).toEqual(['input', 'output']);
  });

  it('reuses the word this repository already ships for Done instead of inventing one', () => {
    for (const locale of LOCALES) {
      const { creator } = parseLocale(locale);
      expect(creator.effects.done, `${locale}: effects.done is not the shared Done wording`)
        .toBe(creator.crop.done);
      expect(creator.effects.done.trim().length).toBeGreaterThan(1);
    }
  });

  it('reads every control name through the creator namespace in both editors', () => {
    for (const parts of SURFACE_FILES) {
      const source = read(...parts);
      const name = parts[parts.length - 1];
      expect(source, `${name}: does not use the translation hook`).toContain("useAppTranslation('creator')");
    }
  });

  it('renders the surface copy through t() rather than literals', () => {
    const poster = read(...SURFACE_FILES[0]);
    const look = read(...SURFACE_FILES[1]);
    const rail = read(...SURFACE_FILES[2]);
    const thumbs = read(...SURFACE_FILES[3]);
    const auto = read(...SURFACE_FILES[4]);

    expect(poster).toContain("showCurves ? t('effects.curves.title') : t('effects.title')");
    expect(poster).toContain("doneHint={t('effects.closeHint')}");
    expect(poster).toContain("accessibilityLabel={t('effects.styleEntry')}");
    expect(poster).toContain("accessibilityHint={t('effects.styleEntryHint')}");
    expect(poster).toContain("{t('effects.styleEntry')}");

    // Both branches of the Look panel: the normal one and the no-layer one.
    expect(look).toContain("showCurves ? t('effects.curves.title') : t('effects.title')");
    expect(look).toContain("accessibilityLabel={t('effects.done')}");
    expect(look).toContain("accessibilityHint={t('effects.doneHint')}");
    expect(look).toContain("{t('effects.done')}");
    expect(look).toContain("{t('effects.empty')}");
    expect(look).toContain("accessibilityLabel={t('effects.styleEntry')}");

    expect(rail).toContain("accessibilityLabel={t('effects.rail')}");
    expect(rail).toContain("accessibilityHint={t('effects.railHint')}");
    expect(rail).toContain("accessibilityLabel={t('effects.intensity')}");
    expect(rail).toContain("accessibilityHint={t('effects.intensityHint')}");

    expect(thumbs).toContain("t('effects.none')");
    expect(thumbs).toContain("t('effects.noneHint')");
    expect(thumbs).toContain("t('effects.thumbLabel', { name: preset.name })");
    expect(thumbs).toContain("t('effects.thumbHint', { name: preset.name })");

    expect(auto).toContain("t('effects.auto')");
    expect(auto).toContain("t('effects.applied')");
    expect(auto).toContain("t('effects.autoLabel')");
    expect(auto).toContain("t('effects.autoRemoveHint')");
    expect(auto).toContain("t('effects.autoApplyHint')");

    // The literals this change replaced are gone from the surface.
    for (const source of [poster, look, rail, thumbs, auto]) {
      expect(source).not.toContain('title="Effects"');
      expect(source).not.toContain('accessibilityLabel="Filter presets"');
      expect(source).not.toContain('accessibilityLabel="Filter intensity"');
      expect(source).not.toContain('accessibilityLabel="Style effects"');
      expect(source).not.toContain('accessibilityLabel="Done"');
      expect(source).not.toContain('accessibilityHint="Close effects panel"');
      expect(source).not.toContain("'No filter'");
      expect(source).not.toContain('filter preview`}');
      expect(source).not.toContain("? 'Applied'");
      expect(source).not.toContain("? 'Auto'");
    }
    expect(look).not.toContain('Select a photo');
  });

  it('resolves the surface keys in every locale, including nested and channel label keys', () => {
    const defined = Object.keys(parsed.get('en')!);
    const sources = SURFACE_FILES.map((parts) => read(...parts)).join('\n');

    const named = new Set(
      [...sources.matchAll(/['"]effects\.([A-Za-z0-9_.]+)['"]/g)].map((match) => match[1]),
    );

    for (const key of Object.keys(ENGLISH_BASELINE)) expect(named.has(key), key).toBe(true);
    for (const key of named) {
      expect(defined.includes(key), `t('effects.${key}') names a key no locale defines`).toBe(true);
    }
  });

  it('keeps every auto-adjust branch translated now that the async state is wired', () => {
    const auto = read(...SURFACE_FILES[4]);
    // This test used to pin a measured gap: the button had `Analyzing…` and
    // `Enhance — curated preset` as English literals because no call site
    // reported the busy or real-analysis state, so no reader could reach
    // those branches. Both composers now report it, which makes every branch
    // reachable — and therefore every branch translated.
    //
    // Asserting the absence of the literals is the point: re-introducing a
    // hardcoded string here would put English back into a surface that is
    // otherwise fully catalogued, and `t()` types as Record<string, string>
    // so the compiler catches none of it.
    expect(auto).not.toContain("'Analyzing…'");
    expect(auto).not.toContain("'Enhance — curated preset'");
    expect(auto).not.toContain("'Analyzing image…'");
    expect(auto).not.toContain("'Remove enhance preset'");
    expect(auto).not.toContain("'Apply enhance preset'");

    // The branches are reached through the catalogue, and every key they ask
    // for exists in the source locale.
    for (const key of [
      'effects.analyzing',
      'effects.analyzingHint',
      'effects.enhance',
      'effects.enhanceLabel',
      'effects.enhanceRemoveHint',
      'effects.enhanceApplyHint',
    ]) {
      expect(auto, `${key} is not referenced by the auto-adjust control`).toContain(key);
    }
  });
});
