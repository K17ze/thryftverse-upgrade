/**
 * Unit tests for the canonical colour pipeline
 * (modules/thryft-media-export/src/colorPipeline.ts) — the single maths
 * every renderer shares. Each case pins one contract the LUT pipeline and
 * the renderers depend on.
 */
import { describe, expect, it } from 'vitest';
import {
  applyColor,
  bakeLut,
  compileEffectStack,
  evalCurve,
  grainOffset,
  LUT_SIZE,
  NAMED_FILTER_RECIPES,
  sampleLut,
  vignetteFactor,
  type ColorOp,
  type EffectNodeLike,
  type RecipeNodeLike,
} from '../../../modules/thryft-media-export/src/colorPipeline';
import { interpolateMatrix } from '../../../modules/thryft-media-export/src/filterMatrices';

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('identity stack', () => {
  it('bakes a LUT whose grid points are within 1/255 of the input', () => {
    const compiled = compileEffectStack(undefined);
    expect(compiled.isColorIdentity).toBe(true);
    const lut = bakeLut(compiled.colorOps);
    const n = LUT_SIZE;
    const rng = mulberry32(42);
    for (let i = 0; i < 50; i++) {
      const r = Math.floor(rng() * n);
      const g = Math.floor(rng() * n);
      const b = Math.floor(rng() * n);
      const idx = (g * n * n + b * n + r) * 4;
      expect(Math.abs(lut[idx]! / 255 - r / (n - 1))).toBeLessThanOrEqual(1 / 255);
      expect(Math.abs(lut[idx + 1]! / 255 - g / (n - 1))).toBeLessThanOrEqual(1 / 255);
      expect(Math.abs(lut[idx + 2]! / 255 - b / (n - 1))).toBeLessThanOrEqual(1 / 255);
      expect(lut[idx + 3]).toBe(255);
    }
  });
});

describe('adjust ops', () => {
  it('exposure +1 doubles the linear-light value', () => {
    const ops: ColorOp[] = [
      { type: 'adjust', exposure: 1, contrast: 0, highlights: 0, shadows: 0,
        saturation: 0, vibrance: 0, temperature: 0, tint: 0, fade: 0 },
    ];
    // In linear-light terms: srgb2lin(out) = 2 × srgb2lin(in).
    const [r] = applyColor(ops, 0.5, 0.5, 0.5);
    const lin = (x: number) => Math.pow((x + 0.055) / 1.055, 2.4);
    expect(lin(r)).toBeCloseTo(2 * lin(0.5), 4);
    // The concrete sRGB value it lands on (lin2srgb of 2×lin(0.5)).
    expect(r).toBeCloseTo(0.6858, 3);
  });

  it('highlights -1 leaves luma 0.2 unchanged and darkens luma 0.9', () => {
    const compiled = compileEffectStack([{ type: 'adjust', highlights: -1 }]);
    const dark = applyColor(compiled.colorOps, 0.2, 0.2, 0.2);
    const bright = applyColor(compiled.colorOps, 0.9, 0.9, 0.9);
    expect(dark[0]).toBeCloseTo(0.2, 3);
    expect(bright[0]).toBeLessThan(0.75);
  });

  it('shadows +1 lifts luma 0.1 and leaves luma 0.9', () => {
    const compiled = compileEffectStack([{ type: 'adjust', shadows: 1 }]);
    const dark = applyColor(compiled.colorOps, 0.1, 0.1, 0.1);
    const bright = applyColor(compiled.colorOps, 0.9, 0.9, 0.9);
    expect(dark[0]).toBeGreaterThan(0.2);
    expect(bright[0]).toBeCloseTo(0.9, 3);
  });
});

