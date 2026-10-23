/**
 * Creator text system — web port of
 * modules/thryft-media-export/src/textTypography.ts plus the
 * color-range segmentation of textColorRanges.ts and the
 * CreatorColor → rgba() helper the text renderer consumes.
 *
 * `resolveTextTypography` is THE contract: every renderer of the same
 * document must resolve font size, line height and tracking through
 * the same formula — `size * (canvasWidth / referenceWidth)` — or the
 * same caption breaks across different lines depending on who drew it.
 */

// Authored text coordinates are independent of device density and
// export size. Legacy layers keep their canvas typography until an
// explicit text edit.
export const TEXT_REFERENCE_WIDTH = 360;

/** The inset a text renderer leaves between a text layer's box edge
 *  and the glyphs it lays out inside that box. Shared across the
 *  schema defaults, the on-device exporter and the server renderer —
 *  a caption must wrap at the same width everywhere. */
export const TEXT_BOX_DEFAULTS = { paddingX: 8, paddingY: 4, radius: 4 } as const;

/** One face per text style — the same preset table the native text
 *  system publishes. `fontId` is the bundled-face id; the web maps it
 *  to a CSS family in `creatorFontFamily` below. `compact` and
 *  `squeeze` are treatments of `clean`/`poster`, not faces. */
export const TEXT_STYLES = {
  headline: { fontId: 'Anton_400Regular', size: 28, lineHeight: 1.15, spacing: 0 },
  editorial: { fontId: 'PlayfairDisplay_700Bold', size: 25, lineHeight: 1.2, spacing: 0 },
  clean: { fontId: 'Inter_400Regular', size: 15, lineHeight: 1.35, spacing: 0 },
  compact: { fontId: 'Inter_600SemiBold', size: 11, lineHeight: 1.3, spacing: 0.8 },
  handwritten: { fontId: 'Caveat_400Regular', size: 16, lineHeight: 1.3, spacing: 0 },
  bubble: { fontId: 'Pacifico_400Regular', size: 20, lineHeight: 1.35, spacing: 0 },
  deco: { fontId: 'Lobster_400Regular', size: 18, lineHeight: 1.25, spacing: 0.2 },
  poster: { fontId: 'BebasNeue_400Regular', size: 22, lineHeight: 1.1, spacing: -0.5 },
  squeeze: { fontId: 'BebasNeue_400Regular', size: 14, lineHeight: 1.1, spacing: -0.3 },
  signature: { fontId: 'DancingScript_400Regular', size: 17, lineHeight: 1.4, spacing: 0 },
} as const;
export type CreatorTextStyle = keyof typeof TEXT_STYLES;

export interface TextTypographyPayload {
  textStyle?: string;
  fontFamilyId?: string;
  fontReferenceWidth?: number;
  fontSize?: number;
  lineHeight?: number;
  letterSpacing?: number;
  bold?: boolean;
  italic?: boolean;
}

export function textStyleDefinition(style?: string) {
  if (style && !(style in TEXT_STYLES)) {
    throw new Error('The selected text style is unavailable for rendering.');
  }
  return TEXT_STYLES[(style ?? 'clean') as CreatorTextStyle];
}

export interface ResolvedTextTypography {
  fontId: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  unitScale: number;
  uppercase: boolean;
}

export function resolveTextTypography(
  payload: TextTypographyPayload,
  canvasWidth: number,
  scale = 1,
): ResolvedTextTypography {
  const preset = textStyleDefinition(payload.textStyle);
  const authored = payload.fontReferenceWidth !== undefined;
  const referenceWidth = authored ? payload.fontReferenceWidth! : TEXT_REFERENCE_WIDTH;
  if (!Number.isFinite(referenceWidth) || referenceWidth < 128 || referenceWidth > 10000) {
    throw new Error('Invalid text authoring width');
  }
  const unitScale = (canvasWidth / referenceWidth) * scale;
  let fontId: string = authored ? (payload.fontFamilyId ?? preset.fontId) : preset.fontId;
  if (authored && fontId.startsWith('Inter_')) {
    const weight = payload.bold || fontId.includes('700') ? '700Bold' : fontId.includes('600') ? '600SemiBold' : '400Regular';
    fontId = `Inter_${weight}${payload.italic ? '_Italic' : ''}`;
  } else if (authored && fontId.startsWith('PlayfairDisplay_')) {
    const weight = payload.bold || fontId.includes('700') ? '700Bold' : '400Regular';
    const italic = payload.italic || fontId.endsWith('_Italic');
    fontId = `PlayfairDisplay_${weight}${italic ? '_Italic' : ''}`;
  }
  return {
    fontId,
    fontSize: (authored ? (payload.fontSize ?? preset.size) : preset.size) * unitScale,
    lineHeight: authored ? (payload.lineHeight ?? preset.lineHeight) : preset.lineHeight,
    letterSpacing: (authored ? (payload.letterSpacing ?? preset.spacing) : preset.spacing) * unitScale,
    unitScale,
    uppercase: payload.textStyle === 'compact',
  };
}

