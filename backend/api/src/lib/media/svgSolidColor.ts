import sharp from 'sharp';

/** Authored colors are solid paints, never SVG markup or paint-server URLs.
 * Keep generated url(#...) references inside the renderer's own templates.
 * Sharp's CSS color parser validates the same solid-color forms used by its
 * create/background API; no image is decoded or rasterized here. */
export function svgSolidColor(value: unknown, fallback: string, allowNone = false): string {
  const color = value === undefined ? fallback : value;
  if (typeof color !== 'string' || color.length > 128) throw new Error('Invalid authored color');
  const trimmed = color.trim();
  if (allowNone && trimmed === 'none') return trimmed;
  const solidSyntax = /^(?:#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|[a-z]+|(?:rgb|rgba|hsl|hsla)\([0-9+.,%\s-]+\))$/i;
  if (!solidSyntax.test(trimmed)) throw new Error('Authored colors must be solid CSS colors');
  try {
    // Construction validates color syntax synchronously, without toBuffer().
    sharp({ create: { width: 1, height: 1, channels: 4, background: trimmed } });
  } catch {
    throw new Error('Invalid authored color');
  }
  return trimmed;
}
