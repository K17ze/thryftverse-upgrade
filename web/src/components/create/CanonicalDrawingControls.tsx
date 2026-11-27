"use client";

import { useId, useMemo, useState } from "react";
import { CREATOR_DRAWING_TOOL_CATALOG, CREATOR_EMOJI_BRUSH_CATEGORIES } from "../../../../packages/domain/creatorCatalogs";
import { DRAWING_EMOJI_ARTWORK_ID } from "../../../../frontend/modules/thryft-media-export/src/drawingEmojiArtworkMeta";
import {
  DEFAULT_EMOJI_CHARACTER,
  DEFAULT_EMOJI_STAMP_JITTER,
  DEFAULT_EMOJI_STAMP_SIZE,
  DEFAULT_EMOJI_STAMP_SPACING,
} from "../../../../frontend/modules/thryft-media-export/src/drawingDefaults";
import type { CreatorDocument } from "@/lib/api/services/creator";
import type { CreatorLayerAdder } from "@/lib/creator/document";
import { buildDrawingPreviewModel, type DrawingPreviewBrush, type DrawingPreviewStroke } from "@/lib/creator/drawingPreview";

type Layer = CreatorDocument["pages"][number]["layers"][number];
type Point = { x: number; y: number };
type DrawToolId = (typeof CREATOR_DRAWING_TOOL_CATALOG)[number]["id"];
type AddLayer = CreatorLayerAdder;

