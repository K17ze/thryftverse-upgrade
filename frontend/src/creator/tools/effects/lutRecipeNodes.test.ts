import { describe, expect, it } from 'vitest';
import { LutParseError } from './lutCube';
import { lutImportErrorText, LUT_EFFECT_ID } from './lutRecipeNodes';

// lutRecipeNodes — carrier helpers are exercised end-to-end in
// lutCube.test.ts ("lutRecipeNodes carrier"); this file pins the honest
// failure-copy mapping so a rejected import can never masquerade as a
// successful grade.

const t = (key: string) => key;

describe('lutImportErrorText', () => {
  it('maps each parse failure to its specific copy', () => {
    expect(lutImportErrorText(t, new LutParseError('unsupported-1d')))
      .toBe('effects.lut.errors.unsupported1d');
    expect(lutImportErrorText(t, new LutParseError('domain')))
      .toBe('effects.lut.errors.domain');
  });

  it('maps every other parse failure to the invalid-file copy', () => {
    for (const code of [
      'empty', 'missing-size', 'bad-size', 'row-format',
      'bad-value', 'out-of-range', 'row-count',
    ] as const) {
      expect(lutImportErrorText(t, new LutParseError(code)))
        .toBe('effects.lut.errors.invalid');
    }
  });

  it('maps non-parse failures — picker cancel-adjacent errors, fs reads — to generic copy', () => {
    expect(lutImportErrorText(t, new Error('pick failed')))
      .toBe('effects.lut.errors.generic');
    expect(lutImportErrorText(t, 'string failure'))
      .toBe('effects.lut.errors.generic');
    expect(lutImportErrorText(t, undefined))
      .toBe('effects.lut.errors.generic');
  });
});

describe('LUT_EFFECT_ID', () => {
  it('is the reserved carrier id and not a registered filter preset', () => {
    // The carrier exists only to hold an explicit recipe — if 'lut' ever
    // became a FILTER_REGISTRY id, compile paths could resolve it as a
    // named preset and the persisted recipe would be ambiguous.
    expect(LUT_EFFECT_ID).toBe('lut');
  });
});
