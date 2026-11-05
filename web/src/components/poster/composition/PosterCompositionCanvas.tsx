'use client';

/**
 * PosterCompositionCanvas — web port of the native CreatorCanvas
 * 'view' render path (frontend/src/creator/studio/CreatorCanvas.tsx +
 * studio/layers/*). Renders one page of a validated CreatorDocument
 * as an absolutely-positioned stage: the same normalized geometry
 * (x/y = centre, width/height = canvas fraction, scale, rotation,
 * zIndex), the same "media IS the canvas" background rule, and the
 * same per-type content grammar (pills, cards, scrim tiles) the
 * composer and the published SVG renderer share.
 *
 * The stage measures itself once and lays out in real pixels — the
 * canvas coordinate space is the stage box, matching
 * canvasWidth/canvasHeight on native (the viewer passes the full
 * screen; letterboxing is the host's job, not the document's —
 * canvas.aspectRatio is not applied in view mode).
 *
 * View mode is inert: pointer events pass through to the tap zones
 * (native sets pointerEvents="none" on every layer). The PRIMARY
 * video media layer (first visible, top of stack order) doubles as
 * the frame's playback driver — non-looping, reports real playback
 * position for the progress segment and 'ended' for auto-advance,
 * the same contract PosterVideoFrame fulfils for raw frames. Native
 * leaves its view-mode video looping with no status feed; web wires
 * the same element instead of faking a duration.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  IoAlertCircleOutline,
  IoArrowBack,
  IoArrowDown,
  IoArrowForward,
  IoArrowUp,
  IoAtOutline,
  IoChatbubblesOutline,
  IoCheckmark,
  IoCheckmarkCircleOutline,
  IoCloseCircleOutline,
  IoDiamondOutline,
  IoEllipseOutline,
  IoFlowerOutline,
  IoGiftOutline,
  IoHeart,
  IoHeartOutline,
  IoHelpCircleOutline,
  IoInformationCircleOutline,
  IoLinkOutline,
  IoLocationOutline,
  IoMusicalNotes,
  IoPlay,
  IoRibbonOutline,
  IoShirtOutline,
  IoSquareOutline,
  IoStar,
  IoStarOutline,
  IoStop,
  IoStopOutline,
  IoTimeOutline,
  IoTriangleOutline,
} from 'react-icons/io5';
import type { IconType } from 'react-icons';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '@/lib/creator';
import {
  TEXT_BOX_DEFAULTS,
  backgroundImageUri,
  creatorFont,
  getVisibleLayersSorted,
  hasFullBleedMedia,
  isDefaultBackground,
  layerScalesContent,
  resolveTextTypography,
  textColorSegments,
  toRgbaString,
} from '@/lib/creator';
import { AppImage } from '@/components/ui/AppImage';
import {
  isCompositionLayerVisibleAt,
  type CompositionTimelinePosition,
  type TimelineVideoSourcePosition,
} from '@/lib/creator/compositionPreviewModel';

export interface CompositionTimelinePreview extends CompositionTimelinePosition {
  /** Incremented by an explicit timeline seek, not by normal playback ticks. */
  seekRevision: number;
  videoSourcePosition?: TimelineVideoSourcePosition;
  /** Layer audio mix after master/original volume, in the browser's 0..1 range. */
  videoVolume?: number;
}

interface PosterCompositionCanvasProps {
  document: CreatorDocument;
  page: CreatorPage;
  muted: boolean;
  /** Viewer-managed pause (hold-press, sheets, sticker panel, error). */
  paused: boolean;
  /** Real playback fraction 0..1 from the primary video layer. */
  onVideoProgress?: (fraction: number) => void;
  /** Media 'ended' — drives auto-advance like PosterVideoFrame. */
  onVideoEnded?: () => void;
  /** Media failure — the viewer's retry overlay owns recovery. */
  onMediaError?: () => void;
  /** Optional scrubber-owned preview context; omitted for the published viewer. */
  timelinePreview?: CompositionTimelinePreview;
  onTimelineVideoElement?: (element: HTMLVideoElement | null) => void;
  renderTextLayer?: (layer: Extract<CreatorLayer, { type: 'text' }>) => ReactNode;
}

export function PosterCompositionCanvas({
  document: doc,
  page,
  muted,
  paused,
  onVideoProgress,
  onVideoEnded,
  onMediaError,
  timelinePreview,
  onTimelineVideoElement,
  renderTextLayer,
}: PosterCompositionCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0 && box.height > 0) {
        setSize({ w: box.width, h: box.height });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const visibleLayers = useMemo(() => {
    const layers = getVisibleLayersSorted(page);
    return timelinePreview
      ? layers.filter((layer) => isCompositionLayerVisibleAt(layer.timeRange, timelinePreview))
      : layers;
  }, [page, timelinePreview]);
  // The primary video layer drives frame progression — the first video
  // media layer in stack order (a poster page has at most one).
  const primaryVideoLayerId = useMemo(
    () =>
      visibleLayers.find((l) => l.type === 'media' && l.payload.mediaType === 'video')?.id ?? null,
    [visibleLayers],
  );

  const background = useMemo(() => renderBackground(doc, page), [doc, page]);

  return (
    <div ref={stageRef} className="pointer-events-none absolute inset-0 overflow-hidden" role="img" aria-label="Poster composition">
      {background}
      {size
        ? visibleLayers.map((layer) => (
            <LayerView
              key={`${doc.id}-${page.id}-${layer.id}`}
              layer={layer}
              canvasWidth={size.w}
              canvasHeight={size.h}
              muted={muted}
              paused={paused}
              isPrimaryVideo={layer.id === primaryVideoLayerId}
              onVideoProgress={layer.id === primaryVideoLayerId ? onVideoProgress : undefined}
              onVideoEnded={layer.id === primaryVideoLayerId ? onVideoEnded : undefined}
              onMediaError={layer.id === primaryVideoLayerId ? onMediaError : undefined}
              timelinePreview={layer.id === primaryVideoLayerId ? timelinePreview : undefined}
              onTimelineVideoElement={layer.id === primaryVideoLayerId ? onTimelineVideoElement : undefined}
              renderTextLayer={renderTextLayer}
            />
          ))
        : null}
    </div>
  );
}

