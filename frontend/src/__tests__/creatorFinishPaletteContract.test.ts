/**
 * Contract for the creator finish palette.
 *
 * The palette replaced two background pickers' colour lists — `White, Black,
 * Dark, Light, Silver` and gradients named `Neutral`, `Cool`, `Warm` — with named
 * materials drawn from the surfaces this product already paints with. A list like
 * that drifts back the moment someone adds "one more nice colour", so the reasons
 * are asserted here rather than written in a comment:
 *
 *   1. every ground declares the caption ink its own luminance requires,
 *   2. that caption clears WCAG 2.2 AA body contrast (4.5:1) on every stop,
 *   3. a finish stays inside the colour family it declares,
 *   4. the two sealed legacy warm accents stay out of it,
 *   5. every name is real copy in all thirteen locales,
 *   6. it is used by creator surfaces and never as app chrome.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ART_CAPTIONS,
  CANVAS_FINISHES,
  CANVAS_GRADIENTS,
  FAMILY_HUES,
  finishCaptionColor,
  finishCaptionMatchesLuminance,
} from '../creator/look/finishPalette';

const WALK_TIMEOUT_MS = 60_000;
const LOCALES = ['en', 'es', 'fr', 'de', 'pt', 'hi', 'ar', 'ja', 'ko', 'zh', 'ru', 'tr', 'id'];

/** Sealed legacy premium accents — closed consumer set, see paletteRoleContract
 *  (GAP-STD-02). AGENTS.md §4 and the finish-palette header keep them out of canvas grounds. */
const SEALED_LEGACY_WARM_ACCENTS = ['#8A6A3F', '#C9A46A'];
const AA_BODY_RATIO = 4.5;
/** Below this a colour is treated as having no hue at all. */
const ACHROMATIC_SATURATION = 0.06;

const read = (relativeFromThisFile: string) => readFileSync(fileURLToPath(new URL(relativeFromThisFile, import.meta.url)), 'utf8');

// ── Colour maths, stated here so the contract does not move with a helper file ──

type Rgb = { r: number; g: number; b: number };

function parseHex(value: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  if (!match) throw new Error(`not a 6-digit hex colour: ${value}`);
  const int = parseInt(match[1], 16);
  return { r: ((int >> 16) & 255) / 255, g: ((int >> 8) & 255) / 255, b: (int & 255) / 255 };
}

