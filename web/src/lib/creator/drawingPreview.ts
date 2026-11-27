import {
  displaceStrokePolyline,
  doodleFlickerAlpha,
  layoutBrushStamps,
  layoutDoodleSpecks,
  layoutPixelBlocks,
  resolveBrushLook,
  stampPhasePx,
  stampRotationDeg,
  whiteMixColor,
  type BrushStamp,
  type DoodleSpeck,
  type PixelBlock,
  type ResolvedBrush,
} from "../../../../frontend/modules/thryft-media-export/src/brushGraph";
import { drawingWidthScale, emojiStrokeFields, traceDrawingPath } from "../../../../frontend/modules/thryft-media-export/src/drawingGeometry";
import { emojiArtworkBounds, getDrawingEmojiArtwork } from "../../../../frontend/modules/thryft-media-export/src/drawingEmojiArtwork";
import { layoutEmojiStamps } from "../../../../frontend/modules/thryft-media-export/src/emojiStampLayout";

export const DRAWING_PREVIEW_WIDTH = 300;
export const DRAWING_PREVIEW_HEIGHT = 160;

export type DrawingPreviewBrush =
  | "pen" | "marker" | "highlighter" | "neon" | "glow" | "chalk" | "eraser"
  | "emoji" | "wiggle" | "electricity" | "glitter" | "water" | "pixelate";

export interface DrawingPreviewStroke {
  points: Array<{ x: number; y: number }>;
  color: string;
  width: number;
  opacity?: number;
  tool: DrawingPreviewBrush;
  sourceWidth?: number;
  emoji?: string;
  emojiSize?: number;
  emojiSpacing?: number;
  emojiJitter?: number;
  emojiRotation?: number;
  emojiArtworkId?: string;
}

interface PathWriter {
  commands: string[];
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
}

function svgNumber(value: number): string {
  return Number(value.toFixed(3)).toString();
}

export function drawingPreviewPath(points: Array<{ x: number; y: number }>): string {
  const path: PathWriter = {
    commands: [],
    moveTo(x, y) { this.commands.push(`M${svgNumber(x)} ${svgNumber(y)}`); },
    lineTo(x, y) { this.commands.push(`L${svgNumber(x)} ${svgNumber(y)}`); },
    cubicTo(x1, y1, x2, y2, x, y) {
      this.commands.push(`C${svgNumber(x1)} ${svgNumber(y1)} ${svgNumber(x2)} ${svgNumber(y2)} ${svgNumber(x)} ${svgNumber(y)}`);
    },
  };
  traceDrawingPath(path, points.map(({ x, y }) => ({ x: x * DRAWING_PREVIEW_WIDTH, y: y * DRAWING_PREVIEW_HEIGHT })));
  return path.commands.join(" ");
}

export interface DrawingPreviewModel {
  brush: ResolvedBrush;
  path: string;
  coreColor: string;
  opacity: number;
  coreOpacity: number;
  haloColor: string;
  haloOpacity: number;
  cap: "round" | "butt";
  points: Array<{ x: number; y: number }>;
  stamps: BrushStamp[];
  blocks: PixelBlock[];
  specks: DoodleSpeck[];
  emojiStamps: Array<{ x: number; y: number; rotation: number }>;
  emojiArtwork: string | null;
  emojiWidth: number;
  emojiHeight: number;
  /** Erasing is shown as the preview-surface color; the real renderer clears alpha. */
  eraser: boolean;
}

/**
 * Build browser-safe SVG geometry from the same pure brush graph and path
 * helpers as native preview/export. Animated doodles use the documented
 * still-export frame (t=0); no Skia/native modules are imported here.
 */
export function buildDrawingPreviewModel(
  stroke: DrawingPreviewStroke,
  seed = 0,
): DrawingPreviewModel {
  const scale = drawingWidthScale(stroke.sourceWidth, DRAWING_PREVIEW_WIDTH);
  const width = stroke.width * scale;
  const points = stroke.points.map(({ x, y }) => ({
    x: x * DRAWING_PREVIEW_WIDTH,
    y: y * DRAWING_PREVIEW_HEIGHT,
  }));
  const brush = resolveBrushLook(stroke.tool, width, DRAWING_PREVIEW_HEIGHT);
  const frameTime = 0;
  const frameAlpha = brush.animated ? doodleFlickerAlpha(brush.animated, frameTime, seed) : 1;
  const drawPoints = brush.animated
    ? displaceStrokePolyline(points, brush.animated, frameTime, seed)
    : points;
  const path = drawingPreviewPath(drawPoints.map(({ x, y }) => ({
    x: x / DRAWING_PREVIEW_WIDTH,
    y: y / DRAWING_PREVIEW_HEIGHT,
  })));
  const color = stroke.tool === "eraser" ? "var(--surface-alt)" : stroke.color;
  const opacity = stroke.tool === "eraser" ? 1 : Math.max(0, Math.min(1, stroke.opacity ?? 1));
  const coreColor = whiteMixColor(color, brush.core.whiteMix);
  const haloColor = whiteMixColor(color, brush.halo?.whiteMix ?? 0);
  let stamps: BrushStamp[] = [];
  if (brush.stamp) {
    try {
      stamps = layoutBrushStamps(
        drawPoints,
        brush.stamp.spacingPx,
        stampPhasePx(brush.stamp, seed),
        stampRotationDeg(brush.stamp, seed),
        brush.stamp.rotationJitterDeg,
        brush.stamp.sizeJitter,
        brush.stamp.alphaJitter,
        seed,
      );
    } catch {
      stamps = [];
    }
  }
  const blocks = brush.animated?.kind === "pixelate" && brush.animated.blockPx > 0
    ? layoutPixelBlocks(drawPoints, brush.animated.blockPx, brush.core.width / 2)
    : [];
  const specks = brush.animated?.kind === "glitter" && brush.animated.specks
    ? layoutDoodleSpecks(drawPoints, brush.animated.specks, frameTime, seed).filter((speck) => speck.alpha > 0.02)
    : [];
  const fields = emojiStrokeFields(stroke);
  const emoji = stroke.tool === "emoji" ? getDrawingEmojiArtwork(fields.emoji, stroke.emojiArtworkId) : null;
  const emojiSize = fields.size * scale;
  const emojiBounds = emoji ? emojiArtworkBounds(emoji, emojiSize) : { width: emojiSize, height: emojiSize };
  const emojiStamps = stroke.tool === "emoji"
    ? layoutEmojiStamps(
      points,
      fields.spacing * scale,
      fields.jitter,
      emojiSize,
      seed,
      fields.rotationRange,
    )
    : [];

  return {
    brush,
    path,
    coreColor,
    opacity,
    coreOpacity: opacity * brush.core.alpha * frameAlpha,
    haloColor,
    haloOpacity: opacity * (brush.halo?.alpha ?? 0) * frameAlpha,
    cap: brush.cap,
    points: drawPoints,
    stamps,
    blocks,
    specks,
    emojiStamps,
    emojiArtwork: emoji?.svg ?? null,
    emojiWidth: emojiBounds.width,
    emojiHeight: emojiBounds.height,
    eraser: stroke.tool === "eraser",
  };
}