export function CanonicalDrawingControls({
  pageIndex,
  layers,
  addLayer,
}: {
  pageIndex: number;
  layers: Layer[];
  addLayer: AddLayer;
}) {
  const [drawColor, setDrawColor] = useState("#ef4444");
  const [drawWidth, setDrawWidth] = useState(4);
  const [drawOpacity, setDrawOpacity] = useState(1);
  const [drawTool, setDrawTool] = useState<DrawToolId>("pen");
  const [drawEmoji, setDrawEmoji] = useState(DEFAULT_EMOJI_CHARACTER);
  const [drawEmojiCategory, setDrawEmojiCategory] = useState("faces");
  const [drawEmojiSize, setDrawEmojiSize] = useState(DEFAULT_EMOJI_STAMP_SIZE);
  const [drawEmojiSpacing, setDrawEmojiSpacing] = useState(DEFAULT_EMOJI_STAMP_SPACING);
  const [drawEmojiJitter, setDrawEmojiJitter] = useState(DEFAULT_EMOJI_STAMP_JITTER);
  // A brush the author is about to draw with starts unrotated; only a stored stroke that never declared a
  // rotation recovers to DEFAULT_EMOJI_ROTATION_RANGE. Both numbers are stated in drawingDefaults.ts.
  const [drawEmojiRotation, setDrawEmojiRotation] = useState(0);
  const [drawPoints, setDrawPoints] = useState<Point[]>([]);
  const [drawActive, setDrawActive] = useState(false);
  const savedStrokes = layers.filter((layer) => layer.type === "draw").flatMap((layer) => {
    const strokes = layer.payload?.strokes;
    if (!Array.isArray(strokes)) return [];
    return strokes.flatMap((raw, index) => {
      if (!raw || typeof raw !== "object") return [];
      const stroke = raw as Record<string, unknown>;
      if (!Array.isArray(stroke.points)) return [];
      const points = stroke.points.flatMap((point: unknown) => {
        if (!point || typeof point !== "object") return [];
        const coordinates = point as Record<string, unknown>;
        return typeof coordinates.x === "number" && typeof coordinates.y === "number"
          ? [{ x: coordinates.x, y: coordinates.y }]
          : [];
      });
      if (!points.length) return [];
      const tool = typeof stroke.tool === "string" && CREATOR_DRAWING_TOOL_CATALOG.some((brush) => brush.id === stroke.tool)
        ? stroke.tool as DrawingPreviewBrush
        : "pen";
      return [{
        id: `${layer.id}:${index}`,
        points,
        color: typeof stroke.color === "string" ? stroke.color : "#ef4444",
        width: typeof stroke.width === "number" ? stroke.width : 4,
        opacity: typeof stroke.opacity === "number" ? stroke.opacity : 1,
        tool,
        sourceWidth: typeof stroke.sourceWidth === "number" ? stroke.sourceWidth : undefined,
        emoji: typeof stroke.emoji === "string" ? stroke.emoji : undefined,
        emojiSize: typeof stroke.emojiSize === "number" ? stroke.emojiSize : undefined,
        emojiSpacing: typeof stroke.emojiSpacing === "number" ? stroke.emojiSpacing : undefined,
        emojiJitter: typeof stroke.emojiJitter === "number" ? stroke.emojiJitter : undefined,
        emojiRotation: typeof stroke.emojiRotation === "number" ? stroke.emojiRotation : undefined,
        emojiArtworkId: typeof stroke.emojiArtworkId === "string" ? stroke.emojiArtworkId : undefined,
      }];
    });
  });
  const finishStroke = () => {
    if (drawPoints.length > 0) {
      addLayer(pageIndex, "draw", {
        strokes: [{
          points: drawPoints,
          color: drawColor,
          width: drawWidth,
          opacity: drawOpacity,
          tool: drawTool,
          ...(drawTool === "emoji" ? {
            emoji: drawEmoji,
            emojiSize: drawEmojiSize,
            emojiSpacing: drawEmojiSpacing,
            emojiJitter: drawEmojiJitter,
            emojiRotation: drawEmojiRotation,
            emojiArtworkId: DRAWING_EMOJI_ARTWORK_ID,
          } : {}),
        }],
        opacity: 1,
      }, { x: 0, y: 0, width: 1, height: 1 });
    }
    setDrawActive(false);
    setDrawPoints([]);
  };
  return (
    <div className="mt-5">
      <h3 className="text-caption font-medium">Draw on frame {pageIndex + 1}</h3>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="text-meta">Brush<select value={drawTool} onChange={(event) => {
          // Narrow the DOM string back to the declared brush vocabulary.
          const tool = CREATOR_DRAWING_TOOL_CATALOG.find((brush) => brush.id === event.target.value);
          if (tool) setDrawTool(tool.id);
        }} className="mt-1 w-full rounded border border-border bg-input px-2 py-1">{CREATOR_DRAWING_TOOL_CATALOG.map((brush) => <option key={brush.id} value={brush.id}>{brush.name}</option>)}</select></label>
        <label className="text-meta">Ink color<input aria-label="Drawing color" type="color" value={drawColor} onChange={(event) => setDrawColor(event.target.value)} className="mt-1 block h-9 w-full rounded border border-border bg-input p-1" /></label>
        <label className="text-meta">Brush size ({drawWidth})<input aria-label="Brush size" type="range" min={1} max={30} step={1} value={drawWidth} onChange={(event) => setDrawWidth(Number(event.target.value))} className="mt-2 w-full" /></label>
        <label className="text-meta">Brush opacity ({Math.round(drawOpacity * 100)}%)<input aria-label="Brush opacity" type="range" min={0.05} max={1} step={0.05} value={drawOpacity} onChange={(event) => setDrawOpacity(Number(event.target.value))} className="mt-2 w-full" /></label>
      </div>
      {drawTool === "emoji" ? <div className="mt-3 space-y-2">
        <label className="block text-meta">Emoji category<select value={drawEmojiCategory} onChange={(event) => setDrawEmojiCategory(event.target.value)} className="mt-1 w-full rounded border border-border bg-input px-2 py-1">{CREATOR_EMOJI_BRUSH_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <div className="grid grid-cols-6 gap-1">{CREATOR_EMOJI_BRUSH_CATEGORIES.find((category) => category.id === drawEmojiCategory)?.emojis.map((value) => <button key={value} type="button" aria-label={`Select ${value} drawing stamp`} aria-pressed={drawEmoji === value} className={`min-h-10 rounded border text-[24px] ${drawEmoji === value ? "border-brand" : "border-border-subtle"}`} onClick={() => setDrawEmoji(value)}>{value}</button>)}</div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-meta">Stamp size ({drawEmojiSize})<input type="range" min={16} max={80} step={2} value={drawEmojiSize} onChange={(event) => setDrawEmojiSize(Number(event.target.value))} className="mt-2 w-full" /></label>
          <label className="text-meta">Stamp spacing ({drawEmojiSpacing})<input type="range" min={8} max={80} step={2} value={drawEmojiSpacing} onChange={(event) => setDrawEmojiSpacing(Number(event.target.value))} className="mt-2 w-full" /></label>
          <label className="text-meta">Position jitter ({Math.round(drawEmojiJitter * 100)}%)<input type="range" min={0} max={1} step={0.05} value={drawEmojiJitter} onChange={(event) => setDrawEmojiJitter(Number(event.target.value))} className="mt-2 w-full" /></label>
          <label className="text-meta">Rotation ({drawEmojiRotation}°)<input type="range" min={0} max={180} step={5} value={drawEmojiRotation} onChange={(event) => setDrawEmojiRotation(Number(event.target.value))} className="mt-2 w-full" /></label>
        </div>
      </div> : null}
      <svg
        viewBox="0 0 300 160"
        aria-label="Drawing surface"
        className="mt-2 h-40 w-full touch-none rounded border border-border-subtle bg-surface-alt"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrawActive(true);
          const rect = event.currentTarget.getBoundingClientRect();
          setDrawPoints([{ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }]);
        }}
        onPointerMove={(event) => {
          if (!drawActive) return;
          const rect = event.currentTarget.getBoundingClientRect();
          setDrawPoints((points) => [...points, {
            x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
            y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
          }]);
        }}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      >
        {savedStrokes.map((stroke, index) => <DrawingStrokePreview key={stroke.id} stroke={stroke} seed={index} />)}
        {drawPoints.length ? <DrawingStrokePreview stroke={{
          points: drawPoints,
          color: drawColor,
          width: drawWidth,
          opacity: drawOpacity,
          tool: drawTool as DrawingPreviewBrush,
          ...(drawTool === "emoji" ? {
            emoji: drawEmoji,
            emojiSize: drawEmojiSize,
            emojiSpacing: drawEmojiSpacing,
            emojiJitter: drawEmojiJitter,
            emojiRotation: drawEmojiRotation,
            emojiArtworkId: DRAWING_EMOJI_ARTWORK_ID,
          } : {}),
        }} seed={savedStrokes.length} /> : null}
      </svg>
      <p className="mt-1 text-meta text-text-muted">Preview uses shared brush geometry at its still frame; paper texture is approximated in SVG. Eraser previews as the surface color and clears alpha in the composition.</p>
    </div>
  );
}

