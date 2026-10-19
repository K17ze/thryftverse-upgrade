/**
 * frameMetrics tests — verified against real encoded pixels.
 *
 * PNG round-trips through pngjs exercise the actual assertion the W46-02
 * device harness will make: encode a frame, decode the output, compare
 * decoded pixels to the reference. Lossless PNG must score perfectly;
 * degraded frames must fail floors. A metric that can't distinguish
 * these is useless as a quality gate.
 */
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { frameQuality, psnr, ssim } from './frameMetrics';

const W = 32;
const H = 32;

/** Deterministic gradient reference frame — has real structure for SSIM. */
function gradientFrame(): Uint8Array {
  const px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      px[i] = (x * 8) % 256;
      px[i + 1] = (y * 8) % 256;
      px[i + 2] = ((x + y) * 4) % 256;
      px[i + 3] = 255;
    }
  }
  return px;
}

function encodePng(px: Uint8Array): Buffer {
  const png = new PNG({ width: W, height: H });
  Buffer.from(px).copy(png.data);
  return PNG.sync.write(png);
}

function decodePng(buf: Buffer): Uint8Array {
  return new Uint8Array(PNG.sync.read(buf).data);
}

describe('psnr', () => {
  it('returns Infinity for identical frames', () => {
    const frame = gradientFrame();
    expect(psnr(frame, frame.slice())).toBe(Infinity);
  });

  it('drops as error grows', () => {
    const ref = gradientFrame();
    const noisy = ref.slice();
    for (let i = 0; i < noisy.length; i += 4) {
      noisy[i] = Math.min(255, noisy[i] + 10); // +10 red shift
    }
    const heavy = ref.slice();
    for (let i = 0; i < heavy.length; i += 4) {
      heavy[i] = Math.min(255, heavy[i] + 60);
    }
    const mild = psnr(noisy, ref);
    const severe = psnr(heavy, ref);
    // Clamping at 255 caps the error on near-max pixels, so bounds stay
    // loose — the property under test is monotonic degradation.
    expect(mild).toBeGreaterThan(severe);
    expect(mild).toBeGreaterThan(20);
    expect(Number.isFinite(severe)).toBe(true);
  });

  it('rejects mismatched buffer sizes', () => {
    expect(() => psnr(new Uint8Array(16), new Uint8Array(32))).toThrow();
  });
});

describe('ssim', () => {
  it('scores 1 for identical frames', () => {
    const frame = gradientFrame();
    expect(ssim(frame, frame.slice(), W, H)).toBeCloseTo(1, 10);
  });

  it('drops below 1 when structure changes', () => {
    const ref = gradientFrame();
    const degraded = ref.slice();
    // Destroy structure in one window: replace an 8×8 block with noise.
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const i = (y * W + x) * 4;
        degraded[i] = (x * 37 + y * 91) % 256;
        degraded[i + 1] = (x * 53 + y * 17) % 256;
        degraded[i + 2] = (x * 11 + y * 71) % 256;
      }
    }
    const score = ssim(degraded, ref, W, H);
    expect(score).toBeLessThan(0.99);
    expect(score).toBeGreaterThan(0.8);
  });

  it('handles frames smaller than one window', () => {
    const small = new Uint8Array(4 * 4 * 4).fill(200);
    expect(ssim(small, small.slice(), 4, 4)).toBeCloseTo(1, 10);
  });
});

describe('frameQuality', () => {
  it('PNG encode→decode round-trip passes a strict floor', () => {
    // This is the W46-02 harness shape: encode, decode the bytes that
    // were actually produced, compare pixels — not bytes.
    const ref = gradientFrame();
    const decoded = decodePng(encodePng(ref));
    const result = frameQuality(decoded, ref, W, H, {
      minPsnrDb: 45,
      minSsim: 0.98,
    });
    expect(result.psnrDb).toBe(Infinity);
    expect(result.ssim).toBeCloseTo(1, 10);
    expect(result.pass).toBe(true);
  });

  it('fails when decoded pixels diverge past the floor', () => {
    const ref = gradientFrame();
    const wrong = ref.slice();
    for (let i = 0; i < wrong.length; i += 4) {
      wrong[i + 2] = 255 - wrong[i + 2]; // inverted blue channel
    }
    const result = frameQuality(wrong, ref, W, H, {
      minPsnrDb: 45,
      minSsim: 0.98,
    });
    expect(result.pass).toBe(false);
  });
});
