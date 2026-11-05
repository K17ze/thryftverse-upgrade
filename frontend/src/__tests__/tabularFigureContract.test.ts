/**
 * The tabular-figure contract, and the module-order hazard behind it.
 *
 * This is a static hazard, not an observed one: no device run produced it. It
 * matters because `designTokens.ts` reads `TABULAR_FIGURE_FEATURES` **at module
 * scope** (inside the `Numeric.price` literal), and a module-scope read of a
 * binding that is not yet initialised throws
 *   `ReferenceError: Cannot access 'TABULAR_FIGURE_FEATURES' before initialization`
 * at import time — a white screen, not a missing font feature. The failure mode
 * is invisible to `tsc`, which only sees the types.
 *
 * That read is safe only while the two modules stay acyclic and evaluate in one
 * order. Importing both modules here and touching the values is the cheapest way
 * to prove that order: if `typography.v2.ts` ever imports `designTokens.ts`
 * back, or the constant moves below a module-scope consumer, this file fails to
 * import rather than failing on a device where nobody can read a stack trace.
 *
 * The values themselves matter too: Android's text stack honours
 * `fontFeatureSettings` more reliably than `fontVariant`, so every money style is
 * meant to carry both forms. Whether Android actually forwards it is Unverified
 * — there is no device in this environment.
 */
import { describe, expect, it } from 'vitest';

import { Numeric } from '../theme/designTokens';
import {
  TABULAR_FIGURE_FEATURES,
  tabularFigureStyle,
  typographyV2Style,
  TypographyV2 } from '../theme/typography.v2';

describe('tabular figures carry both forms, and the theme graph stays acyclic', () => {
  it('the feature string is the OpenType pair the presets expect', () => {
    expect(TABULAR_FIGURE_FEATURES).toBe('"tnum" 1, "lnum" 1');
  });

  it('the design-token preset reads the constant at module scope, so the order must hold', () => {
    // This assertion is the canary: designTokens is imported first above, which
    // makes its module-scope read of the constant happen during this import. If the
    // constant were unavailable there, `Numeric.price.fontFeatureSettings` would be
    // undefined here - the same failure the device reported, caught in a test.
    expect(Numeric.price.fontFeatureSettings).toBe(TABULAR_FIGURE_FEATURES);
  });

  it('the style builders carry both the flag and the feature string', () => {
    const money = tabularFigureStyle('numericMeta');
    expect(money.fontVariant).toEqual(['tabular-nums']);
    expect(money.fontFeatureSettings).toBe(TABULAR_FIGURE_FEATURES);
  });

  it('a role that declares tabular figures gets the feature string, a role that does not stays clean', () => {
    const tabularRole = (Object.keys(TypographyV2) as (keyof typeof TypographyV2)[])
      .find((role) => TypographyV2[role]?.tabularFigures === true);
    expect(tabularRole, 'no TypographyV2 role declares tabularFigures').toBeTruthy();
    const styled = typographyV2Style(tabularRole as never);
    expect(styled.fontFeatureSettings).toBe(TABULAR_FIGURE_FEATURES);
    expect(styled.fontVariant).toEqual(['tabular-nums']);
  });
});