function DrawingStrokePreview({ stroke, seed }: { stroke: DrawingPreviewStroke; seed: number }) {
  const reactId = useId();
  const filterId = `brush-${reactId.replace(/:/g, "")}`;
  const model = useMemo(() => buildDrawingPreviewModel(stroke, seed), [stroke, seed]);
  const blendMode = model.brush.core.blend === "multiply" ? "multiply" : "normal";
  const roughen = model.brush.roughen;
  const useStamps = model.stamps.length > 0;
  const useBlocks = model.blocks.length > 0;
  const useEmoji = stroke.tool === "emoji" && model.emojiStamps.length > 0;
  const useTextured = useStamps || useBlocks || useEmoji;
  const mark = (
    <g style={{ mixBlendMode: blendMode }}>
      {useEmoji && model.emojiArtwork ? model.emojiStamps.map((stamp, index) => (
        <image
          key={index}
          href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(model.emojiArtwork!)}`}
          x={stamp.x - model.emojiWidth / 2}
          y={stamp.y - model.emojiHeight / 2}
          width={model.emojiWidth}
          height={model.emojiHeight}
          opacity={model.opacity}
          transform={`rotate(${stamp.rotation} ${stamp.x} ${stamp.y})`}
        />
      )) : null}
      {useBlocks ? model.blocks.map((block, index) => (
        <rect key={index} x={block.x - block.size / 2} y={block.y - block.size / 2}
          width={block.size} height={block.size} fill={model.coreColor} opacity={model.coreOpacity} />
      )) : null}
      {useStamps ? model.stamps.map((stamp, index) => (
        <ellipse key={index}
          cx={stamp.x} cy={stamp.y}
          rx={(model.brush.stamp?.halfLength ?? 0) * stamp.scale}
          ry={(model.brush.stamp?.halfWidth ?? 0) * stamp.scale}
          fill={model.coreColor}
          opacity={model.coreOpacity * stamp.alpha}
          transform={`rotate(${stamp.rotationDeg} ${stamp.x} ${stamp.y})`}
        />
      )) : null}
      {!useTextured || (stroke.tool === "glitter" && !useBlocks && !useStamps) ? (
        <path d={model.path} fill="none" stroke={model.coreColor}
          strokeWidth={model.brush.core.width} strokeOpacity={model.coreOpacity}
          strokeLinecap={model.cap} strokeLinejoin="round" />
      ) : null}
      {model.specks.map((speck, index) => (
        <circle key={index} cx={speck.x} cy={speck.y} r={speck.radiusPx}
          fill={model.haloColor} opacity={model.opacity * speck.alpha} />
      ))}
    </g>
  );

  return (
    <>
      {model.brush.halo ? (
        <path d={model.path} fill="none" stroke={model.haloColor}
          strokeWidth={model.brush.halo.width} strokeOpacity={model.haloOpacity}
          strokeLinecap={model.cap} strokeLinejoin="round"
          style={{ filter: `blur(${model.brush.halo.blurSigma}px)` }} />
      ) : null}
      {roughen ? (
        <>
          <defs>
            <filter id={filterId} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency={roughen.displaceFreq} numOctaves="2" seed={roughen.seed + seed} result="noise" />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale={roughen.displacePx} xChannelSelector="R" yChannelSelector="G" result="displaced" />
              <feMorphology in="displaced" operator="erode" radius={Math.max(0.1, roughen.erodeRadius)} result="eroded" />
              <feGaussianBlur in="eroded" stdDeviation={roughen.blurSigma} result="softened" />
              <feTurbulence type="fractalNoise" baseFrequency={roughen.toothFreq} numOctaves="2" seed={roughen.seed + seed + 101} result="tooth" />
              <feColorMatrix in="tooth" type="matrix" values={`0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 6 0 ${-6 * (1 - roughen.toothAmount)}`} result="toothMask" />
              <feComposite in="softened" in2="toothMask" operator="in" />
            </filter>
          </defs>
          <g filter={`url(#${filterId})`}>{mark}</g>
        </>
      ) : mark}
    </>
  );
}