function toLinear(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance({ r, g, b }: Rgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function hueAndSaturation({ r, g, b }: Rgb): { h: number; s: number } {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0 };
  const raw = max === r
    ? 60 * (((g - b) / delta) % 6)
    : max === g
      ? 60 * ((b - r) / delta + 2)
      : 60 * ((r - g) / delta + 4);
  const lightness = (max + min) / 2;
  return { h: (raw + 360) % 360, s: delta / (1 - Math.abs(2 * lightness - 1)) };
}

const allEntries = [
  ...CANVAS_FINISHES.map((finish) => ({ kind: 'solid' as const, ...finish })),
  ...CANVAS_GRADIENTS.map((gradient) => ({ kind: 'gradient' as const, ...gradient, reason: `${gradient.id} gradient` })),
];

describe('creator finish palette contract', () => {
  it('is a named material set with stable identifiers', () => {
    expect(CANVAS_FINISHES.length).toBe(10);
    expect(CANVAS_GRADIENTS.length).toBe(4);

    const ids = allEntries.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);

    for (const entry of allEntries) {
      const camel = entry.id.replace(/-([a-z])/g, (_m, letter: string) => letter.toUpperCase());
      expect(entry.nameKey).toBe(`background.${camel}`);
      expect(Object.keys(ART_CAPTIONS)).toContain(entry.caption);
    }
  });

  it('declares the caption ink its own ground requires', () => {
    for (const entry of allEntries) {
      expect(
        finishCaptionMatchesLuminance(entry),
        `${entry.id} declares caption '${entry.caption}' for ground ${entry.stops[0]}`,
      ).toBe(true);
    }
  });

  it('carries a caption that clears WCAG AA contrast on every stop it paints', () => {
    for (const entry of allEntries) {
      const caption = parseHex(finishCaptionColor(entry));
      for (const stop of entry.stops) {
        const ground = parseHex(stop);
        const ratio = contrastRatio(ground, caption);
        expect(
          ratio,
          `${entry.id}: caption ${finishCaptionColor(entry)} on ${stop} is ${ratio.toFixed(2)}:1, below the ${AA_BODY_RATIO}:1 body threshold`,
        ).toBeGreaterThanOrEqual(AA_BODY_RATIO);
      }
    }
  });

  it('stays inside the colour family each finish declares', () => {
    for (const entry of allEntries) {
      const bounds = FAMILY_HUES[entry.family];
      for (const stop of entry.stops) {
        const { h, s } = hueAndSaturation(parseHex(stop));
        if (entry.family === 'neutral') {
          expect(s, `${entry.id} is declared neutral but ${stop} has ${Math.round(s * 100)}% saturation`).toBeLessThan(ACHROMATIC_SATURATION);
          continue;
        }
        if (s < ACHROMATIC_SATURATION) continue; // a near-neutral stop has no hue to hold
        const [low, high] = bounds;
        // Hue is a wheel: the wine family runs from plum reds up to 360, and a
        // red at hue 0 is the same point on that wheel. Test the wrapped value too.
        const inFamily = [h, h + 360, h - 360].some((candidate) => candidate >= low && candidate <= high);
        expect(
          inFamily,
          `${entry.id} is declared ${entry.family} but ${stop} sits at hue ${h.toFixed(0)}`,
        ).toBe(true);
      }
    }
  });

  it('adds no sealed legacy warm accent', () => {
    for (const entry of allEntries) {
      for (const stop of entry.stops) {
        expect(
          SEALED_LEGACY_WARM_ACCENTS.some((accent) => accent.toLowerCase() === stop.toLowerCase()),
          `${entry.id} reintroduces the sealed legacy accent ${stop}`,
        ).toBe(false);
      }
    }
  });

  it('names every finish as real copy in all thirteen locales', () => {
    for (const locale of LOCALES) {
      const doc = JSON.parse(read(`../i18n/locales/${locale}.json`));
      const background = doc?.creator?.background;
      expect(background, `${locale}.json has no creator.background namespace`).toBeTruthy();

      for (const entry of allEntries) {
        const key = entry.nameKey.slice('background.'.length);
        const value = background[key];
        expect(typeof value, `${locale}.json is missing creator.background.${key}`).toBe('string');
        expect(value.trim().length).toBeGreaterThan(0);
        expect(value).not.toMatch(/^#?[0-9a-f]{6}$/i);
        if (locale !== 'en') {
          // Untranslated copy is a value written exactly as its identifier. A
          // language that genuinely uses the same word — French "Graphite" — is a
          // real translation and reads with its own capitalisation.
          const camel = entry.id.replace(/-([a-z])/g, (_m, letter: string) => letter.toUpperCase());
          for (const identifier of [key, entry.id, camel]) {
            expect(value, `${locale}.json names ${key} as its identifier`).not.toBe(identifier);
          }
        }
      }
    }
  });

  it('removing the palette names from `poster` left the poster namespace intact', () => {
    const doc = JSON.parse(read('../i18n/locales/en.json'));
    expect(doc.poster?.background).toBeUndefined();
    const leaves = (o: unknown, prefix = ''): number =>
      Object.entries(o as Record<string, unknown>).reduce(
        (total, [key, value]) => total + (typeof value === 'string' ? 1 : leaves(value, `${prefix}${key}.`)),
        0,
      );
    // The poster namespace held 299 keys before this change; only the temporary
    // background block was removed from it.
    expect(leaves(doc.poster)).toBeGreaterThan(250);
  });

  it('is consumed by the reachable creator surface, and never as app chrome', () => {
    const shared = read('../creator/look/backgroundSheet/backgroundSheetShared.ts');
    expect(shared).toContain('CANVAS_FINISHES');
    expect(shared).toContain('CANVAS_GRADIENTS');
    expect(shared).toContain('solidSwatches');
    expect(shared).toContain('gradientPresets');

    // The set it replaced, matched as live preset entries. The file's own header
    // quotes those names to explain what changed, so matching the words alone
    // would fail on the explanation rather than on the code.
    for (const generic of ["label: 'White'", "label: 'Silver'", "label: 'Dark to Light'", "label: 'Neutral'", "label: 'Cool'", "label: 'Warm'"]) {
      expect(shared, `backgroundSheetShared.ts still defines ${generic}`).not.toContain(generic);
    }

    const sections = read('../creator/look/backgroundSheet/BackgroundSections.tsx');
    expect(sections).toContain('solidSwatches(');
    expect(sections).toContain('gradientPresets(');
    expect(sections).toContain("useAppTranslation('creator')");
    expect(sections).not.toContain('SOLID_SWATCHES');
    expect(sections).not.toContain('GRADIENT_PRESETS');
  }, WALK_TIMEOUT_MS);
});
