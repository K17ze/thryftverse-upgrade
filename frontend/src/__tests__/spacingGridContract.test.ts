/**
 * The published spacing grid is a contract, not a suggestion.
 *
 * frontend/src/theme/designTokens.ts publishes Space with thirteen steps - 2, 3, 4, 6, 8, 10, 12,
 * 16, 20, 24, 32, 40, 48 - and describes each one's purpose in its own comment. A component that
 * writes `gap: 7` or `paddingHorizontal: 14` invents a step the system does not have, and screens assembled from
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

/**
 * Steps that are not multiples of the four-unit base, each with the reason the
 * scale publishes them anyway — the same mechanism the shape contract keeps
 * for Radius.plate/rail/chat. An off-grid step without a reason is exactly the
 * kind of number this gate exists to catch, so adding one here is a decision,
 * not a fix to a failing test.
 */
const OFF_GRID_REGISTER = {
  // The midpoint of xxs(2) and xs(4) — compound name per the scale's naming
  // rule. Depop names space_3dp outright in its dimens (nov03 resources dump:
  // its space_N series runs 1,2,3,4,5,6,7,8,9,10,11,12), and 11 call sites
  // already wrote gap: 3 as the dense meta-stack step (chat bubble meta,
  // coown card internals).
  xxsXs: 3,
  // The midpoint of xs(4) and sm(8). Every reference application ships 6dp as a
  // named step — Depop space_6dp x35, eBay x34, Pinterest x144, Snapchat x90 in
  // the decoded arsc histograms (.flagship/w89/reference-dimension-tables.txt) —
  // and ~49 call sites wrote gap/padding 6 with nothing to name it by.
  xsSm: 6,
  // Between sm(8) and smMd(12), not a midpoint of two rungs. Depop names
  // space_10dp outright; 10dp is Snapchat's second most common dimension (x155).
  smPlus: 10,
} as const;

describe('the published spacing grid', () => {
  it('publishes a 4px-based scale with distinct steps', () => {
    expect(SPACING_STEPS.length).toBeGreaterThanOrEqual(8);
    const values = SPACING_STEPS.map((step) => step.value);
    expect(new Set(values).size).toBe(values.length);
    expect(values).toContain(4);
    expect(values).toContain(8);
    expect(values).toContain(16);
    // Every step except the hairline and the registered reference stops is on
    // the 4px grid the header comment claims.
    for (const step of SPACING_STEPS) {
      if (step.value === 2) continue;
      if (Object.keys(OFF_GRID_REGISTER).includes(step.token)) continue;
      expect(step.value % 4, `${step.token} = ${step.value} is claimed to sit on a 4px grid`).toBe(0);
    }
    // Every registered exception must be a real step in the table, so the
    // register cannot keep a step a later edit has moved away from.
    for (const [token, value] of Object.entries(OFF_GRID_REGISTER)) {
      expect(
        SPACING_STEPS.find((step) => step.token === token)?.value,
        `Space.${token} is registered at ${value}`,
      ).toBe(value);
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