describe('curves', () => {
  it('are monotone with endpoints preserved', () => {
    const pts: [number, number][] = [[0, 0.05], [0.3, 0.25], [0.7, 0.8], [1, 0.95]];
    let prev = evalCurve(pts, 0);
    expect(evalCurve(pts, 0)).toBeCloseTo(0.05, 6);
    expect(evalCurve(pts, 1)).toBeCloseTo(0.95, 6);
    for (let i = 1; i <= 100; i++) {
      const v = evalCurve(pts, i / 100);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
    // Passes through authored knots.
    expect(evalCurve(pts, 0.3)).toBeCloseTo(0.25, 3);
    expect(evalCurve(pts, 0.7)).toBeCloseTo(0.8, 3);
  });
});

describe('filter amount blending', () => {
  it('amount 0 is identity; amount 1 is full', () => {
    const zero = compileEffectStack([{ type: 'filter', id: 'warm', amount: 0 }]);
    expect(zero.isColorIdentity).toBe(true);
    const full = compileEffectStack([{ type: 'filter', id: 'warm', amount: 1 }]);
    expect(full.isColorIdentity).toBe(false);
  });

  it('a pure matrix recipe at amount a equals legacy interpolateMatrix', () => {
    const matrix = [
      1.1, 0, 0, 0, 0.02,
      0, 1.0, 0, 0, 0,
      0, 0, 0.9, 0, -0.02,
      0, 0, 0, 1, 0,
    ];
    const a = 0.4;
    const compiled = compileEffectStack([
      { type: 'filter', id: 'custom', amount: a, recipe: [{ type: 'matrix', matrix }] },
    ]);
    const legacy = interpolateMatrix(matrix, a);
    const r = 0.3, g = 0.5, b = 0.7;
    const viaOps = applyColor(compiled.colorOps, r, g, b);
    const viaMatrix: [number, number, number] = [
      legacy[0]! * r + legacy[1]! * g + legacy[2]! * b + legacy[3]! + legacy[4]!,
      legacy[5]! * r + legacy[6]! * g + legacy[7]! * b + legacy[8]! + legacy[9]!,
      legacy[10]! * r + legacy[11]! * g + legacy[12]! * b + legacy[13]! + legacy[14]!,
    ];
    for (let ch = 0; ch < 3; ch++) {
      expect(viaOps[ch]).toBeCloseTo(Math.max(0, Math.min(1, viaMatrix[ch]!)), 6);
    }
  });
});

describe('sampleLut ≈ applyColor', () => {
  it('trilinear LUT lookup approximates applyColor within 2/255', () => {
    const effects: EffectNodeLike[] = [
      { type: 'filter', id: 'vintage', amount: 1 },
      { type: 'adjust', exposure: 0.1, vibrance: 0.2 },
    ];
    const compiled = compileEffectStack(effects);
    const lut = bakeLut(compiled.colorOps);
    const rng = mulberry32(7);
    for (let i = 0; i < 200; i++) {
      const r = rng();
      const g = rng();
      const b = rng();
      const direct = applyColor(compiled.colorOps, r, g, b);
      const viaLut = sampleLut(lut, LUT_SIZE, r, g, b);
      for (let ch = 0; ch < 3; ch++) {
        expect(Math.abs(viaLut[ch]! - direct[ch]!)).toBeLessThanOrEqual(2 / 255);
      }
    }
  });
});

describe('spatial helpers', () => {
  it('vignetteFactor is 1 at the centre and decreases toward corners', () => {
    const centre = vignetteFactor(0.5, 0.5, 1);
    const edge = vignetteFactor(0.05, 0.5, 1);
    const corner = vignetteFactor(0, 0, 1);
    expect(centre).toBe(1);
    expect(corner).toBeLessThan(edge);
    expect(edge).toBeLessThan(centre);
    expect(corner).toBeGreaterThan(0);
  });

  it('grainOffset is deterministic and has small mean over a 64×64 grid', () => {
    const a = grainOffset(10, 20, 720, 0.5, 13);
    const b = grainOffset(10, 20, 720, 0.5, 13);
    expect(a).toBe(b);
    let mean = 0;
    const N = 64;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        mean += grainOffset(x, y, 720, 1, 7);
      }
    }
    mean /= N * N;
    expect(Math.abs(mean)).toBeLessThan(0.02);
  });
});

describe('named recipes', () => {
  it('every recipe compiles and is non-identity (except normal/original)', () => {
    for (const [id, recipe] of Object.entries(NAMED_FILTER_RECIPES)) {
      const compiled = compileEffectStack([
        { type: 'filter', id, amount: 1, recipe },
      ]);
      const isIdentityAll =
        compiled.isColorIdentity && compiled.vignette === 0 &&
        compiled.grain === 0 && compiled.sharpness === 0 &&
        compiled.blurRadius === 0;
      if (id === 'normal' || id === 'original') {
        expect(isIdentityAll, `"${id}" should be a no-op`).toBe(true);
      } else {
        expect(isIdentityAll, `"${id}" compiled to a no-op`).toBe(false);
      }
    }
  });

  it('resolves by id through the stack, unknown ids fail closed', () => {
    const known = compileEffectStack([{ type: 'filter', id: 'ember', amount: 1 }]);
    expect(known.isColorIdentity).toBe(false);
    const unknown = compileEffectStack([
      { type: 'filter', id: '__no_such_filter__', amount: 1 },
    ]);
    expect(unknown.isColorIdentity).toBe(true);
  });
});