// ── Web font mapping ───────────────────────────────────────────────
// The web bundles Inter and Playfair Display (next/font → --font-inter
// / --font-playfair). Creator fontIds not bundled resolve to the
// closest system face so an authored style still reads as its genre —
// condensed display for Anton/Bebas, script for the handwritten set —
// instead of collapsing every caption onto the body face.

/** CSS font-family stack + weight/style for a creator fontId. */
export function creatorFont(fontId: string): {
  fontFamily: string;
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
} {
  const serif = 'var(--font-playfair), Georgia, serif';
  const sans = 'var(--font-inter), ui-sans-serif, system-ui, sans-serif';
  const condensed = "'Arial Narrow', 'Helvetica Neue Condensed', Impact, sans-serif";
  const script = "'Segoe Script', 'Bradley Hand', 'Comic Sans MS', cursive";

  const weight = fontId.includes('700') ? 700 : fontId.includes('600') ? 600 : 400;
  const italic = fontId.includes('Italic') ? ('italic' as const) : ('normal' as const);
  const face = fontId.split('_')[0];
  switch (face) {
    case 'Inter':
      return { fontFamily: sans, fontWeight: weight, fontStyle: italic };
    case 'PlayfairDisplay':
      return { fontFamily: serif, fontWeight: weight, fontStyle: italic };
    case 'Anton':
    case 'BebasNeue':
      return { fontFamily: condensed, fontWeight: 700, fontStyle: 'normal' };
    case 'Caveat':
    case 'Pacifico':
    case 'Lobster':
    case 'DancingScript':
      return { fontFamily: script, fontWeight: 400, fontStyle: 'normal' };
    default:
      return { fontFamily: sans, fontWeight: weight, fontStyle: italic };
  }
}

// ── CreatorColor → CSS ─────────────────────────────────────────────

export interface CreatorColorLike {
  r: number;
  g: number;
  b: number;
  a?: number;
}

/** toRgbaString — CreatorColorMath port. Channels normalize into 0..1
 *  defensively (documents are already validated, but a hand-edited doc
 *  should clamp, not produce an invalid color string). */
export function toRgbaString(color: CreatorColorLike): string {
  const clamp = (v: number | undefined, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
  const r = Math.round(clamp(color.r, 0) * 255);
  const g = Math.round(clamp(color.g, 0) * 255);
  const b = Math.round(clamp(color.b, 0) * 255);
  return `rgba(${r},${g},${b},${clamp(color.a, 1)})`;
}

// ── Text color ranges ──────────────────────────────────────────────
// Compact port of normalizeTextColorRanges + textColorSegments
// (textColorRanges.ts). Ranges carry UTF-16 offsets; overlapping
// ranges resolve by order — the latest authored range wins, matching
// the native segmentation every renderer shares.

interface TextColorRangeLike {
  start: number;
  end: number;
  fill: CreatorColorLike;
}

export interface TextSegment {
  text: string;
  fill?: CreatorColorLike;
}

/** Split text into {text, fill?} spans from authored color ranges.
 *  Ranges are clamped to the text, empty/degenerate ones dropped, and
 *  overlaps resolve to the LAST range in input order. Segments without
 *  a fill fall back to the layer's default color at render. */
export function textColorSegments(
  text: string,
  ranges: readonly TextColorRangeLike[] | undefined,
): TextSegment[] {
  if (!ranges || ranges.length === 0 || text.length === 0) {
    return [{ text }];
  }
  // Winner per boundary — for each position, the last range covering it.
  type Interval = { start: number; end: number; fill: CreatorColorLike; order: number };
  const intervals: Interval[] = ranges
    .map((r, order) => ({
      start: Math.max(0, Math.min(text.length, r.start)),
      end: Math.max(0, Math.min(text.length, r.end)),
      fill: r.fill,
      order,
    }))
    .filter((r) => r.end > r.start);
  if (intervals.length === 0) return [{ text }];

  const bounds = new Set<number>([0, text.length]);
  for (const r of intervals) {
    bounds.add(r.start);
    bounds.add(r.end);
  }
  const sorted = [...bounds].sort((a, b) => a - b);

  const segments: TextSegment[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (end <= start) continue;
    // Latest authored interval covering this span wins.
    let winner: Interval | undefined;
    for (const r of intervals) {
      if (r.start <= start && r.end >= end && (!winner || r.order > winner.order)) {
        winner = r;
      }
    }
    const last = segments[segments.length - 1];
    if (last && last.fill === winner?.fill) {
      last.text += text.slice(start, end);
    } else {
      segments.push({ text: text.slice(start, end), fill: winner?.fill });
    }
  }
  return segments;
}
