import { describe, expect, it } from 'vitest';
import {
  applyColor,
  compileEffectStack,
} from '../../../../modules/thryft-media-export/src/colorPipeline';
import {
  cubeLutTextToRecipeNode,
  LutParseError,
  packCubeLut,
  parseCubeLut,
} from './lutCube';
import type { LutRecipeNode } from './lutCube';
import { LUT_EFFECT_ID, getAppliedLut, withLutNode } from './lutRecipeNodes';
import {
  EffectNodeSchema,
  RecipeNodeSchema,
  type EffectNode,
} from '../../core/projectStore/composition';

// `.cube` importer — pins the parser contract AND the persisted
// `{type:'lut',size,data}` recipe shape against the real trilinear
// sampler, so an axis-order slip fails here instead of shipping a
// green/blue-swapped grade.

/** Build `.cube` text for `size`³. `fn` maps input (r,g,b)∈[0,1]³ to
 *  output RGB. Rows are emitted red-fastest, matching the spec. */
function cubeText(
  size: number,
  fn: (r: number, g: number, b: number) => [number, number, number],
  header = '',
): string {
  const lines = [`LUT_3D_SIZE ${size}`];
  if (header) lines.push(header);
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const [or, og, ob] = fn(r / (size - 1), g / (size - 1), b / (size - 1));
        lines.push(`${or.toFixed(6)} ${og.toFixed(6)} ${ob.toFixed(6)}`);
      }
    }
  }
  return lines.join('\n');
}

/** Decode the node's base64 payload (Node test env — Buffer is fine here;
 *  the shipped encoder deliberately avoids atob/Buffer). */
function decodeNodeData(node: LutRecipeNode): Uint8Array {
  return new Uint8Array(Buffer.from(node.data, 'base64'));
}

function expectParseError(text: string, code: string) {
  try {
    parseCubeLut(text);
    expect.unreachable(`expected LutParseError(${code})`);
  } catch (e) {
    expect(e).toBeInstanceOf(LutParseError);
    expect((e as LutParseError).code).toBe(code);
  }
}

describe('parseCubeLut', () => {
  it('parses a valid 2³ table into canonical packed order', () => {
    // out = (g, b, r) — a channel rotation sensitive to axis order.
    const parsed = parseCubeLut(cubeText(2, (r, g, b) => [g, b, r]));
    expect(parsed.size).toBe(2);
    expect(parsed.rgb).toHaveLength(2 * 2 * 2 * 3);
    // Input (r=1,g=0,b=0) → canonical offset (0·4 + 0·2 + 1)·3 = 3, out (0,0,1).
    expect(Array.from(parsed.rgb.slice(3, 6))).toEqual([0, 0, 1]);
    // Input (r=0,g=1,b=0) → offset (1·4 + 0·2 + 0)·3 = 12, out (1,0,0).
    expect(Array.from(parsed.rgb.slice(12, 15))).toEqual([1, 0, 0]);
    // Input (r=0,g=0,b=1) → offset (0·4 + 1·2 + 0)·3 = 6, out (0,1,0).
    expect(Array.from(parsed.rgb.slice(6, 9))).toEqual([0, 1, 0]);
  });

  it('tolerates comments, whitespace, CRLF, BOM and TITLE', () => {
    const body = cubeText(2, (r, g, b) => [r, g, b]);
    const messy =
      '﻿TITLE "My LUT"\r\n' + // ﻿ = U+FEFF BOM
      '# leading comment\r\n' +
      body.replace(/\n/g, '\r\n  # inline\r\n') +
      '\r\n# trailing';
    const parsed = parseCubeLut(messy);
    expect(parsed.title).toBe('My LUT');
    expect(parsed.size).toBe(2);
    // Identity table still parses — packCubeLut is what returns null.
    expect(parsed.rgb[0]).toBe(0);
  });

  it('accepts explicit default DOMAIN_MIN/MAX', () => {
    const text =
      'LUT_3D_SIZE 2\nDOMAIN_MIN 0.0 0.0 0.0\nDOMAIN_MAX 1.0 1.0 1.0\n' +
      cubeText(2, (r, g, b) => [r, g, b]).split('\n').slice(1).join('\n');
    expect(parseCubeLut(text).size).toBe(2);
  });

  it('clamps mildly out-of-range values instead of failing', () => {
    const text =
      'LUT_3D_SIZE 2\n' +
      '1.2 -0.2 0.5\n'.repeat(8);
    const parsed = parseCubeLut(text);
    expect(parsed.rgb[0]).toBe(1); // 1.2 → 1
    expect(parsed.rgb[1]).toBe(0); // -0.2 → 0
  });

  it.each([
    ['empty input', ''],
    ['whitespace only', '   \n  '],
    ['missing size', '0.1 0.2 0.3\n'],
    ['size zero', 'LUT_3D_SIZE 0\n' + '0 0 0\n'.repeat(8)],
    ['size one', 'LUT_3D_SIZE 1\n0 0 0\n'],
    ['non-integer size', 'LUT_3D_SIZE 2.5\n'],
    ['size too large', 'LUT_3D_SIZE 300\n'],
    ['duplicate size', 'LUT_3D_SIZE 2\nLUT_3D_SIZE 2\n' + '0 0 0\n'.repeat(8)],
    ['1D LUT', 'LUT_1D_SIZE 256\n' + '0 0 0\n'.repeat(256)],
    ['1D and 3D mixed', 'LUT_3D_SIZE 2\nLUT_1D_SIZE 4\n' + '0 0 0\n'.repeat(8)],
    ['custom domain min', 'LUT_3D_SIZE 2\nDOMAIN_MIN 0.1 0 0\n' + '0 0 0\n'.repeat(8)],
    ['custom domain max', 'LUT_3D_SIZE 2\nDOMAIN_MAX 0.9 1 1\n' + '0 0 0\n'.repeat(8)],
    ['too few rows', 'LUT_3D_SIZE 2\n' + '0 0 0\n'.repeat(7)],
    ['too many rows', 'LUT_3D_SIZE 2\n' + '0 0 0\n'.repeat(9)],
    ['two-value row', 'LUT_3D_SIZE 2\n' + '0 0\n'.repeat(8)],
    ['four-value row', 'LUT_3D_SIZE 2\n' + '0 0 0 0\n'.repeat(8)],
    ['non-numeric row', 'LUT_3D_SIZE 2\n' + 'foo bar baz\n'.repeat(8)],
    ['NaN row', 'LUT_3D_SIZE 2\n' + 'nan 0 0\n'.repeat(8)],
    ['absurd value', 'LUT_3D_SIZE 2\n' + '5.0 0 0\n'.repeat(8)],
  ])('rejects %s', (_label, text) => {
    try {
      parseCubeLut(text);
      expect.unreachable('expected LutParseError');
    } catch (e) {
      expect(e).toBeInstanceOf(LutParseError);
    }
  });

  it('maps specific failures to their codes', () => {
    expectParseError('LUT_1D_SIZE 4\n0 0 0\n0 0 0\n0 0 0\n0 0 0\n', 'unsupported-1d');
    expectParseError('LUT_3D_SIZE 2\nDOMAIN_MAX 2 2 2\n' + '0 0 0\n'.repeat(8), 'domain');
    expectParseError('LUT_3D_SIZE 2\n' + '0 0 0\n'.repeat(7), 'row-count');
    expectParseError('', 'empty');
    expectParseError('0.1 0.2 0.3\n', 'missing-size');
    expectParseError('LUT_3D_SIZE 2\nfoo 0 0\n'.repeat(8), 'bad-value');
    expectParseError('LUT_3D_SIZE 2\n0 0\n'.repeat(8), 'row-format');
    expectParseError('LUT_3D_SIZE 2\n5.0 0 0\n'.repeat(8), 'out-of-range');
  });
});

