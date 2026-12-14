/**
 * Spatial color sampling — the pixel-accurate core of the creator
 * eyedropper (spec 04_COLOR_SYSTEM_ZERO_GAP §3).
 *
 * Pure and device-free by design: a snapshot is an RGBA byte buffer plus
 * its dimensions, and the sampler maps a point on the rendered surface to
 * the exact source pixel under it. The rendered surface draws the decoded
 * image with a contain fit (centered, letterboxed); this module applies
 * the same fit so the pixel read under the finger is the pixel on screen —
 * no interpolation, no resampling. Acceptance contract: sampled channel
 * values equal the rendered pixel within 1/255 per channel, i.e. exactly,
 * at every sampled point (see __tests__/spatialSampling.test.ts).
 *
 * Skia stays out of this file on purpose: the decode lives in the
 * Eyedropper (defensive namespace load, the MediaPalette pattern) so the
 * color module chain remains loadable in harnesses without the native
 * Skia runtime.
 */

import { rgb255 } from './ColorMath';
import type { CreatorColor } from './ColorTypes';

/**
 * The composition media the spatial sampler samples. `frameMs` is the
 * currently displayed frame time for video sources — the sampler seeks the
 * decoder to it so the sampled frame is the frame the canvas shows, never
 * frame zero or a thumbnail.
 */
export interface SamplingSource {
  /** The media to sample. */
  uri: string;
  kind: 'image' | 'video';
  /** Video only: the currently displayed frame time in ms. */
  frameMs?: number;
}

/** A decoded image as raw RGBA bytes — row-major, top-left origin. */
export interface PixelSnapshot {
  /** 4 bytes per pixel (R, G, B, A), `width * height * 4` bytes long. */
  pixels: Uint8Array;
  width: number;
  height: number;
}

/** One sampled pixel in 0–255 channel values. */
export interface SampledPixel {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface SnapshotSampler {
  /**
   * Map a point in rendered-surface coordinates (dp, top-left origin) to
   * the source pixel it displays, or null when the point falls in the
   * letterbox or outside the surface.
   */
  viewToImage(viewX: number, viewY: number): { x: number; y: number } | null;
  /**
   * The exact source pixel under a surface point — the byte at the mapped
   * location, never an interpolated blend. Null in the letterbox.
   */
  sampleAt(viewX: number, viewY: number): SampledPixel | null;
}

/**
 * Build a sampler for a snapshot rendered into a `surfaceWidth ×
 * surfaceHeight` dp surface with a contain fit (the whole image visible,
 * centered). Throws on a structurally invalid snapshot — a wrong-length
 * buffer or non-positive dimensions is a programming error, never a
 * runtime state to paper over.
 */
export function createSnapshotSampler(
  snapshot: PixelSnapshot,
  surfaceWidth: number,
  surfaceHeight: number,
): SnapshotSampler {
  const { pixels, width, height } = snapshot;
  if (width <= 0 || height <= 0) {
    throw new Error('snapshot dimensions must be positive');
  }
  if (pixels.length !== width * height * 4) {
    throw new Error(
      `snapshot buffer length ${pixels.length} does not match ${width}x${height} RGBA`,
    );
  }
  if (surfaceWidth <= 0 || surfaceHeight <= 0) {
    throw new Error('surface dimensions must be positive');
  }

  // Contain fit: uniform scale so the whole image fits, centered on both
  // axes. This is the same mapping the rendered surface uses, which is
  // what makes the read under the finger the pixel on screen.
  const scale = Math.min(surfaceWidth / width, surfaceHeight / height);
  const offsetX = (surfaceWidth - width * scale) / 2;
  const offsetY = (surfaceHeight - height * scale) / 2;

  const viewToImage = (viewX: number, viewY: number): { x: number; y: number } | null => {
    // Outside the drawn image extent (letterbox or beyond the surface):
    // there is no pixel under the finger — report null, never a clamp.
    if (
      viewX < offsetX || viewX >= offsetX + width * scale ||
      viewY < offsetY || viewY >= offsetY + height * scale
    ) {
      return null;
    }
    return {
      x: (viewX - offsetX) / scale,
      y: (viewY - offsetY) / scale,
    };
  };

  const sampleAt = (viewX: number, viewY: number): SampledPixel | null => {
    const image = viewToImage(viewX, viewY);
    if (!image) return null;
    // floor, not round: the pixel whose area contains the point. For any
    // image coordinate in [0, dim) the floor lands in [0, dim-1], so the
    // read is always in bounds without a clamp.
    const px = Math.floor(image.x);
    const py = Math.floor(image.y);
    const offset = (py * width + px) * 4;
    return {
      r: pixels[offset]!,
      g: pixels[offset + 1]!,
      b: pixels[offset + 2]!,
      a: pixels[offset + 3]!,
    };
  };

  return { viewToImage, sampleAt };
}

/** Convert a sampled pixel to the canonical 0..1 CreatorColor. */
export function sampledPixelToColor(pixel: SampledPixel): CreatorColor {
  return rgb255(pixel.r, pixel.g, pixel.b, pixel.a);
}
