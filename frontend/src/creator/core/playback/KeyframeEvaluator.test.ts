import { describe, expect, it } from 'vitest';
import { evaluateKeyframes, evaluateAllKeyframes } from './KeyframeEvaluator';
import type { Keyframe } from './KeyframeTypes';

function kf(
  id: string,
  timeMs: number,
  value: number,
  overrides: Partial<Keyframe> = {},
): Keyframe {
  return {
    id,
    layerId: 'layer_1',
    property: 'scale',
    timeMs,
    value,
    easing: 'linear',
    ...overrides,
  };
}

describe('evaluateKeyframes', () => {
  it('returns null for empty input and for tracks with no matching property', () => {
    expect(evaluateKeyframes([], 500, 'scale')).toBeNull();
    const opacityOnly = [kf('k1', 0, 1, { property: 'opacity' })];
    expect(evaluateKeyframes(opacityOnly, 500, 'scale')).toBeNull();
  });

  it('holds the first value before the first keyframe and the last after the last', () => {
    const track = [kf('a', 1000, 2), kf('b', 3000, 4)];
    expect(evaluateKeyframes(track, 0, 'scale')).toBe(2);
    expect(evaluateKeyframes(track, 5000, 'scale')).toBe(4);
    expect(evaluateKeyframes(track, 2000, 'scale')).toBeCloseTo(3);
  });

  it('evaluates a single-keyframe track as a constant', () => {
    expect(evaluateKeyframes([kf('only', 500, 1.5)], 0, 'scale')).toBe(1.5);
    expect(evaluateKeyframes([kf('only', 500, 1.5)], 9999, 'scale')).toBe(1.5);
  });

  it('sorts a fully reversed track before evaluating', () => {
    const reversed = [kf('b', 3000, 4), kf('a', 1000, 2), kf('c', 5000, 6)];
    expect(evaluateKeyframes(reversed, 2000, 'scale')).toBeCloseTo(3);
    expect(evaluateKeyframes(reversed, 4000, 'scale')).toBeCloseTo(5);
  });

  it('sorts a partially-unsorted track — regression for endpoint-only detection', () => {
    // [0, 2000, 1000] is neither reversed (first < last) nor sorted. The
    // previous endpoint check let it through unsorted, so the segment scan
    // matched the (0→2000) pair for t=1500 and returned 4.0 instead of the
    // correct (1000→2000) segment's 4.5.
    const partial = [
      kf('a', 0, 1),
      kf('b', 2000, 5),
      kf('c', 1000, 4),
    ];
    expect(evaluateKeyframes(partial, 1500, 'scale')).toBeCloseTo(4.5);
    expect(evaluateKeyframes(partial, 500, 'scale')).toBeCloseTo(2.5);
    expect(evaluateKeyframes(partial, 2500, 'scale')).toBe(5);
  });

  it('applies the segment-end (after) keyframe easing to the interpolation', () => {
    // Convention: a keyframe's easing describes the segment that ENDS at
    // it — evaluateKeyframes applies `after.easing` to the before→after
    // segment. ease-in quad at t=0.5 → 0.25 eased progress → value 0.25.
    const eased = [
      kf('a', 0, 0, { property: 'opacity', easing: 'linear' }),
      kf('b', 1000, 1, { property: 'opacity', easing: 'ease-in' }),
    ];
    expect(evaluateKeyframes(eased, 500, 'opacity')).toBeCloseTo(0.25);
  });
});

describe('evaluateAllKeyframes', () => {
  it('evaluates every keyed property on a mixed track', () => {
    const track: Keyframe[] = [
      kf('s1', 0, 1, { property: 'scale' }),
      kf('s2', 1000, 2, { property: 'scale' }),
      kf('o1', 0, 0, { property: 'opacity' }),
      kf('o2', 1000, 1, { property: 'opacity' }),
    ];
    const atMid = evaluateAllKeyframes(track, 500);
    expect(atMid.scale).toBeCloseTo(1.5);
    expect(atMid.opacity).toBeCloseTo(0.5);
    expect(atMid.rotation).toBeUndefined();
  });
});