describe('packCubeLut / cubeLutTextToRecipeNode', () => {
  it('emits the persisted lut recipe shape with canonical byte order', () => {
    const node = cubeLutTextToRecipeNode(cubeText(2, (r, g, b) => [g, b, r]));
    expect(node).not.toBeNull();
    expect(node!.type).toBe('lut');
    expect(node!.size).toBe(2);
    const bytes = decodeNodeData(node!);
    expect(bytes).toHaveLength(2 * 2 * 2 * 3);
    // Input (r=1,g=0,b=0) → canonical offset 3 → out (0,0,1) → bytes [0,0,255].
    expect(Array.from(bytes.slice(3, 6))).toEqual([0, 0, 255]);
    // Input (r=0,g=1,b=0) → offset 12 → out (1,0,0) → bytes [255,0,0].
    expect(Array.from(bytes.slice(12, 15))).toEqual([255, 0, 0]);
  });

  it('returns null for an identity table — nothing to claim', () => {
    expect(cubeLutTextToRecipeNode(cubeText(2, (r, g, b) => [r, g, b]))).toBeNull();
    expect(cubeLutTextToRecipeNode(cubeText(4, (r, g, b) => [r, g, b]))).toBeNull();
    // Resampled identity stays identity — a 41³ no-op must not persist.
    expect(cubeLutTextToRecipeNode(cubeText(41, (r, g, b) => [r, g, b]))).toBeNull();
  });

  it('quantizes to RGB8 deterministically', () => {
    const node = cubeLutTextToRecipeNode(cubeText(2, () => [0.5, 0.25, 0.75]));
    const bytes = decodeNodeData(node!);
    expect(Array.from(bytes.slice(0, 3))).toEqual([128, 64, 191]);
  });

  it('keeps a 33³ source at native size (the IG convention)', () => {
    const node = cubeLutTextToRecipeNode(cubeText(33, (r, g, b) => [b, g, r]));
    expect(node!.size).toBe(33);
    expect(node!.data.length).toBe(4 * 33 * 33 * 33); // 143,748 ≤ 262,144 cap
  });

  it('resamples sources above 40³ down to the storable lattice', () => {
    const node = cubeLutTextToRecipeNode(cubeText(41, (r) => [r * r, r * r, r * r]));
    expect(node!.size).toBe(40);
    expect(node!.data.length).toBe(4 * 40 * 40 * 40); // 256,000 ≤ 262,144 cap
    // The grade survives: sampled mid-grey lands near the squared value.
    const [or, , ] = applyColor([node!], 0.5, 0.5, 0.5);
    expect(or).toBeCloseTo(0.25, 1);
  });

  it('emits nodes that pass the persisted composition schema', () => {
    const node = cubeLutTextToRecipeNode(cubeText(2, (r, g, b) => [g, b, r]))!;
    expect(() => RecipeNodeSchema.parse(node)).not.toThrow();
    const carrier = withLutNode([], node)[0]!;
    expect(() => EffectNodeSchema.parse(carrier)).not.toThrow();
    // And the largest storable table stays inside the data cap.
    const big = cubeLutTextToRecipeNode(cubeText(41, (r, g, b) => [r * r, g * g, b * b]))!;
    expect(big.size).toBe(40);
    expect(() => RecipeNodeSchema.parse(big)).not.toThrow();
  });

  it('renders through the real pipeline: compileEffectStack → applyColor', () => {
    const node = cubeLutTextToRecipeNode(cubeText(2, (r, g, b) => [g, b, r]))!;
    const carrier: EffectNode = {
      type: 'filter',
      id: LUT_EFFECT_ID,
      amount: 1,
      recipe: [node],
    };
    const compiled = compileEffectStack([carrier]);
    expect(compiled.isColorIdentity).toBe(false);
    // Lattice points are exact; midpoints trilinear.
    expect(applyColor(compiled.colorOps, 1, 0, 0)).toEqual([0, 0, 1]);
    expect(applyColor(compiled.colorOps, 0, 1, 0)).toEqual([1, 0, 0]);
    const mid = applyColor(compiled.colorOps, 0.5, 0, 0);
    expect(mid[0]).toBeCloseTo(0, 5);
    expect(mid[1]).toBeCloseTo(0, 5);
    expect(mid[2]).toBeCloseTo(0.5, 5);
  });
});

