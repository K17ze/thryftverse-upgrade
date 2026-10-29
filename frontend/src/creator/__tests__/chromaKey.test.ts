/**
 * chromaKey maths — the shared keying contract every renderer resolves.
 * Covers the IG-derived CbCr distance metric, the tolerance/feather
 * parameter mapping, the despill clamp, the raster keying pass and the
 * FFmpeg translation. The SkSL shader mirrors keyPixel line-for-line —
 * these tests pin the maths both sides implement.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDespill,
  CHROMA_KEY_SKSL,
  chromaDistance,
  chromaKeyAlpha,
  chromaKeyUniformArray,
  chromaKeyUniforms,
  DEFAULT_DESPILL,
  ffmpegChromaKeyFilters,
  keyPixel,
  keyRgbaBuffer,
  parseKeyColorHex,
  resolveChromaKeyParams,
  rgbToChroma,
} from '../../../modules/thryft-media-export/src/chromaKey';

const GREEN = { keyColor: '#00ff00', tolerance: 0.4, feather: 2 };

describe('rgbToChroma', () => {
  it('maps pure green into IG\'s BT.601 chroma coordinates', () => {
    const [cb, cr] = rgbToChroma(0, 1, 0);
    expect(cb).toBeCloseTo(0.169, 3);
    expect(cr).toBeCloseTo(0.081, 3);
  });

  it('collapses achromatic colours to the chroma origin (0.5, 0.5)', () => {
    for (const v of [0, 0.25, 0.5, 0.9, 1]) {
      const [cb, cr] = rgbToChroma(v, v, v);
      expect(cb).toBeCloseTo(0.5, 5);
      expect(cr).toBeCloseTo(0.5, 5);
    }
  });
});

describe('parseKeyColorHex', () => {
  it('parses six- and three-digit hex into normalized RGB', () => {
    expect(parseKeyColorHex('#00ff00')).toEqual({ r: 0, g: 1, b: 0 });
    const c = parseKeyColorHex('#f00');
    expect(c.r).toBeCloseTo(1, 5);
    expect(c.g).toBeCloseTo(0, 5);
    expect(c.b).toBeCloseTo(0, 5);
  });

  it('falls back to green on malformed input — never achromatic', () => {
    expect(parseKeyColorHex('not-a-color')).toEqual({ r: 0, g: 1, b: 0 });
    expect(parseKeyColorHex('#zzzzzz')).toEqual({ r: 0, g: 1, b: 0 });
  });
});

describe('resolveChromaKeyParams — sheet param mapping', () => {
  it('maps tolerance monotonically onto the chroma-distance threshold', () => {
    const t = (v: number) =>
      resolveChromaKeyParams({ ...GREEN, tolerance: v }).threshold;
    expect(t(0)).toBeGreaterThan(0);
    expect(t(0)).toBeLessThan(t(0.2));
    expect(t(0.2)).toBeLessThan(t(0.4));
    expect(t(0.4)).toBeLessThan(t(0.6));
    expect(t(0.6)).toBeLessThan(t(1));
    // The default sheet value keys a real green screen but spares skin
    // tones (~0.58 chroma distance from green).
    expect(t(0.4)).toBeLessThan(0.58);
  });

  it('maps feather monotonically onto the edge ramp, never zero', () => {
    const s = (v: number) =>
      resolveChromaKeyParams({ ...GREEN, feather: v }).softness;
    expect(s(0)).toBeGreaterThan(0);
    expect(s(0)).toBeLessThan(s(1));
    expect(s(1)).toBeLessThan(s(2));
    expect(s(2)).toBeLessThan(s(4));
    expect(s(4)).toBeLessThan(s(8));
  });

  it('defaults despill to DEFAULT_DESPILL when the field is absent', () => {
    expect(resolveChromaKeyParams(GREEN).despill).toBe(DEFAULT_DESPILL);
    expect(resolveChromaKeyParams({ ...GREEN, despill: 0.5 }).despill).toBe(0.5);
    expect(resolveChromaKeyParams({ ...GREEN, despill: 5 }).despill).toBe(1);
  });

  it('selects the key colour\'s dominant channel as the despill axis', () => {
    expect(resolveChromaKeyParams(GREEN).despillAxis).toEqual([0, 1, 0]);
    expect(
      resolveChromaKeyParams({ ...GREEN, keyColor: '#0000ff' }).despillAxis,
    ).toEqual([0, 0, 1]);
    expect(
      resolveChromaKeyParams({ ...GREEN, keyColor: '#ff0000' }).despillAxis,
    ).toEqual([1, 0, 0]);
  });

  it('carries no despill axis for achromatic keys', () => {
    const p = resolveChromaKeyParams({ ...GREEN, keyColor: '#000000' });
    expect(p.despillAxis).toEqual([0, 0, 0]);
  });
});

describe('chromaKeyAlpha', () => {
  const p = resolveChromaKeyParams(GREEN);
  it('keys out pixels at or below the threshold', () => {
    expect(chromaKeyAlpha(0, p)).toBe(0);
    expect(chromaKeyAlpha(p.threshold, p)).toBe(0);
  });
  it('keeps pixels beyond threshold + softness', () => {
    expect(chromaKeyAlpha(p.threshold + p.softness, p)).toBeCloseTo(1, 10);
    expect(chromaKeyAlpha(p.threshold + p.softness + 0.4, p)).toBe(1);
  });
  it('ramps smoothly through the feather window', () => {
    const mid = chromaKeyAlpha(p.threshold + p.softness / 2, p);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});

describe('applyDespill — dominant-channel clamp', () => {
  const p = resolveChromaKeyParams({ ...GREEN, despill: 1 });
  it('clamps the dominant channel to the strongest sibling', () => {
    // Green spill on a neutral edge pixel: g exceeds both r and b.
    const [r, g, b] = applyDespill(0.4, 0.7, 0.3, p);
    expect(g).toBeCloseTo(0.4, 5); // g clamped to max(r, b)
    expect(r).toBeCloseTo(0.4, 5);
    expect(b).toBeCloseTo(0.3, 5);
  });
  it('leaves pixels without dominant-channel excess untouched', () => {
    const [r, g, b] = applyDespill(0.8, 0.5, 0.6, p);
    expect([r, g, b]).toEqual([0.8, 0.5, 0.6]);
  });
  it('scales the clamp by the despill amount', () => {
    const half = resolveChromaKeyParams({ ...GREEN, despill: 0.5 });
    const [, g] = applyDespill(0.4, 0.7, 0.3, half);
    expect(g).toBeCloseTo(0.55, 5); // halfway toward the clamp
  });
  it('is a no-op for achromatic keys and despill 0', () => {
    const black = resolveChromaKeyParams({ ...GREEN, keyColor: '#000000' });
    expect(applyDespill(0.4, 0.7, 0.3, black)).toEqual([0.4, 0.7, 0.3]);
    const off = resolveChromaKeyParams({ ...GREEN, despill: 0 });
    expect(applyDespill(0.4, 0.7, 0.3, off)).toEqual([0.4, 0.7, 0.3]);
  });
});

describe('keyPixel / keyRgbaBuffer', () => {
  const p = resolveChromaKeyParams(GREEN);

  it('fully keys out the key colour itself', () => {
    const [, , , a] = keyPixel(0, 1, 0, 1, p);
    expect(a).toBe(0);
  });

  it('keeps chroma-distant pixels opaque', () => {
    // Skin tone — far from green in chroma space.
    const [, , , a] = keyPixel(0.85, 0.65, 0.55, 1, p);
    expect(a).toBe(1);
  });

  it('despills surviving pixels but keeps their alpha decision on source chroma', () => {
    // A pixel just outside the key boundary with green spill: despill
    // corrects its colour while the alpha ramp decides on source chroma.
    const spill = keyPixel(0.4, 0.7, 0.3, 1, p);
    expect(spill[3]).toBeGreaterThan(0); // survives the key
    expect(spill[1]).toBeLessThanOrEqual(Math.max(0.4, 0.3) + 1e-6);
  });

  it('keys the backdrop even though despill would recolour it', () => {
    // Full despill would turn pure green black — the alpha must still be
    // decided on the source chroma or the backdrop would survive.
    const [, , , a] = keyPixel(0, 1, 0, 1, p);
    expect(a).toBe(0);
  });

  it('multiplies source alpha through the key ramp', () => {
    const [, , , a] = keyPixel(0.85, 0.65, 0.55, 0.5, p);
    expect(a).toBeCloseTo(0.5, 5);
  });

  it('keys a byte raster in place', () => {
    const buf = new Uint8Array([
      0, 255, 0, 255, // pure green → gone
      217, 166, 140, 255, // skin-ish → kept
    ]);
    keyRgbaBuffer(buf, p);
    expect(buf[3]).toBe(0);
    expect(buf[7]).toBe(255);
  });
});

describe('SkSL + uniform contract', () => {
  it('declares uniforms in the order chromaKeyUniformArray emits', () => {
    const decls = [
      'uniform float2 keyCbCr;',
      'uniform float threshold;',
      'uniform float softness;',
      'uniform float despill;',
      'uniform float3 despillAxis;',
    ];
    let at = -1;
    for (const d of decls) {
      const i = CHROMA_KEY_SKSL.indexOf(d);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    const arr = chromaKeyUniformArray(GREEN);
    // 2 (keyCbCr) + 1 + 1 + 1 + 3 (axis) = 8 floats.
    expect(arr).toHaveLength(8);
  });

  it('uniform map and flat array agree on values', () => {
    const p = resolveChromaKeyParams(GREEN);
    const map = chromaKeyUniforms(GREEN);
    const arr = chromaKeyUniformArray(GREEN);
    expect(map['keyCbCr']).toEqual([p.keyCb, p.keyCr]);
    expect(map['threshold']).toBe(p.threshold);
    expect(map['softness']).toBe(p.softness);
    expect(map['despill']).toBe(p.despill);
    expect(map['despillAxis']).toEqual([0, 1, 0]);
    expect(arr).toEqual([
      p.keyCb, p.keyCr, p.threshold, p.softness, p.despill, 0, 1, 0,
    ]);
  });
});

describe('ffmpegChromaKeyFilters', () => {
  it('maps tolerance/feather into chromakey similarity/blend', () => {
    const [key] = ffmpegChromaKeyFilters(GREEN);
    expect(key).toMatch(/^chromakey=0x00FF00:similarity=\d+\.\d+:blend=\d+\.\d+$/);
    const sim = (v: number) =>
      Number(/similarity=(\d+\.\d+)/.exec(ffmpegChromaKeyFilters({ ...GREEN, tolerance: v })[0]!)?.[1]);
    expect(sim(0.2)).toBeLessThan(sim(0.4));
    expect(sim(0.4)).toBeLessThan(sim(0.6));
  });

  it('appends despill for green/blue-dominant keys only', () => {
    expect(ffmpegChromaKeyFilters(GREEN)).toContain('despill=type=green');
    expect(
      ffmpegChromaKeyFilters({ ...GREEN, keyColor: '#0000ff' }),
    ).toContain('despill=type=blue');
    // FFmpeg's despill vocabulary ends at green/blue — red and achromatic
    // keys honestly carry no filter rather than faking parity.
    expect(
      ffmpegChromaKeyFilters({ ...GREEN, keyColor: '#ff0000' }),
    ).toHaveLength(1);
    expect(
      ffmpegChromaKeyFilters({ ...GREEN, keyColor: '#000000' }),
    ).toHaveLength(1);
    // Despill 0 emits no despill filter.
    expect(ffmpegChromaKeyFilters({ ...GREEN, despill: 0 })).toHaveLength(1);
  });

  it('encodes the authored key colour as the chromakey target', () => {
    const [key] = ffmpegChromaKeyFilters({ ...GREEN, keyColor: '#123456' });
    expect(key).toContain('chromakey=0x123456');
  });
});

describe('chromaDistance sanity', () => {
  it('green vs skin tone sits beyond the default threshold', () => {
    const key = rgbToChroma(0, 1, 0);
    const skin = rgbToChroma(0.85, 0.65, 0.55);
    const d = chromaDistance(skin[0], skin[1], key[0], key[1]);
    const p = resolveChromaKeyParams(GREEN);
    expect(d).toBeGreaterThan(p.threshold);
  });
});
