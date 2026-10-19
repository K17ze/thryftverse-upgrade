/**
 * Image fit geometry — how a source image is placed into a destination rect.
 *
 * These two functions were local to `index.ts`, which is where the media layers
 * are painted. A music sticker now needs the same maths: its album tile is a
 * 40pt square that the artwork is cover-cropped into, exactly as a photo layer's
 * frame is (`MusicLayerContent.tsx:31-43` uses `contentFit="cover"` on the same
 * URL). Two copies of a crop calculation is how one of them drifts, and the crop
 * is the part an export can get wrong without anyone seeing it until the frame is
 * saved.
 *
 * Pure arithmetic with no Skia and no application imports, so it can be read and
 * reasoned about the way the other geometry tables in this module are.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Compute the source crop rect for cover-fitting an image into a target
 * rectangle (like CSS `object-fit: cover`), optionally shifted by a focal
 * point so the subject stays in frame.
 */
export function coverSrcRect(
  srcW: number,
  srcH: number,
  destW: number,
  destH: number,
  focal?: { x: number; y: number },
): { x: number; y: number; width: number; height: number } {
  const srcRatio = srcW / srcH;
  const destRatio = destW / destH;
  let cropW: number;
  let cropH: number;
  if (srcRatio > destRatio) {
    cropH = srcH;
    cropW = Math.round(srcH * destRatio);
  } else {
    cropW = srcW;
    cropH = Math.round(srcW / destRatio);
  }
  // Default focal point is center (0.5, 0.5).
  const fx = focal ? focal.x : 0.5;
  const fy = focal ? focal.y : 0.5;
  const x = clamp(Math.round((srcW - cropW) * fx), 0, srcW - cropW);
  const y = clamp(Math.round((srcH - cropH) * fy), 0, srcH - cropH);
  return { x, y, width: cropW, height: cropH };
}

/**
 * Compute the destination rect for contain-fitting an image (letterbox,
 * centered within the target rect).
 */
export function containDestRect(
  srcW: number,
  srcH: number,
  destX: number,
  destY: number,
  destW: number,
  destH: number,
): { x: number; y: number; width: number; height: number } {
  const srcRatio = srcW / srcH;
  const destRatio = destW / destH;
  let w: number;
  let h: number;
  if (srcRatio > destRatio) {
    w = destW;
    h = Math.round(destW / srcRatio);
  } else {
    h = destH;
    w = Math.round(destH * srcRatio);
  }
  return {
    x: destX + Math.round((destW - w) / 2),
    y: destY + Math.round((destH - h) / 2),
    width: w,
    height: h,
  };
}