// ── Canvas background ──────────────────────────────────────────────
// Mirrors CreatorCanvas.renderBackground: a user-customised background
// renders; the factory default yields to a full-bleed media layer
// (the media IS the canvas surface, not a layer on a card).

function renderBackground(doc: CreatorDocument, page: CreatorPage): ReactNode {
  if (hasFullBleedMedia(page) && isDefaultBackground(doc.canvas.background, doc.type)) {
    return null;
  }
  const bg = doc.canvas.background;
  if (bg.type === 'color') {
    // 'transparent' is a valid value — lets the stage/screen show through.
    return <div className="absolute inset-0" style={{ backgroundColor: bg.value }} />;
  }
  if (bg.type === 'gradient') {
    const stops =
      bg.gradientStops && bg.gradientStops.length >= 2
        ? bg.gradientStops
        : [
            { position: 0, color: bg.value },
            { position: 1, color: bg.secondaryValue ?? '#000000' },
          ];
    // Native angle convention (gradientEndpoints): 90° = top→bottom,
    // 0° = left→right. CSS linear-gradient: 0° = to top, 90° = to right.
    const cssAngle = ((bg.gradientAngle ?? 90) + 90) % 360;
    const stopsCss = stops.map((s) => `${s.color} ${s.position * 100}%`).join(', ');
    return (
      <div
        className="absolute inset-0"
        style={{ backgroundImage: `linear-gradient(${cssAngle}deg, ${stopsCss})` }}
      />
    );
  }
  const uri = backgroundImageUri(doc);
  if (uri) {
    const blur = bg.type === 'blur' ? (bg.blurRadius ?? 12) : (bg.imageBlur ?? 0);
    return (
      <div className="absolute inset-0" style={blur > 0 ? { filter: `blur(${blur}px)` } : undefined}>
        <AppImage src={uri} alt="" fill className="h-full w-full" imgClassName="object-cover" sizes="100vw" />
      </div>
    );
  }
  return <div className="absolute inset-0 bg-surface-alt" />;
}

// ── Layer geometry + dispatch ──────────────────────────────────────
// View-mode geometry from LayerRenderer.tsx: centre-anchored absolute
// box; content-scaling layers (text, draw) keep their authored box and
// scale via transform so the glyphs scale with it — export parity.

interface LayerViewProps {
  layer: CreatorLayer;
  canvasWidth: number;
  canvasHeight: number;
  muted: boolean;
  paused: boolean;
  isPrimaryVideo: boolean;
  onVideoProgress?: (fraction: number) => void;
  onVideoEnded?: () => void;
  onMediaError?: () => void;
  timelinePreview?: CompositionTimelinePreview;
  onTimelineVideoElement?: (element: HTMLVideoElement | null) => void;
  renderTextLayer?: (layer: Extract<CreatorLayer, { type: 'text' }>) => ReactNode;
}

function LayerView({
  layer,
  canvasWidth,
  canvasHeight,
  muted,
  paused,
  isPrimaryVideo,
  onVideoProgress,
  onVideoEnded,
  onMediaError,
  timelinePreview,
  onTimelineVideoElement,
  renderTextLayer,
}: LayerViewProps) {
  const scalesContent = layerScalesContent(layer);
  const w = layer.width * canvasWidth * (scalesContent ? 1 : layer.scale);
  const h = layer.height * canvasHeight * (scalesContent ? 1 : layer.scale);

  const content = renderLayerContent(layer, canvasWidth, {
    muted,
    paused,
    isPrimaryVideo,
    onVideoProgress,
    onVideoEnded,
    onMediaError,
    timelinePreview,
    onTimelineVideoElement,
    renderTextLayer,
  });
  if (content === null) return null;

  return (
    <div
      className="absolute"
      style={{
        left: layer.x * canvasWidth - w / 2,
        top: layer.y * canvasHeight - h / 2,
        width: w,
        height: h,
        transform: `rotate(${layer.rotation}deg)${scalesContent ? ` scale(${layer.scale})` : ''}`,
        opacity: layer.opacity,
        zIndex: layer.zIndex,
      }}
      aria-hidden="true"
    >
      <div className="h-full w-full overflow-hidden" style={{ borderRadius: layerRadius(layer) }}>
        {content}
      </div>
    </div>
  );
}

// Per-type corner radius — two non-avatar radii (getLayerRadius port):
// media/draw/decorative/gif → 4px sharp edge; sticker cards → 8px;
// text has no container.
function layerRadius(layer: CreatorLayer): number {
  switch (layer.type) {
    case 'draw':
    case 'text':
      return 0;
    case 'media':
    case 'decorative':
    case 'gif':
      return 4;
    default:
      return 8;
  }
}

// ── Per-type content dispatch ──────────────────────────────────────

interface VideoCtx {
  muted: boolean;
  paused: boolean;
  isPrimaryVideo: boolean;
  onVideoProgress?: (fraction: number) => void;
  onVideoEnded?: () => void;
  onMediaError?: () => void;
  timelinePreview?: CompositionTimelinePreview;
  onTimelineVideoElement?: (element: HTMLVideoElement | null) => void;
  renderTextLayer?: (layer: Extract<CreatorLayer, { type: 'text' }>) => ReactNode;
}

