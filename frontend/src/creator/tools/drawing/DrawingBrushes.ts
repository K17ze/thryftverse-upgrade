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
import type { BrushType } from '../../core/projectStore/composition/drawingTypes';
import { CREATOR_DRAWING_TOOL_CATALOG } from '../../../../../packages/domain/creatorCatalogs';

export interface BrushSpec {
  /** Brush identity — matches `Stroke.brushType` and the draw-layer `tool`. */
  type: BrushType;
  /** i18n key for the brush pill label (animated pills also carry a live swatch). */
  labelKey: string;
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
    labelKey: 'drawing.brushPen',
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
    labelKey: 'drawing.brushMarker',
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
    labelKey: 'drawing.brushHighlighter',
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
    labelKey: 'drawing.brushNeon',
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
    labelKey: 'drawing.brushGlow',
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
    labelKey: 'drawing.brushChalk',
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
    labelKey: 'drawing.brushWiggle',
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
    labelKey: 'drawing.brushElectric',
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
    labelKey: 'drawing.brushGlitter',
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
    labelKey: 'drawing.brushWater',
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
    labelKey: 'drawing.brushPixel',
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
    labelKey: 'drawing.brushEraser',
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
    labelKey: 'drawing.brushEmoji',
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
  ...CREATOR_DRAWING_TOOL_CATALOG.map((brush) => BRUSH_SPECS[brush.id as BrushType]),
];

/** Look up the parametric spec for a brush type. */
export function brushSpec(type: BrushType): BrushSpec {
  return BRUSH_SPECS[type];
}

/** Keep the shared screen-point brush size valid when changing brush ranges. */
export function brushSizeForType(size: number, type: BrushType): number {
  const { minSize, maxSize } = brushSpec(type);
  return Math.max(minSize, Math.min(maxSize, size));
}