describe('IG catalog ports', () => {
  const IG_IDS = [
    'clarendon', 'gingham', 'moon', 'lark', 'reyes', 'juno', 'slumber',
    'crema', 'ludwig', 'aden', 'perpetua', 'amaro', 'hefe', 'hudson',
    'inkwell', 'nashville', 'sierra', 'valencia', 'willow', 'xpro2',
    'lo_fi', 'mayfair', 'rise', 'tritone', 'grainy', 'color_leak',
    'cinema_blue', 'cinema_red', 'boost', 'boost_cool', 'boost_warm',
    'anti_lux', 'ayra_starr',
    'melbourne', 'oslo', 'rio_de_janeiro', 'jaipur', 'cairo',
    'new_york', 'jakarta', 'tokyo',
    'magic', 'negative', 'greyscale', 'overexposed',
  ];

  it('every ported recipe exists in NAMED_FILTER_RECIPES', () => {
    for (const id of IG_IDS) {
      expect(
        NAMED_FILTER_RECIPES[id],
        `missing recipe for "${id}"`,
      ).toBeDefined();
    }
  });

  it('every ported recipe compiles to a non-identity stack', () => {
    for (const id of IG_IDS) {
      const compiled = compileEffectStack([{ type: 'filter', id, amount: 1 }]);
      const noOp =
        compiled.isColorIdentity && compiled.vignette === 0 &&
        compiled.grain === 0 && compiled.sharpness === 0 &&
        compiled.blurRadius === 0;
      expect(noOp, `"${id}" compiled to a no-op`).toBe(false);
    }
  });

  it('every ported recipe bakes a distinct LUT', () => {
    const seen = new Map<string, string>();
    for (const id of IG_IDS) {
      const compiled = compileEffectStack([{ type: 'filter', id, amount: 1 }]);
      const lut = bakeLut(compiled.colorOps);
      // Hash the LUT cheaply: sum + a few sampled texels.
      let h = 0;
      for (let i = 0; i < lut.length; i += 1021) h = (h * 31 + lut[i]!) | 0;
      const key = `${compiled.lutKey.length}:${lut.length}:${h}`;
      const clash = seen.get(key);
      expect(
        clash,
        `"${id}" baked the same LUT as "${clash}"`,
      ).toBeUndefined();
      seen.set(key, id);
    }
  });

  it('ported B&W recipes desaturate fully (inkwell, willow)', () => {
    for (const id of ['inkwell', 'willow']) {
      const compiled = compileEffectStack([{ type: 'filter', id, amount: 1 }]);
      const [r, g, b] = applyColor(compiled.colorOps, 0.8, 0.2, 0.4);
      expect(Math.abs(r - g)).toBeLessThan(0.05);
      expect(Math.abs(g - b)).toBeLessThan(0.05);
    }
  });

  it('tritone maps shadows teal and highlights gold', () => {
    const compiled = compileEffectStack([
      { type: 'filter', id: 'tritone', amount: 1 },
    ]);
    const dark = applyColor(compiled.colorOps, 0.1, 0.1, 0.1);
    expect(dark[2]).toBeGreaterThan(dark[0]); // teal shadow: B > R
    const bright = applyColor(compiled.colorOps, 0.9, 0.9, 0.9);
    expect(bright[0]).toBeGreaterThan(bright[2]); // gold highlight: R > B
  });

  it('moon keeps only a whisper of chroma', () => {
    const compiled = compileEffectStack([
      { type: 'filter', id: 'moon', amount: 1 },
    ]);
    const [r, g, b] = applyColor(compiled.colorOps, 0.8, 0.2, 0.4);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    expect(chroma).toBeLessThan(0.35 * Math.max(0.2, luma) + 0.1);
  });
});