function renderLayerContent(layer: CreatorLayer, canvasWidth: number, video: VideoCtx): ReactNode {
  switch (layer.type) {
    case 'media':
      return <MediaContent layer={layer} video={video} />;
    case 'text':
      return video.renderTextLayer?.(layer) ?? <TextContent layer={layer} canvasWidth={canvasWidth} />;
    case 'product':
      return <ProductContent layer={layer} />;
    case 'mention':
      return (
        <Pill className="px-3 py-1.5">
          <span className="text-meta font-semibold text-text-primary">@{layer.payload.username}</span>
        </Pill>
      );
    case 'look':
      return (
        <Pill className="flex-row items-center gap-1.5 px-2.5 py-2">
          <IoShirtOutline size={14} className="text-text-primary" />
          <span className="clamp-1 text-meta font-medium text-text-primary">
            {layer.payload.snapshotCaption || 'View look'}
          </span>
        </Pill>
      );
    case 'vote':
      return <VoteContent layer={layer} />;
    case 'quiz':
      return <QuizContent layer={layer} />;
    case 'question':
      return <QuestionContent layer={layer} />;
    case 'emojiSlider':
      return <EmojiSliderContent layer={layer} />;
    case 'countdown':
      return <CountdownContent layer={layer} />;
    case 'decorative':
      return <DecorativeContent layer={layer} />;
    case 'draw':
      return <DrawContent layer={layer} />;
    case 'gif':
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={layer.payload.gifUrl}
          alt={layer.payload.altText || 'GIF sticker'}
          className="h-full w-full object-contain"
          style={{ opacity: layer.payload.opacity }}
        />
      );
    case 'music':
      return <MusicContent layer={layer} />;
    case 'link':
      return (
        <div
          className="flex h-full min-h-9 w-full flex-row items-center gap-2 rounded-md px-3 py-2.5"
          style={{ backgroundColor: layer.payload.backgroundColor }}
        >
          <IoLinkOutline size={16} color={layer.payload.textColor} />
          <span className="clamp-1 text-caption font-medium" style={{ color: layer.payload.textColor }}>
            {layer.payload.ctaText}
          </span>
        </div>
      );
    case 'location':
      return (
        <div className="flex h-full min-h-9 w-full flex-row items-center gap-2 rounded-md bg-overlay px-3 py-2">
          <IoLocationOutline size={16} className="text-scrim-text-primary" />
          <span className="clamp-1 text-caption font-medium text-scrim-text-primary">
            {layer.payload.placeName}
          </span>
        </div>
      );
    case 'hashtag':
      return (
        <div
          className="flex h-full min-h-9 w-full items-center rounded-md px-3 py-2"
          style={{ backgroundColor: layer.payload.backgroundColor }}
        >
          <span className="clamp-1 text-caption font-medium" style={{ color: layer.payload.textColor }}>
            #{layer.payload.tag}
          </span>
        </div>
      );
    case 'time':
      return <TimeContent layer={layer} />;
    case 'weather':
      return <WeatherContent layer={layer} />;
    case 'adjustment':
      // Effect container — no visual of its own (native dispatch parity).
      return null;
    default:
      return null;
  }
}

// ── Shared card grammar ────────────────────────────────────────────
// The native overlayPill: solid product surface, 8px radius, hairline
// border, centred content, meta-size ink. Fills the authored layer box.