describe('lutRecipeNodes carrier', () => {
  it('round-trips get/with and replaces rather than duplicates', () => {
    const node = cubeLutTextToRecipeNode(cubeText(2, (r, g, b) => [g, b, r]))!;
    const preset: EffectNode = { type: 'filter', id: 'juno', amount: 0.9 };
    const adjust: EffectNode = { type: 'adjust', exposure: 0.2 };

    const stack = withLutNode([preset, adjust], node);
    expect(stack).toHaveLength(3);
    expect(stack[0]).toBe(preset);
    expect(stack[1]).toBe(adjust);
    const carrier = stack[2]!;
    expect(carrier.type).toBe('filter');
    if (carrier.type !== 'filter') throw new Error('expected filter');
    expect(carrier.id).toBe(LUT_EFFECT_ID);
    expect(carrier.amount).toBe(1);
    expect(carrier.recipe).toEqual([node]);
    expect(getAppliedLut(stack)).toEqual(node);

    // Re-import replaces; remove deletes only the carrier.
    const other = cubeLutTextToRecipeNode(cubeText(2, (r, g, b) => [b, r, g]))!;
    const replaced = withLutNode(stack, other);
    expect(replaced.filter((n) => n.type === 'filter' && n.id === LUT_EFFECT_ID)).toHaveLength(1);
    expect(getAppliedLut(replaced)).toEqual(other);
    expect(replaced[0]).toBe(preset);
    expect(replaced[1]).toBe(adjust);

    expect(withLutNode(stack, null)).toEqual([preset, adjust]);
    expect(getAppliedLut(withLutNode(stack, null))).toBeNull();
  });

  it('coexists with the curves carrier as an independent sibling', () => {
    const node = cubeLutTextToRecipeNode(cubeText(2, (r, g, b) => [g, b, r]))!;
    const curvesCarrier: EffectNode = {
      type: 'filter',
      id: 'curves',
      amount: 1,
      recipe: [{ type: 'curves', master: [[0, 0], [1, 1]] }],
    };
    const stack = withLutNode([curvesCarrier], node);
    expect(stack).toHaveLength(2);
    expect(getAppliedLut(stack)).toEqual(node);
    // Removing the LUT leaves curves untouched.
    const after = withLutNode(stack, null);
    expect(after).toEqual([curvesCarrier]);
  });

  it('does not mutate the input stack', () => {
    const input: EffectNode[] = [{ type: 'adjust', exposure: 0 }];
    const snapshot = [...input];
    const node = cubeLutTextToRecipeNode(cubeText(2, (r, g, b) => [g, b, r]))!;
    withLutNode(input, node);
    expect(input).toEqual(snapshot);
  });

  it('returns null for a carrier with no lut recipe', () => {
    expect(getAppliedLut([])).toBeNull();
    expect(
      getAppliedLut([{ type: 'filter', id: LUT_EFFECT_ID, amount: 1 }]),
    ).toBeNull();
    expect(
      getAppliedLut([
        { type: 'filter', id: 'other', amount: 1, recipe: [{ type: 'lut', size: 2, data: 'AAAA' }] },
      ]),
    ).toBeNull();
  });
});