describe('binary-derived IG LUT recipes', () => {
  // Every recipe below carries a `lut` node whose base64 table was decoded
  // byte-exact from the IGLU colour-LUT textures (assets/filters/*/map.png
  // 33×1089 strips and assets/filters/tint/clut_*.png 256×16 strips).
  const LUT_RECIPE_IDS = [
    'ludwig', 'crema', 'aden', 'juno', 'lark', 'reyes', 'slumber',
    'perpetua', 'cinema_blue', 'cinema_red', 'tritone',
    'melbourne', 'oslo', 'rio_de_janeiro', 'jaipur', 'cairo',
    'new_york', 'jakarta', 'tokyo', 'magic',
  ];

  function lutNodeOf(id: string): Extract<RecipeNodeLike, { type: 'lut' }> {
    const node = NAMED_FILTER_RECIPES[id]!.find(
      (n): n is Extract<RecipeNodeLike, { type: 'lut' }> => n.type === 'lut',
    );
    expect(node, `"${id}" should carry a sampled lut node`).toBeDefined();
    return node!;
  }

  function decodeTable(node: { size: number; data: string }): Uint8Array {
    const bytes = new Uint8Array(Buffer.from(node.data, 'base64'));
    expect(bytes.length).toBe(node.size * node.size * node.size * 3);
    return bytes;
  }

  it('every LUT recipe carries a size³×3 packed table', () => {
    for (const id of LUT_RECIPE_IDS) {
      const node = lutNodeOf(id);
      expect(node.size).toBeGreaterThanOrEqual(2);
      decodeTable(node);
    }
  });

  it('applyColor matches the decoded table exactly at lattice points', () => {
    for (const id of LUT_RECIPE_IDS) {
      const node = lutNodeOf(id);
      const table = decodeTable(node);
      const compiled = compileEffectStack([
        { type: 'filter', id, amount: 1 },
      ]);
      const S = node.size;
      const nm1 = S - 1;
      // Deterministic lattice sample set.
      const ks = [0, 1, S >> 1, S - 2, nm1];
      for (const g of ks) {
        for (const b of ks) {
          for (const r of ks) {
            const o = (g * S * S + b * S + r) * 3;
            const out = applyColor(compiled.colorOps, r / nm1, g / nm1, b / nm1);
            for (let ch = 0; ch < 3; ch++) {
              expect(
                out[ch],
                `${id}(${r},${g},${b}) ch${ch}`,
              ).toBeCloseTo(table[o + ch]! / 255, 6);
            }
          }
        }
      }
    }
  });

  it('a lut recipe baked at native size reproduces the table byte-exact', () => {
    for (const id of LUT_RECIPE_IDS) {
      const node = lutNodeOf(id);
      const table = decodeTable(node);
      const compiled = compileEffectStack([
        { type: 'filter', id, amount: 1 },
      ]);
      const lut = bakeLut(compiled.colorOps, node.size);
      let mismatches = 0;
      for (let i = 0; i < table.length / 3; i++) {
        if (
          lut[i * 4] !== table[i * 3] ||
          lut[i * 4 + 1] !== table[i * 3 + 1] ||
          lut[i * 4 + 2] !== table[i * 3 + 2] ||
          lut[i * 4 + 3] !== 255
        ) {
          mismatches++;
        }
      }
      expect(mismatches, `"${id}" baked LUT diverged from its table`).toBe(0);
    }
  });

  it('golden samples pin the decoded axis convention', () => {
    // Values decoded from the IG textures; off-diagonal inputs would flip
    // r/g if the strip axes were swapped (e.g. juno orange must stay warm).
    const goldens: [string, number[], number[]][] = [
      // [id, input rgb, expected rgb] — lattice-aligned inputs, bytes/255.
      ['lark', [0.5, 0.5, 0.5], [165, 165, 165]],
      ['lark', [1, 0, 0], [228, 47, 30]],
      ['juno', [1, 0.5, 0], [228, 170, 51]],
      ['aden', [1, 0.5, 0], [236, 93, 50]],
      ['reyes', [0.5, 0.25, 0.75], [156, 111, 173]],
      ['cinema_blue', [0, 0, 0], [26, 26, 26]],
      ['cinema_blue', [1, 0, 0], [254, 27, 27]],
      ['cinema_red', [1, 0, 0], [255, 27, 27]],
      ['tokyo', [1, 0, 0], [121, 121, 121]],
      ['tritone', [0, 0, 0], [3, 30, 46]],
      ['tritone', [1, 1, 1], [255, 235, 197]],
      ['melbourne', [1, 0, 0], [250, 75, 76]],
      ['jakarta', [1, 0, 0], [255, 30, 30]],
      // magic 32³ wide strip — pure-channel endpoints pin x=b·32+r, y=g.
      ['magic', [0, 0, 0], [0, 0, 0]],
      ['magic', [1, 1, 1], [254, 251, 249]],
      ['magic', [1, 0, 0], [254, 5, 0]],
      ['magic', [0, 1, 0], [0, 250, 0]],
      ['magic', [0, 0, 1], [0, 0, 250]],
    ];
    for (const [id, input, expected] of goldens) {
      const compiled = compileEffectStack([
        { type: 'filter', id, amount: 1 },
      ]);
      const out = applyColor(compiled.colorOps, input[0]!, input[1]!, input[2]!);
      for (let ch = 0; ch < 3; ch++) {
        expect(
          out[ch],
          `${id}(${input}) ch${ch}`,
        ).toBeCloseTo(expected[ch]! / 255, 2);
      }
    }
  });

  it('filter amount blends a lut recipe through the mix op', () => {
    const half = compileEffectStack([{ type: 'filter', id: 'lark', amount: 0.5 }]);
    const full = compileEffectStack([{ type: 'filter', id: 'lark', amount: 1 }]);
    const [hr] = applyColor(half.colorOps, 1, 0, 0);
    const [fr] = applyColor(full.colorOps, 1, 0, 0);
    expect(hr).toBeCloseTo(1 + (fr - 1) * 0.5, 6);
  });
});