function Pill({ children, className = '', style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center rounded-md border border-border bg-surface px-2 py-2 ${className}`}
      style={style}
    >
      {children}
    </div>
  );
}

// ── Media layer ────────────────────────────────────────────────────

function MediaContent({ layer, video }: { layer: Extract<CreatorLayer, { type: 'media' }>; video: VideoCtx }) {
  const { payload } = layer;
  const [videoFailed, setVideoFailed] = useState(false);

  if (payload.mediaType === 'video' && !videoFailed) {
    return (
      <CompositionVideo
        key={`${layer.id}-${payload.mediaUri}`}
        src={payload.mediaUri}
        poster={payload.thumbnailUri}
        muted={video.muted}
        paused={video.paused}
        // The primary layer reports playback; secondary clips loop
        // quietly — a poster page has at most one.
        loop={!video.isPrimaryVideo}
        onProgress={video.isPrimaryVideo ? video.onVideoProgress : undefined}
        onEnded={video.isPrimaryVideo ? video.onVideoEnded : undefined}
        onError={() => {
          setVideoFailed(true);
          video.onMediaError?.();
        }}
        timelinePreview={video.timelinePreview}
        onTimelineVideoElement={video.onTimelineVideoElement}
      />
    );
  }

  const fit = payload.contentFit === 'contain' ? 'contain' : payload.contentFit === 'fill' ? 'fill' : 'cover';
  if (fit === 'fill') {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={payload.mediaUri} alt="" className="h-full w-full object-fill" />;
  }
  return (
    <AppImage
      src={payload.mediaUri}
      alt=""
      fill
      fit={fit}
      focalPoint={fit === 'cover' ? payload.focalPoint : undefined}
      className="h-full w-full"
      sizes="(max-width: 560px) 100vw, 560px"
    />
  );
}

function CompositionVideo({
  src,
  poster,
  muted,
  paused,
  loop,
  onProgress,
  onEnded,
  onError,
  timelinePreview,
  onTimelineVideoElement,
}: {
  src: string;
  poster?: string;
  muted: boolean;
  paused: boolean;
  loop: boolean;
  onProgress?: (fraction: number) => void;
  onEnded?: () => void;
  onError?: () => void;
  timelinePreview?: CompositionTimelinePreview;
  onTimelineVideoElement?: (element: HTMLVideoElement | null) => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const timelinePreviewRef = useRef(timelinePreview);
  timelinePreviewRef.current = timelinePreview;

  const setVideoRef = useCallback((element: HTMLVideoElement | null) => {
    ref.current = element;
    onTimelineVideoElement?.(element);
  }, [onTimelineVideoElement]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (paused) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  }, [paused, src]);

  useEffect(() => {
    const el = ref.current;
    const preview = timelinePreviewRef.current;
    if (!el || !preview) return;
    el.playbackRate = preview.videoSourcePosition?.playbackRate ?? 1;
    if (preview.videoVolume !== undefined) el.volume = preview.videoVolume;
    if (el.readyState >= 1 && preview.videoSourcePosition) {
      try { el.currentTime = preview.videoSourcePosition.sourceTimeMs / 1000; } catch { /* metadata may still be settling */ }
    }
  }, [src, timelinePreview?.seekRevision]);

  return (
    <video
      ref={setVideoRef}
      src={src}
      poster={poster}
      muted={muted}
      autoPlay
      playsInline
      loop={loop}
      preload="auto"
      className="absolute inset-0 h-full w-full object-cover"
      onLoadedMetadata={(event) => {
        const preview = timelinePreviewRef.current;
        const el = event.currentTarget;
        if (!preview) return;
        el.playbackRate = preview.videoSourcePosition?.playbackRate ?? 1;
        if (preview.videoVolume !== undefined) el.volume = preview.videoVolume;
        if (preview.videoSourcePosition) {
          el.currentTime = preview.videoSourcePosition.sourceTimeMs / 1000;
        }
      }}
      onTimeUpdate={(e) => {
        const el = e.currentTarget;
        const preview = timelinePreviewRef.current;
        if (preview?.videoSourcePosition && el.currentTime * 1000 >= preview.videoSourcePosition.trimEndMs) {
          el.pause();
        }
        if (!onProgress) return;
        if (Number.isFinite(el.duration) && el.duration > 0) {
          onProgress(Math.min(1, Math.max(0, el.currentTime / el.duration)));
        }
      }}
      onEnded={onEnded}
      onError={onError}
    />
  );
}

// ── Text layer ─────────────────────────────────────────────────────
// resolveTextTypography is the shared contract — fontSize/letterSpacing/
// padding all scale through unitScale = canvasWidth / referenceWidth.

function TextContent({ layer, canvasWidth }: { layer: Extract<CreatorLayer, { type: 'text' }>; canvasWidth: number }) {
  const { payload } = layer;
  const typography = resolveTextTypography(payload, canvasWidth);
  const unit = typography.unitScale;
  const font = creatorFont(typography.fontId);

  const textColor = payload.fill ? toRgbaString(payload.fill) : (payload.textColor ?? '#ffffff');

  // Shadow — canonical structured field, then the legacy textEffect
  // enum (same precedence as TextLayerContent).
  const shadows: string[] = [];
  const strokeW = (payload.stroke?.width ?? 0) * unit;
  if (payload.stroke && strokeW > 0) {
    // The native 8-directional shadow-copy stroke approximation —
    // same technique CSS text-shadow expresses directly.
    const c = toRgbaString(payload.stroke.color);
    const w = strokeW;
    shadows.push(
      `${-w}px 0 0 ${c}`, `${w}px 0 0 ${c}`,
      `0 ${-w}px 0 ${c}`, `0 ${w}px 0 ${c}`,
      `${-w}px ${-w}px 0 ${c}`, `${w}px ${-w}px 0 ${c}`,
      `${-w}px ${w}px 0 ${c}`, `${w}px ${w}px 0 ${c}`,
    );
  }
  const authored = payload.fontReferenceWidth !== undefined;
  if (payload.shadow) {
    shadows.push(
      `${payload.shadow.offsetX * unit}px ${payload.shadow.offsetY * unit}px ${payload.shadow.blur * unit}px ${toRgbaString(payload.shadow.color)}`,
    );
  } else if (payload.textEffect === 'shadow') {
    shadows.push('2px 2px 4px rgba(0,0,0,0.5)');
  } else if (payload.textEffect === 'neon') {
    shadows.push(`0 0 8px ${textColor}`);
  } else if (payload.textEffect === 'glow') {
    shadows.push(`0 0 12px ${textColor}`);
  } else if (!authored && !payload.stroke) {
    // Legacy pre-typography layers carried a small baked shadow by style.
    const legacy = ({ headline: 4, editorial: 3, clean: 2 } as Record<string, number>)[payload.textStyle];
    if (legacy) shadows.push(`0 1px ${legacy}px rgba(0,0,0,0.5)`);
  }

  const segments = textColorSegments(payload.text, payload.colorRanges);
  const bg = payload.background;
  const isHighlight = bg?.style === 'highlight';
  // A 'highlight' background is a per-line joined shape — CSS
  // box-decoration-break: clone pads each line box, the closest
  // honest equivalent of the native measured path.
  const spanBg: React.CSSProperties | undefined = isHighlight
    ? {
        backgroundColor: toRgbaString(bg.color),
        padding: `${bg.paddingY * unit}px ${bg.paddingX * unit}px`,
        borderRadius: bg.radius * unit,
        boxDecorationBreak: 'clone',
        WebkitBoxDecorationBreak: 'clone',
      }
    : undefined;

  return (
    <div
      className="flex h-full w-full flex-col justify-center"
      style={{
        alignItems:
          payload.alignment === 'left'
            ? 'flex-start'
            : payload.alignment === 'right'
              ? 'flex-end'
              : 'center',
        // 'highlight' pads each line's box via box-decoration-break —
        // the container keeps the default inset, same as native.
        padding: `${(bg && !isHighlight ? bg.paddingY : TEXT_BOX_DEFAULTS.paddingY) * unit}px ${(bg && !isHighlight ? bg.paddingX : TEXT_BOX_DEFAULTS.paddingX) * unit}px`,
        backgroundColor: bg && !isHighlight ? toRgbaString(bg.color) : (payload.backgroundColor ?? 'transparent'),
        // Native container radius is Radius.sm (4px) — visible only when
        // a background paints; the structured bg overrides with its own.
        borderRadius: bg && !isHighlight ? bg.radius * unit : payload.backgroundColor ? 4 : undefined,
        opacity: payload.opacity ?? 1,
      }}
    >
      <span
        className="w-full whitespace-pre-wrap break-words"
        style={{
          color: textColor,
          fontFamily: font.fontFamily,
          fontWeight: font.fontWeight,
          fontStyle: font.fontStyle,
          fontSize: typography.fontSize,
          lineHeight: typography.lineHeight,
          letterSpacing: typography.letterSpacing,
          textTransform: typography.uppercase ? 'uppercase' : 'none',
          textAlign: payload.alignment,
          textDecorationLine: payload.underline ? 'underline' : 'none',
          textShadow: shadows.length > 0 ? shadows.join(', ') : undefined,
          ...spanBg,
        }}
      >
        {segments.map((seg, i) =>
          seg.fill ? (
            <span key={i} style={{ color: toRgbaString(seg.fill) }}>
              {seg.text}
            </span>
          ) : (
            <span key={i}>{seg.text}</span>
          ),
        )}
      </span>
    </div>
  );
}

// ── Draw layer ─────────────────────────────────────────────────────
// Strokes are normalized 0–1 inside the layer box. Non-emoji tools
// draw a Catmull-Rom smoothed path (traceDrawingPath port); tool
// paint passes mirror drawingPaintPasses — eraser needs destination-
// out compositing the DOM cannot express inside a single layer, so
// eraser strokes are skipped (native export also special-cases them).

type DrawStroke = Extract<CreatorLayer, { type: 'draw' }>['payload']['strokes'][number];

function drawingWidthScale(sourceWidth: number | undefined, renderedWidth: number): number {
  return sourceWidth && Number.isFinite(sourceWidth) && sourceWidth > 0
    ? renderedWidth / sourceWidth
    : 1;
}

function tracePathD(points: Array<{ x: number; y: number }>, tension = 0.5): string {
  if (points.length === 0) return '';
  const [p0] = points;
  if (points.length === 1) {
    // A round-capped, nonzero segment makes a tap visible.
    return `M ${p0.x} ${p0.y} L ${p0.x + 0.001} ${p0.y + 0.001}`;
  }
  let d = `M ${p0.x} ${p0.y}`;
  if (points.length === 2) return `${d} L ${points[1].x} ${points[1].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const pPrev = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    d += ` C ${p1.x + ((p2.x - pPrev.x) * tension) / 6} ${p1.y + ((p2.y - pPrev.y) * tension) / 6}, ${p2.x - ((p3.x - p1.x) * tension) / 6} ${p2.y - ((p3.y - p1.y) * tension) / 6}, ${p2.x} ${p2.y}`;
  }
  return d;
}

interface PaintPass {
  width: number;
  alpha: number;
  /** CSS mix-blend-mode — 'lighten' is the DOM equivalent of Skia 'plus'. */
  blend: 'multiply' | 'lighten' | 'normal';
}

function drawingPaintPasses(tool: DrawStroke['tool'], opacity = 1): PaintPass[] {
  const alpha = Math.max(0, Math.min(1, opacity));
  if (tool === 'neon') {
    return [
      { width: 3, alpha: 0.15 * alpha, blend: 'lighten' },
      { width: 2, alpha: 0.3 * alpha, blend: 'lighten' },
      { width: 1, alpha, blend: 'normal' },
    ];
  }
  if (tool === 'highlighter') return [{ width: 1.8, alpha: 0.3 * alpha, blend: 'multiply' }];
  if (tool === 'marker') return [{ width: 1.25, alpha: 0.6 * alpha, blend: 'normal' }];
  return [{ width: 1, alpha, blend: 'normal' }];
}

// layoutEmojiStamps port — deterministic stamp walk shared with the
// authoring preview, canvas replay and export (emojiStampLayout.ts).
function seededJitter(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function layoutEmojiStamps(
  points: { x: number; y: number }[],
  spacing: number,
  jitter: number,
  stampSize: number,
  seedBase = 0,
  rotationRange = 15,
): { x: number; y: number; rotation: number }[] {
  if (points.length === 0 || spacing <= 0 || stampSize <= 0) return [];
  const stamps: { x: number; y: number; rotation: number }[] = [];
  const jitterRange = jitter * stampSize * 0.5;
  const makeStamp = (x: number, y: number, j: number) => ({
    x: x + (seededJitter(seedBase * 997 + j * 13) - 0.5) * jitterRange,
    y: y + (seededJitter(seedBase * 997 + j * 29) - 0.5) * jitterRange,
    rotation: rotationRange === 0 ? 0 : (seededJitter(seedBase * 997 + j * 41) - 0.5) * rotationRange * 2,
  });
  stamps.push(makeStamp(points[0].x, points[0].y, 0));
  if (points.length === 1) return stamps;
  let accumulated = 0;
  let stampIndex = 0;
  for (let i = 1; i < points.length && stamps.length < 4096; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    if (segLen === 0) continue;
    accumulated += segLen;
    while (accumulated >= spacing) {
      const overshoot = accumulated - spacing;
      const t = 1 - overshoot / segLen;
      stampIndex += 1;
      stamps.push(makeStamp(prev.x + dx * t, prev.y + dy * t, stampIndex));
      accumulated -= spacing;
    }
  }
  return stamps;
}

function DrawContent({ layer }: { layer: Extract<CreatorLayer, { type: 'draw' }> }) {
  const { payload } = layer;
  // Layer box px (draw layers scale content via the outer transform —
  // the SVG viewBox is in *layer* units so transforms scale uniformly).
  // We render in a 100×100 viewBox; stroke widths are expressed in the
  // same units via the authored-to-rendered ratio.
  const vb = 100;
  return (
    <svg
      viewBox={`0 0 ${vb} ${vb}`}
      preserveAspectRatio="none"
      className="h-full w-full"
      style={{ opacity: payload.opacity }}
      aria-hidden="true"
    >
      {payload.strokes.map((stroke, index) => {
        if (stroke.points.length === 0) return null;
        if (stroke.tool === 'emoji') {
          const scale = drawingWidthScale(stroke.sourceWidth, vb);
          const size = stroke.emojiSize * scale;
          const spacing = stroke.emojiSpacing * scale;
          const stamps = layoutEmojiStamps(
            stroke.points.map((p) => ({ x: p.x * vb, y: p.y * vb })),
            spacing,
            stroke.emojiJitter,
            size,
            index,
            stroke.emojiRotation ?? 15,
          );
          return stamps.map((stamp, i) => (
            <text
              key={`e${index}-${i}`}
              x={stamp.x}
              y={stamp.y}
              fontSize={size}
              textAnchor="middle"
              dominantBaseline="central"
              transform={`rotate(${stamp.rotation} ${stamp.x} ${stamp.y})`}
              opacity={stroke.opacity ?? 1}
            >
              {stroke.emoji ?? ''}
            </text>
          ));
        }
        if (stroke.tool === 'eraser') return null;
        const px = stroke.points.map((p) => ({ x: p.x * vb, y: p.y * vb }));
        const d = tracePathD(px);
        const widthScale = drawingWidthScale(stroke.sourceWidth, vb);
        return drawingPaintPasses(stroke.tool, stroke.opacity).map((pass, i) => (
          <path
            key={`s${index}-${i}`}
            d={d}
            fill="none"
            stroke={stroke.color}
            strokeWidth={stroke.width * widthScale * pass.width}
            strokeLinecap={stroke.tool === 'highlighter' ? 'butt' : 'round'}
            strokeLinejoin="round"
            opacity={pass.alpha}
            style={pass.blend !== 'normal' ? { mixBlendMode: pass.blend } : undefined}
          />
        ));
      })}
    </svg>
  );
}

// ── Decorative layer ───────────────────────────────────────────────
// Icon stickers persist their picked Ionicons glyph in `icon` — render
// the same glyph (react-icons/io5 is the same family). The map covers
// the picker catalogue (StickerCategories.ts) plus the shape fallbacks;
// an unknown name falls through to the authored shape primitive.

const IONICONS: Record<string, IconType> = {
  'ellipse-outline': IoEllipseOutline,
  'square-outline': IoSquareOutline,
  'triangle-outline': IoTriangleOutline,
  'star-outline': IoStarOutline,
  'heart-outline': IoHeartOutline,
  'stop-outline': IoStopOutline,
  'arrow-up': IoArrowUp,
  'arrow-down': IoArrowDown,
  'arrow-back': IoArrowBack,
  'arrow-forward': IoArrowForward,
  'checkmark-circle-outline': IoCheckmarkCircleOutline,
  'close-circle-outline': IoCloseCircleOutline,
  'help-circle-outline': IoHelpCircleOutline,
  'alert-circle-outline': IoAlertCircleOutline,
  'information-circle-outline': IoInformationCircleOutline,
  'at-outline': IoAtOutline,
  'flower-outline': IoFlowerOutline,
  'gift-outline': IoGiftOutline,
  'diamond-outline': IoDiamondOutline,
  'ribbon-outline': IoRibbonOutline,
};

function DecorativeContent({ layer }: { layer: Extract<CreatorLayer, { type: 'decorative' }> }) {
  const { payload } = layer;
  const fillColor = payload.fillColor ?? 'var(--color-brand)';

  if (payload.icon && IONICONS[payload.icon]) {
    const Glyph = IONICONS[payload.icon];
    return (
      <div
        className="flex h-full w-full items-center justify-center shadow-floating"
        style={{ opacity: payload.opacity }}
      >
        <Glyph size="100%" color={fillColor} />
      </div>
    );
  }

  switch (payload.shape) {
    case 'circle':
      return <div className="h-full w-full rounded-full shadow-floating" style={{ backgroundColor: fillColor, opacity: payload.opacity }} />;
    case 'square':
      return <div className="h-full w-full rounded-md shadow-floating" style={{ backgroundColor: fillColor, opacity: payload.opacity }} />;
    case 'line':
      return (
        <div className="flex h-full w-full items-center" style={{ opacity: payload.opacity }}>
          <div className="h-1 w-full rounded-sm" style={{ backgroundColor: fillColor }} />
        </div>
      );
    case 'arrow':
      // The layer container already applies layer.rotation — rotating
      // the glyph again here would double the angle.
      return (
        <div className="flex h-full w-full items-center justify-center" style={{ opacity: payload.opacity }}>
          <IoArrowUp size="100%" color={fillColor} />
        </div>
      );
    case 'star':
      return (
        <div className="flex h-full w-full items-center justify-center shadow-floating" style={{ opacity: payload.opacity }}>
          <IoStar size="100%" color={fillColor} />
        </div>
      );
    case 'heart':
      return (
        <div className="flex h-full w-full items-center justify-center shadow-floating" style={{ opacity: payload.opacity }}>
          <IoHeart size="100%" color={fillColor} />
        </div>
      );
    case 'triangle':
      return (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full" style={{ opacity: payload.opacity }}>
          <polygon points="50,0 100,100 0,100" fill={fillColor} />
        </svg>
      );
    case 'hexagon':
      return (
        <div className="flex h-full w-full items-center justify-center" style={{ opacity: payload.opacity }}>
          <IoStop size="100%" color={fillColor} style={{ transform: 'rotate(45deg)' }} />
        </div>
      );
    default:
      return null;
  }
}

// ── Sticker cards ──────────────────────────────────────────────────

function formatTimerLabel(timerMs: number): string {
  const seconds = Math.round(timerMs / 1000);
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m`;
  return `${seconds}s`;
}

function VoteContent({ layer }: { layer: Extract<CreatorLayer, { type: 'vote' }> }) {
  const { payload } = layer;
  const hasTimer = payload.timerMs !== undefined && payload.timerMs > 0;
  return (
    <Pill className="gap-2" style={payload.backgroundColor ? { backgroundColor: payload.backgroundColor } : undefined}>
      <span className="flex flex-wrap items-center justify-center gap-2">
        <span className="text-center text-body font-semibold text-text-primary">{payload.question}</span>
        {hasTimer ? (
          <span className="flex items-center gap-1 rounded-md bg-surface-alt px-2 py-0.5 text-meta text-text-primary">
            <IoTimeOutline size={12} />
            {formatTimerLabel(payload.timerMs!)}
          </span>
        ) : null}
      </span>
      <span className="flex flex-wrap items-center justify-center gap-2">
        {payload.options.map((opt) => (
          <span key={opt.id} className="min-w-15 rounded-md border border-border bg-surface-alt px-3 py-2 text-center text-caption font-medium text-text-primary">
            {opt.label}
          </span>
        ))}
      </span>
    </Pill>
  );
}

function QuizContent({ layer }: { layer: Extract<CreatorLayer, { type: 'quiz' }> }) {
  const { payload } = layer;
  return (
    <Pill className="items-stretch gap-3">
      <span className="flex items-center gap-2">
        <span className="text-section-title" aria-hidden="true">{payload.emoji}</span>
        <span className="text-body font-semibold text-text-primary">{payload.question}</span>
      </span>
      <span className="flex flex-col gap-2">
        {payload.options.map((opt) => {
          const isCorrect = opt.id === payload.correctOptionId;
          return (
            <span
              key={opt.id}
              className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 ${
                isCorrect ? 'border-success-border bg-success-subtle' : 'border-border bg-surface-alt'
              }`}
            >
              <span className={`clamp-1 text-caption ${isCorrect ? 'font-medium text-success-text' : 'text-text-primary'}`}>
                {opt.label}
              </span>
              {isCorrect ? (
                <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-success">
                  <IoCheckmark size={12} className="text-surface" />
                </span>
              ) : null}
            </span>
          );
        })}
      </span>
    </Pill>
  );
}

