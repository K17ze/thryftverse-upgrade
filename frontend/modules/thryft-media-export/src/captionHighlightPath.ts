/**
 * captionHighlightPath — per-line joined caption highlight ("highlight" style).
 *
 * Geometry ported from Snapchat's caption background painter (`eF2`, style
 * case 7): each typographic line gets a padded rectangle; adjacent lines whose
 * widths differ by less than a gravity-aware tolerance are snapped toward each
 * other; then a single closed path is traced clockwise around the union —
 * convex corners and concave step-corners both rounded at `cornerRadius`.
 *
 * The output is an SVG path `d` string, so one builder feeds every renderer:
 *   - editor preview:      react-native-svg `<Path d={...}>` (TextLayerContent)
 *   - on-device export:    `Skia.Path.MakeFromSVGString` + drawPath (textRenderer)
 *   - server render:       `<path d>` composited through sharp (creatorTextRenderer)
 *
 * Line rects are supplied by the caller in that renderer's coordinate space —
 * they already include the authored padding. The path is therefore identical
 * for identical line geometry, which is the parity contract.
 */

export interface CaptionLineRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface CaptionHighlightOptions {
  /** Corner radius for both convex and concave corners (Snap: textSize * 0.2). */
  cornerRadius: number;
  /** Text alignment — drives which side a narrower-next-line nudge extends. */
  alignment?: 'left' | 'center' | 'right';
  /** RTL layout flag (Snap `ZFn.d`); when true the nudge flips. */
  rtl?: boolean;
  /**
   * Snap's `textSize * 0.2` unit. The width-snap tolerance is derived from it
   * as `(startGravity || rtl ? 2 : 4) * snapUnit` (eF2 line 209). Adjacent
   * lines whose widths differ by less than that are equalized or nudged so
   * the silhouette reads as one continuous shape instead of a staircase.
   * Pass 0 to disable snapping.
   */
  snapUnit: number;
}

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * Build the joined highlight path for a set of per-line rectangles.
 * Returns an empty string when there is nothing to draw.
 */
export function buildCaptionHighlightPath(lines: CaptionLineRect[], options: CaptionHighlightOptions): string {
  if (lines.length === 0) return '';

  const rects = lines.map((l) => ({ left: l.left, top: l.top, right: l.right, bottom: l.bottom }));
  // Clamp the radius so corners never invert on tiny lines.
  const maxR = rects.reduce((m, r) => Math.min(m, (r.right - r.left) / 2, (r.bottom - r.top) / 2), Infinity);
  const r = Math.max(0, Math.min(options.cornerRadius, maxR));

  const align = options.alignment ?? 'center';
  const rtl = options.rtl ?? false;
  // Snap gravity: `z` = resolved absolute gravity is start/left, `zD` = RTL.
  const z = (align === 'left' && !rtl) || (align === 'right' && rtl);
  const zD = rtl;
  const tolerance = Math.max(0, options.snapUnit) * (z || zD ? 2 : 4);

  // Width-snapping pass (eF2 lines 210-225): near-equal adjacent widths are
  // equalized; a next line slightly wider than its predecessor is nudged
  // outward by 2r on the gravity-determined side(s).
  for (let i = 1; i < rects.length; i++) {
    const prev = rects[i - 1]!;
    const cur = rects[i]!;
    const prevW = prev.right - prev.left;
    const curW = cur.right - cur.left;
    const dw = prevW - curW;
    if (dw > 0 && dw < tolerance) {
      cur.left = prev.left;
      cur.right = prev.right;
    } else if (dw < 0 && -dw < tolerance) {
      if (z || !zD) cur.right = prev.right + 2 * r;
      if (zD || !z) cur.left = prev.left - 2 * r;
    }
  }

  const arc = (convex: boolean, x: number, y: number) => `A${round(r)} ${round(r)} 0 0 ${convex ? 1 : 0} ${round(x)} ${round(y)}`;
  const parts: string[] = [];

  const first = rects[0]!;
  // Top edge + top-right convex corner.
  parts.push(`M${round(first.left + r)} ${round(first.top)}`);
  parts.push(`L${round(first.right - r)} ${round(first.top)}`);
  parts.push(arc(true, first.right, first.top + r));

  // Right edge, top → bottom.
  for (let i = 0; i < rects.length; i++) {
    const cur = rects[i]!;
    if (i < rects.length - 1) {
      const next = rects[i + 1]!;
      if (next.right === cur.right) {
        parts.push(`L${round(cur.right)} ${round(cur.bottom)}`);
      } else if (next.right > cur.right) {
        // Next line wider: concave step out, then convex corner onto its edge.
        parts.push(`L${round(cur.right)} ${round(next.top - r)}`);
        parts.push(arc(false, cur.right + r, next.top));
        parts.push(`L${round(next.right - r)} ${round(next.top)}`);
        parts.push(arc(true, next.right, next.top + r));
      } else {
        // Next line narrower: convex corner in, then concave step down.
        parts.push(`L${round(cur.right)} ${round(cur.bottom - r)}`);
        parts.push(arc(true, cur.right - r, cur.bottom));
        parts.push(`L${round(next.right + r)} ${round(cur.bottom)}`);
        parts.push(arc(false, next.right, cur.bottom + r));
      }
    } else {
      parts.push(`L${round(cur.right)} ${round(cur.bottom - r)}`);
      parts.push(arc(true, cur.right - r, cur.bottom));
    }
  }

  // Bottom edge + bottom-left convex corner.
  const last = rects[rects.length - 1]!;
  parts.push(`L${round(last.left + r)} ${round(last.bottom)}`);
  parts.push(arc(true, last.left, last.bottom - r));

  // Left edge, bottom → top.
  for (let i = rects.length - 1; i >= 0; i--) {
    const cur = rects[i]!;
    if (i > 0) {
      const upper = rects[i - 1]!;
      if (upper.left === cur.left) {
        parts.push(`L${round(cur.left)} ${round(cur.top)}`);
      } else if (upper.left < cur.left) {
        // Upper line wider: concave step up, then convex corner onto its edge.
        parts.push(`L${round(cur.left)} ${round(upper.bottom + r)}`);
        parts.push(arc(false, cur.left - r, upper.bottom));
        parts.push(`L${round(upper.left + r)} ${round(upper.bottom)}`);
        parts.push(arc(true, upper.left, upper.bottom - r));
      } else {
        // Upper line narrower: convex corner in, then concave step up.
        parts.push(`L${round(cur.left)} ${round(cur.top + r)}`);
        parts.push(arc(true, cur.left + r, cur.top));
        parts.push(`L${round(upper.left - r)} ${round(cur.top)}`);
        parts.push(arc(false, upper.left, cur.top - r));
      }
    } else {
      parts.push(`L${round(cur.left)} ${round(cur.top + r)}`);
      parts.push(arc(true, cur.left + r, cur.top));
    }
  }

  parts.push('Z');
  return parts.join(' ');
}
