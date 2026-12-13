/**
 * Auto-adjust truthfulness contract (AGENTS.md §11).
 *
 * `computeAutoAdjust` does real pixel analysis when the platform can read
 * pixels, and silently substitutes a hand-tuned curated preset when it
 * cannot. The two outcomes must not look the same to the caller: presenting
 * the preset as "Auto" — as though the photo had been measured — is a
 * fabricated capability, the same class of lie as a success state asserted
 * without a server response.
 *
 * The truth therefore travels in the return value. This suite pins both
 * halves: a real analysis reports `realAnalysis: true`, an unavailable
 * pipeline reports `false` alongside the preset, and neither outcome leaks
 * into the other — which is what the previous module-level
 * "was the last call real?" flag could not guarantee when the poster and
 * Look composers shared it.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const harness = vi.hoisted(() => ({
  /** When true the resize step throws, simulating a platform that cannot
   *  produce pixels for analysis. */
  pipelineFails: false,
  /** Raw RGBA bytes handed back by the Skia read. */
  pixels: new Uint8Array(4 * 4),
}));

vi.mock('@shopify/react-native-skia', () => ({
  ColorType: { BGRA_8888: 5 },
  Skia: {
    Data: { fromURI: vi.fn(async () => ({})) },
    Image: {
      MakeImageFromEncoded: vi.fn(() => ({
        width: () => 2,
        height: () => 2,
        getImageInfo: () => ({ colorType: 5 }),
        readPixels: () => harness.pixels,
      })),
    },
  },
}));

vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { PNG: 'png' },
  ImageManipulator: {
    manipulate: vi.fn(() => {
      if (harness.pipelineFails) throw new Error('manipulator unavailable');
      return {
        resize: vi.fn(),
        renderAsync: vi.fn(async () => ({
          saveAsync: vi.fn(async () => ({ uri: 'file:///resized.png' })),
          release: vi.fn(),
        })),
        release: vi.fn(),
      };
    }),
  },
}));

import { computeAutoAdjust, isFallbackPreset } from '../AutoAdjust';

describe('computeAutoAdjust truthfulness', () => {
  beforeEach(() => {
    harness.pipelineFails = false;
    // A dim, slightly blue frame — enough signal for the analysis path to
    // produce content-aware values rather than zeros.
    harness.pixels = new Uint8Array([
      40, 30, 60, 255, 50, 40, 70, 255,
      45, 35, 65, 255, 55, 45, 75, 255,
    ]);
  });

  it('reports real analysis when the pipeline produced pixels', async () => {
    const result = await computeAutoAdjust('file:///photo.jpg');
    expect(result.realAnalysis).toBe(true);
    expect(result.node.type).toBe('adjust');
  });

  it('reports the curated preset — and says so — when analysis is unavailable', async () => {
    harness.pipelineFails = true;
    const result = await computeAutoAdjust('file:///photo.jpg');
    // The load-bearing assertion: the caller can now tell the difference and
    // label the control "Enhance" instead of "Auto".
    expect(result.realAnalysis).toBe(false);
    expect(isFallbackPreset(result.node)).toBe(true);
  });

  it('does not let one outcome leak into the next call', async () => {
    harness.pipelineFails = true;
    const fallback = await computeAutoAdjust('file:///a.jpg');
    expect(fallback.realAnalysis).toBe(false);

    harness.pipelineFails = false;
    const real = await computeAutoAdjust('file:///b.jpg');
    // Under a shared module-level flag this ordering still passed; the
    // regression this guards is the reverse — a real analysis being
    // reported as a fallback because some other composer's call failed.
    expect(real.realAnalysis).toBe(true);
  });

  // The composers label the control from the DOCUMENT, not from call memory:
  // `autoAdjustWasReal` resets to null on relaunch, so a draft reopened with
  // a preset still on the layer would be labelled "Auto" — claiming an
  // analysis that ran in a previous session. `isFallbackPreset` is the
  // durable half of that answer, so it has to actually distinguish the two.
  it('tells a measured node apart from the curated preset by value', async () => {
    harness.pipelineFails = false;
    const real = await computeAutoAdjust('file:///real.jpg');
    harness.pipelineFails = true;
    const preset = await computeAutoAdjust('file:///preset.jpg');

    expect(isFallbackPreset(preset.node)).toBe(true);
    expect(isFallbackPreset(real.node)).toBe(false);
  });
});