function QuestionContent({ layer }: { layer: Extract<CreatorLayer, { type: 'question' }> }) {
  const { payload } = layer;
  return (
    <Pill className="items-stretch gap-2" style={{ backgroundColor: payload.backgroundColor }}>
      <span className="mb-1 text-center text-body font-semibold" style={{ color: payload.textColor }}>
        {payload.prompt}
      </span>
      <span className="flex items-center gap-1.5 rounded-md bg-surface-alt px-2.5 py-2">
        <IoChatbubblesOutline size={14} className="shrink-0 text-text-secondary" />
        <span className="clamp-1 flex-1 text-meta text-text-secondary">{payload.placeholder}</span>
        <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full border border-border bg-surface-alt">
          <IoArrowUp size={11} className="text-text-muted" />
        </span>
      </span>
    </Pill>
  );
}

function EmojiSliderContent({ layer }: { layer: Extract<CreatorLayer, { type: 'emojiSlider' }> }) {
  const { payload } = layer;
  return (
    <Pill className="gap-3">
      <span className="text-center text-body font-semibold text-text-primary">{payload.question}</span>
      <span className="flex w-full flex-row items-center gap-3">
        <span className="text-display-large leading-none" aria-hidden="true">{payload.emoji}</span>
        <span className="relative h-1.5 flex-1 rounded-full bg-surface-alt">
          <span
            className="absolute inset-y-0 left-0 w-1/2 rounded-full"
            style={{ backgroundColor: payload.sliderColor }}
          />
          <span
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-text-primary"
            style={{ left: '50%', borderColor: payload.sliderColor }}
          />
        </span>
        {payload.endLabel ? <span className="text-meta text-text-secondary">{payload.endLabel}</span> : null}
      </span>
    </Pill>
  );
}

