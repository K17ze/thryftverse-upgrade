/**
 * DrawingBrushes — parametric brush metadata for the drawing workspace.
 *
 * Snap parity (§A.4 `brushMetadata`/`brushStroke`/`brushes`): every selectable
 * brush is a data record — label, size range, default size and opacity, and
 * which tool-surface controls apply — instead of literals scattered through
 * the toolbar, the tool panel and the workspace. Raster behaviour (blend
 * passes, caps, per-pass width/alpha) stays in the shared rasterizer
 * (`drawingPaintPasses`); this model covers the *authoring* parameters and
 * the chrome a brush exposes.
 *
 * Pure module — no RN imports.
 */
import type { BrushType } from './DrawingTypes';

export interface BrushSpec {
  /** Brush identity — matches `Stroke.brushType` and the draw-layer `tool`. */
  type: BrushType;
  /** Short label for the brush pill (animated pills also carry a live swatch). */
  label: string;
  /** Animated-doodle brushes show a live stroke swatch in the picker
   * instead of a static text label. */
  animated?: boolean;
  /** Authored stroke size slider bounds (pt). */
  minSize: number;
  maxSize: number;
  /** Size the workspace opens with for this brush. */
  defaultSize: number;
  /** Opacity the workspace opens with for this brush (0–100). */
  defaultOpacity: number;
  /** Whether the color palette applies (eraser/emoji ignore stroke color). */
  usesColor: boolean;
  /**
   * Height factor for the size-preview bar — mirrors the rasterizer's
   * dominant-pass width so the preview matches the rendered stroke.
   */
  previewWidthFactor: number;
  /**
   * Alpha factor for the size-preview bar — mirrors the rasterizer's
   * dominant-pass opacity.
   */
  previewAlphaFactor: number;
}

export const BRUSH_SPECS: Record<BrushType, BrushSpec> = {
  pen: {
    type: 'pen',
    label: 'Pen',
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 1,
    previewAlphaFactor: 1,
  },
  marker: {
    type: 'marker',
    label: 'Marker',
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 1,
    previewAlphaFactor: 0.9,
  },
  highlighter: {
    type: 'highlighter',
    label: 'Highlighter',
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 1.8,
    previewAlphaFactor: 0.3,
  },
  neon: {
    type: 'neon',
    label: 'Neon',
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 1,
    previewAlphaFactor: 1,
  },
  glow: {
    type: 'glow',
    label: 'Glow',
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 1,
    previewAlphaFactor: 1,
  },
  chalk: {
    type: 'chalk',
    label: 'Chalk',
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 1,
    previewAlphaFactor: 1,
  },
  // ── Animated doodle family — strokes whose layout animates against the
  // shared timeSec clock (IG `doodle_*` set). The picker renders a live
  // preview swatch per brush, not a static icon.
  wiggle: {
    type: 'wiggle',
    label: 'Wiggle',
    animated: true,
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 1,
    previewAlphaFactor: 1,
  },
  electricity: {
    type: 'electricity',
    label: 'Electric',
    animated: true,
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 0.9,
    previewAlphaFactor: 1,
  },
  glitter: {
    type: 'glitter',
    label: 'Glitter',
    animated: true,
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 0.9,
    previewAlphaFactor: 1,
  },
  water: {
    type: 'water',
    label: 'Water',
    animated: true,
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 85,
    usesColor: true,
    previewWidthFactor: 1.1,
    previewAlphaFactor: 0.85,
  },
  pixelate: {
    type: 'pixelate',
    label: 'Pixel',
    animated: true,
    minSize: 4,
    maxSize: 60,
    defaultSize: 12,
    defaultOpacity: 100,
    usesColor: true,
    previewWidthFactor: 1.4,
    previewAlphaFactor: 1,
  },
  eraser: {
    type: 'eraser',
    label: 'Eraser',
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: false,
    previewWidthFactor: 1,
    previewAlphaFactor: 1,
  },
  emoji: {
    type: 'emoji',
    label: 'Emoji',
    // Emoji stamps are sized by the emoji panel's own sliders — the shared
    // size/opacity rows are replaced, so these bounds are never surfaced.
    minSize: 1,
    maxSize: 50,
    defaultSize: 8,
    defaultOpacity: 100,
    usesColor: false,
    previewWidthFactor: 1,
    previewAlphaFactor: 1,
  },
};

/** Brush pill order — the selectable set, in toolbar order. */
export const SELECTABLE_BRUSHES: readonly BrushSpec[] = [
  BRUSH_SPECS.pen,
  BRUSH_SPECS.marker,
  BRUSH_SPECS.highlighter,
  BRUSH_SPECS.neon,
  BRUSH_SPECS.glow,
  BRUSH_SPECS.chalk,
  // Animated doodle family — live swatch pills (IG `doodle_*` order).
  BRUSH_SPECS.wiggle,
  BRUSH_SPECS.electricity,
  BRUSH_SPECS.glitter,
  BRUSH_SPECS.water,
  BRUSH_SPECS.pixelate,
  BRUSH_SPECS.eraser,
  BRUSH_SPECS.emoji,
];

/** Look up the parametric spec for a brush type. */
export function brushSpec(type: BrushType): BrushSpec {
  return BRUSH_SPECS[type];
}
