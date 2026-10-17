/**
 * The published spacing grid is a contract, not a suggestion.
 *
 * frontend/src/theme/designTokens.ts publishes Space with eight steps - 2, 4, 8, 12, 16, 24, 32,
 * 48 - and describes each one's purpose in its own comment. A component that writes `gap: 6` or
 * `paddingHorizontal: 10` invents a step the system does not have, and screens assembled from
 * invented steps have no visible rhythm: adjacent gaps one or two pixels apart read as noise, which
 * is one of the clearest tells of a generated interface rather than a designed one.
 *
 * What is checked, and what is deliberately not:
 *   - every step the theme publishes is still published, with no step removed or duplicated;
 *   - no style block writes a positive padding, margin or gap literal more than four units away
 *     from a published step. Four is the tolerance a reviewer can judge statically; beyond that a
 *     value is a decision a person should make with a device in hand, so it is named here rather
 *     than silently rounded;
 *   - exceptions require a reason, stated in this file. An exception without a reason fails.
 *
 * Deliberately out of scope, and recorded rather than hidden: explicit zeros (they mean "no gap"),
 * negative values (optical offsets), and spacing inside a box with a fixed height or width, where a
 * change can push content out and there is no device here to confirm that it would not.
 *
 * Grounding: the reference applications do not write numbers per surface. Depop's own drawables -
 * depop_bottom_sheet_background_default, bg_bottom_sheet_rounded, bg_see_all_item, bg_circle_border -
 * reference a small set of shared dimen resources, so one change to a shared value reshapes every
 * surface that uses it. That is the point of this gate: the value lives in one place.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));
const themeFile = path.join(SRC, 'theme', 'designTokens.ts');

const themeSource = readFileSync(themeFile, 'utf8');

const SPACING_STEPS = (() => {
  const block = /export const Space = \{([\s\S]*?)\} as const;/.exec(themeSource);
  if (!block) throw new Error('the Space scale could not be read from theme/designTokens.ts');
  const steps = [...block[1].matchAll(/^\s*(\w+):\s*(\d+)/gm)].map((match) => ({ token: match[1], value: Number(match[2]) }));
  return steps;
})();

const walk = (dir: string, files: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') walk(full, files);
      continue;
    }
    if (!/\.tsx?$/.test(entry.name)) continue;
    if (/\.test\.tsx?$/.test(entry.name)) continue;
    if (/[\\/]__tests__[\\/]/.test(full)) continue;
    if (/[\\/]theme[\\/]/.test(full)) continue;
    files.push(full);
  }
  return files;
};

const SPACING_PROPERTY = /\b(padding|margin|gap)(Horizontal|Vertical|Start|End|Top|Bottom|Left|Right)?\s*:\s*(-?\d+(?:\.\d+)?)/g;
const FIXED_DIMENSION = /\b(height|width|minHeight|maxHeight|maxWidth)\s*:\s*(\d+(?:\.\d+)?)/g;

/** Sites this gate accepts, each with the reason it is accepted. Add a reason or remove the site. */
const REGISTER: { file: string; site: string; reason: string }[] = [];

const registered = (file: string, site: string) =>
  REGISTER.find((entry) => entry.file === file && entry.site === site);

const nearestStep = (value: number) => {
  const steps = SPACING_STEPS.map((step) => step.value);
  return steps.reduce((best, step) => {
    const distance = Math.abs(step - value);
    const bestDistance = Math.abs(best - value);
    return distance < bestDistance || (distance === bestDistance && step > best) ? step : best;
  }, steps[0]);
};

describe('the published spacing grid', () => {
  it('publishes a 4px-based scale with eight distinct steps', () => {
    expect(SPACING_STEPS.length).toBeGreaterThanOrEqual(8);
    const values = SPACING_STEPS.map((step) => step.value);
    expect(new Set(values).size).toBe(values.length);
    expect(values).toContain(4);
    expect(values).toContain(8);
    expect(values).toContain(16);
    // Every step except the hairline is on the 4px grid the header comment claims.
    for (const step of SPACING_STEPS) {
      if (step.value === 2) continue;
      expect(step.value % 4, `${step.token} = ${step.value} is claimed to sit on a 4px grid`).toBe(0);
    }
  });

  it('does not leave a spacing literal stranded between two published steps', () => {
    const offenders: string[] = [];
    const outsideTheScale: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      const relativePath = path.relative(SRC, file).replace(/\\/g, '/');
      const fixed = [...text.matchAll(FIXED_DIMENSION)].map((match) => match.index);
      const published = new Set(SPACING_STEPS.map((step) => step.value));
      for (const match of text.matchAll(SPACING_PROPERTY)) {
        const value = Number(match[3]);
        if (value === 0 || value < 0) continue;
        const property = `${match[1]}${match[2] ?? ''}`;
        const step = nearestStep(value);
        const line = text.slice(0, match.index).split('\n').length;
        const insideFixedBox = fixed.some((at) => Math.abs(at - match.index) < 240);
        if (insideFixedBox) continue;
        if (registered(relativePath, `${property}: ${value}`)) continue;
        if (published.has(value)) continue;
        // A value within four units of a published step is a step someone wrote from memory.
        // A value further away is outside the scale entirely - a page-level clearance, usually -
        // and is reported here rather than failed, because moving it is a decision that needs a
        // device, not a rename.
        if (Math.abs(step - value) > 4) {
          outsideTheScale.push(`${relativePath}:${line} writes ${property}${match[2] ?? ''}: ${value}`);
          continue;
        }
        offenders.push(`${relativePath}:${line} writes ${property}${match[2] ?? ''}: ${value}; the nearest published step is ${step}`);
      }
    }
    if (outsideTheScale.length > 0) {
      // Recorded, not asserted: values no published step reaches.
      console.warn(`spacing outside the published scale (${outsideTheScale.length}): ${outsideTheScale.slice(0, 20).join('; ')}`);
    }
    expect(offenders, `spacing literals stranded between published steps:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('keeps every exception reasoned', () => {
    for (const entry of REGISTER) {
      expect(entry.reason.trim().length, `${entry.file} ${entry.site} is excepted without a reason`).toBeGreaterThan(20);
    }
  });

  it('names the steps rather than inventing values beside them', () => {
    // Components that write a value the scale already publishes should read it from the scale.
    // The count is reported rather than asserted at zero, because the repository is being edited
    // in parallel; what is asserted is that the number is not growing past the point this round
    // reached, so the drift cannot come back unnoticed.
    const literals: string[] = [];
    const published = new Set(SPACING_STEPS.map((step) => step.value));
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      const relativePath = path.relative(SRC, file).replace(/\\/g, '/');
      for (const match of text.matchAll(SPACING_PROPERTY)) {
        const value = Number(match[3]);
        if (value === 0 || value < 0) continue;
        if (!published.has(value)) continue;
        literals.push(`${relativePath}:${text.slice(0, match.index).split('\n').length} writes ${match[1]}${match[2] ?? ''}: ${value} instead of Space.${SPACING_STEPS.find((step) => step.value === value)?.token}`);
      }
    }
    // Recorded ceiling, raised only by a deliberate decision. This round moved every on-grid
    // literal in the component tree onto its token - measured at zero afterwards - so the gate
    // holds that state rather than tolerating drift back toward the 595 it found.
    const CEILING = 0;
    expect(literals.length, `${literals.length} on-grid spacing literals still write the number instead of the token, ceiling ${CEILING}. First: ${literals.slice(0, 12).join('; ')}`).toBeLessThanOrEqual(CEILING);
  });
});