function CountdownContent({ layer }: { layer: Extract<CreatorLayer, { type: 'countdown' }> }) {
  const { payload } = layer;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const end = new Date(payload.endDateTime).getTime();
  const remaining = Number.isFinite(end) ? Math.max(0, end - now) : 0;
  const hours = Math.floor(remaining / 3600000);
  const mins = Math.floor((remaining % 3600000) / 60000);
  const secs = Math.floor((remaining % 60000) / 1000);
  const days = Math.floor(hours / 24);
  const timeStr =
    days > 0
      ? `${days}d ${hours % 24}h ${mins}m`
      : `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <div
      className="flex h-full min-h-16 w-full flex-col items-center justify-center rounded-lg px-3 py-2"
      style={{ backgroundColor: payload.color }}
      role="timer"
      aria-label={`Countdown, ${payload.label}, ${timeStr}`}
    >
      <span className="mb-0.5 flex items-center gap-1">
        <IoTimeOutline size={12} color={payload.textColor} />
        <span className="text-meta font-semibold uppercase tracking-wide" style={{ color: payload.textColor }}>
          {payload.label}
        </span>
      </span>
      <span className="tnum text-screen-title font-medium tracking-wide" style={{ color: payload.textColor }}>
        {timeStr}
      </span>
    </div>
  );
}

function TimeContent({ layer }: { layer: Extract<CreatorLayer, { type: 'time' }> }) {
  const { payload } = layer;
  const date = new Date(payload.displayTime);
  const timeStr =
    payload.format === 'time'
      ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
      : payload.format === 'date'
        ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
        : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <div
      className="flex h-full min-h-9 w-full flex-row items-center gap-2 rounded-md px-3 py-2"
      style={{ backgroundColor: payload.backgroundColor ?? 'var(--color-media-overlay-scrim, rgba(0,0,0,0.55))' }}
    >
      <IoTimeOutline size={16} color={payload.textColor} />
      <span className="clamp-1 text-caption font-medium" style={{ color: payload.textColor }}>
        {timeStr}
      </span>
    </div>
  );
}

function WeatherContent({ layer }: { layer: Extract<CreatorLayer, { type: 'weather' }> }) {
  const { payload } = layer;
  return (
    <div
      className="flex h-full min-h-11 w-full flex-row items-center gap-2 rounded-md px-3 py-2.5"
      style={{ backgroundColor: payload.backgroundColor ?? 'var(--color-media-overlay-scrim, rgba(0,0,0,0.55))' }}
    >
      <span className="text-price-list leading-none" aria-hidden="true">{payload.emoji}</span>
      <span className="flex flex-col">
        <span className="clamp-1 text-caption font-medium" style={{ color: payload.textColor }}>
          {Math.round(payload.temperature)}° {payload.condition}
        </span>
        {payload.locationName ? (
          <span className="clamp-1 text-meta opacity-70" style={{ color: payload.textColor }}>
            {payload.locationName}
          </span>
        ) : null}
      </span>
    </div>
  );
}

function MusicContent({ layer }: { layer: Extract<CreatorLayer, { type: 'music' }> }) {
  const { payload } = layer;
  return (
    <div className="flex h-full min-h-14 w-full flex-row items-center gap-3 rounded-lg bg-overlay px-3 py-3" style={{ opacity: payload.opacity }}>
      {payload.artworkUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={payload.artworkUrl} alt="" className="h-10 w-10 rounded-sm object-cover shadow-floating" />
      ) : (
        <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-brand/20">
          <IoMusicalNotes size={16} className="text-brand" />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="clamp-1 text-caption text-scrim-text-primary">{payload.trackName}</span>
        {payload.artistName ? (
          <span className="clamp-1 text-meta text-scrim-text-secondary">{payload.artistName}</span>
        ) : null}
      </span>
      <span className="flex h-5.5 w-5.5 items-center justify-center rounded-full bg-scrim-text-tertiary">
        <IoPlay size={12} className="text-scrim-text-primary" />
      </span>
    </div>
  );
}

// ── Product layer ──────────────────────────────────────────────────

/** listingPriceText — the price line the export and the composer draw:
 *  GBP (payload unit), grouped thousands, two decimals only when needed. */
function listingPriceText(amount: number): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return '';
  const pence = Math.round(amount * 100);
  const whole = Math.floor(pence / 100);
  const fraction = pence - whole * 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === 0 ? `£${grouped}` : `£${grouped}.${String(fraction).padStart(2, '0')}`;
}

function ProductContent({ layer }: { layer: Extract<CreatorLayer, { type: 'product' }> }) {
  const { payload } = layer;
  const isSold = payload.availability === 'sold';
  const isDeleted = payload.availability === 'deleted';

  if (payload.snapshotImageUrl) {
    return (
      <div className="relative h-full w-full overflow-hidden rounded-md">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={payload.snapshotImageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 bg-black/55 px-1 py-1">
          <span className="clamp-1 text-meta text-scrim-text-primary">{payload.snapshotTitle || 'Listing'}</span>
          {payload.snapshotPriceGbp !== undefined ? (
            <span className={`tnum text-meta ${isSold ? 'text-danger-text' : isDeleted ? 'text-scrim-text-tertiary' : 'text-brand'}`}>
              {isSold ? 'SOLD' : isDeleted ? 'UNAVAILABLE' : listingPriceText(payload.snapshotPriceGbp)}
            </span>
          ) : null}
        </div>
        {isSold ? (
          <span className="absolute right-2 top-2 rounded-sm bg-danger px-2 py-0.5 text-meta text-scrim-text-primary">
            SOLD
          </span>
        ) : null}
      </div>
    );
  }

  if (payload.hotspotLabel) {
    return (
      <Pill className="flex-row items-center gap-2 rounded-full px-3 py-2">
        <span className="h-1.5 w-1.5 rounded-full border border-brand bg-text-primary" />
        <span className="clamp-1 flex-1 text-meta text-text-primary">{payload.hotspotLabel}</span>
        {payload.snapshotPriceGbp !== undefined && !isSold ? (
          <span className="tnum text-meta text-brand">{listingPriceText(payload.snapshotPriceGbp)}</span>
        ) : null}
      </Pill>
    );
  }

  return (
    <Pill className="gap-1">
      <span className="flex items-center gap-1.5">
        <IoGiftOutline size={14} className="text-text-primary" />
        <span className="clamp-1 text-meta text-text-primary">{payload.snapshotTitle || 'Listing'}</span>
      </span>
      {payload.snapshotPriceGbp !== undefined ? (
        <span className={`tnum text-body ${isSold ? 'text-danger-text' : isDeleted ? 'text-text-muted' : 'text-brand'}`}>
          {isSold ? 'SOLD' : isDeleted ? 'UNAVAILABLE' : listingPriceText(payload.snapshotPriceGbp)}
        </span>
      ) : null}
    </Pill>
  );
}
