/**
 * TransitionStage — the view-level compositor for page transitions.
 *
 * Renders the evaluated {@link TransitionFrameSpec} (from the shared pure
 * evaluator in `transitionGraph.ts`) over two frame contents: the outgoing
 * frame `a` and the incoming frame `b`. The same component draws the live
 * mini-previews in the transition rail (placeholder tiles) and the real
 * page composite in the canvas stage (CreatorCanvas instances) — one
 * compositor, so what the rail shows is what playback renders.
 *
 * Grammar coverage:
 *   - per-side transforms (opacity, translate, scale, Z/Y rotation) —
 *     fade/dissolve, slide, zoom, cube, spin, glitch, checkerboard,
 *     jump-cut, unfold, scroll, fall, rock
 *   - progressive clip reveal — the wipe family (bClip insets), which
 *     light-wipe and scanner extend with a colored edge light band;
 *     center-wipe and shape-wipe use symmetric insets, diagonal-wipe a
 *     rotated clip space (bClip.angle)
 *   - multi-window clip reveal — the blinds family (bClips) reveals the
 *     incoming frame through N strip windows; datamosh/morph-flow/frames/
 *     spray strips reuse it with per-window content offsets and film
 *     borders, and the maskwipe family's `bMask` rasterizes into the same
 *     windows (ellipse/circle/heart/blob reveals)
 *   - trailing clones — `bGhost` renders the incoming frame a second time
 *     behind B (clone-slide, emphasis)
 *   - screen-space overlays — white fills (flash/exposure/checkerboard
 *     pulse), chroma tints (glitch), gradient edge bands, ripple rings
 *   - particles — `spec.particles` emitters (fireflies) over the composite
 *   - blur hints — expo-blur BlurView intensity (view-level approximation
 *     of ffmpeg's hblur xfade and the directional ghost blurs)
 *
 * Multi-window cost contract: a `bClips`/`bMask` reveal can emit dozens of
 * windows (blinds 6–10 strips; invert masks rasterize to ~112). Mounting a
 * live copy of `b` per window (an entire CreatorCanvas — Skia layers,
 * images, video players — per strip) was the engine's heaviest path, so
 * the multi-window reveal rasterizes B ONCE into a view snapshot
 * (`Skia.Image.MakeImageFromViewTag` on a single offscreen host) and
 * clips/transforms that bitmap per window inside one Skia canvas. Same
 * spec, same geometry — one live composite instead of N.
 *
 * All transition views are `pointerEvents="none"` — the composite never
 * eats layer gestures on the canvas beneath.
 */
import React from 'react';
import { findNodeHandle, StyleSheet, View, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import {
  Canvas,
  Group,
  Image as SkiaImage,
  RoundedRect,
  Skia,
  type SkImage,
} from '@shopify/react-native-skia';
import {
  rasterizeTransitionMask,
  MASK_RASTER_COLUMNS,
  type TransitionClipInsets,
  type TransitionFrameSpec,
  type TransitionNodeSpec,
  type TransitionOverlaySpec,
  type TransitionParticle,
} from '../../../../../modules/thryft-media-export/src/transitionGraph';
import {
  canSnapshotWindows,
  transitionNodeTransforms,
} from './transitionSnapshot';

export { canSnapshotWindows, transitionNodeTransforms };

// ── Spec → view styles ───────────────────────────────────────────────

/**
 * Map a per-side node spec to a View style. Translations are canvas
 * fractions → px; rotateY is rendered with a perspective transform (the
 * cube turn); rotateZ uses RN's z-axis `rotate`. Exported so the canvas
 * stage can apply the outgoing side's transform to its own live canvas.
 */
export function transitionNodeStyle(n: TransitionNodeSpec, w: number, h: number): ViewStyle {
  const transform: Array<
    | { perspective: number }
    | { translateX: number }
    | { translateY: number }
    | { rotateY: string }
    | { rotate: string }
    | { scale: number }
  > = [];
  if (n.rotateY !== 0) {
    transform.push({ perspective: Math.max(w, h) * 2.4 });
  }
  if (n.translateX !== 0) transform.push({ translateX: n.translateX * w });
  if (n.translateY !== 0) transform.push({ translateY: n.translateY * h });
  if (n.rotateY !== 0) transform.push({ rotateY: `${n.rotateY}deg` });
  if (n.rotateZ !== 0) transform.push({ rotate: `${n.rotateZ}deg` });
  if (n.scale !== 1) transform.push({ scale: n.scale });
  return {
    opacity: n.opacity,
    ...(transform.length > 0 ? { transform } : {}),
  };
}

/** Fractional insets → the window's canvas-space rect (px). */
function windowRect(clip: TransitionClipInsets, w: number, h: number) {
  return {
    x: clip.left * w,
    y: clip.top * h,
    width: Math.max(0, w - (clip.left + clip.right) * w),
    height: Math.max(0, h - (clip.top + clip.bottom) * h),
  };
}

/** The clip container style for the incoming frame (bClip insets → px). */
function clipStyle(clip: TransitionClipInsets | undefined, w: number, h: number): ViewStyle {
  if (!clip) return StyleSheet.absoluteFill as ViewStyle;
  return {
    position: 'absolute',
    left: clip.left * w,
    top: clip.top * h,
    right: clip.right * w,
    bottom: clip.bottom * h,
  };
}

/** Append the alpha byte so 8-digit hex gradients can fade a band out. */
function alphaHex(color: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${color}${a}`;
}

// ── Incoming-frame snapshot ──────────────────────────────────────────

const SNAPSHOT_REFRESH_MS = [240, 560];

/**
 * Rasterize `b` ONCE for the multi-window reveal. The one live mount sits
 * in an offscreen host view — hidden by position, never by alpha (the
 * rasterizer multiplies ancestor opacity into the pixels on both
 * platforms). `MakeImageFromViewTag` draws the view's real rendered
 * content — layout position and parent clipping don't affect the draw —
 * then refresh captures keep the bitmap honest for late-decoding media
 * and live video frames (a video layer's current texture still lands).
 *
 * While the first capture is in flight the reveal renders nothing — the
 * window effectively opens a frame or two late instead of paying the
 * N-mount spike the snapshot exists to avoid.
 */
function useIncomingSnapshot(enabled: boolean): {
  hostRef: React.RefObject<View | null>;
  image: SkImage | null;
  onHostLayout: () => void;
} {
  const hostRef = React.useRef<View>(null);
  const [hostLaidOut, setHostLaidOut] = React.useState(false);
  const [image, setImage] = React.useState<SkImage | null>(null);

  React.useEffect(() => {
    if (!enabled) {
      setHostLaidOut(false);
      setImage(null);
    }
  }, [enabled]);

  React.useEffect(() => {
    if (!enabled || !hostLaidOut) return undefined;
    if (typeof Skia?.Image?.MakeImageFromViewTag !== 'function') return undefined;
    let cancelled = false;
    const capture = () => {
      const tag = hostRef.current ? findNodeHandle(hostRef.current) : null;
      if (tag == null) return;
      void Skia.Image.MakeImageFromViewTag(tag)
        .then((img) => {
          if (!cancelled && img) setImage(img);
        })
        .catch(() => {});
    };
    // First capture after the host has painted a frame, then the refresh
    // captures above — bounded, one raster draw each.
    const raf = requestAnimationFrame(capture);
    const timers = SNAPSHOT_REFRESH_MS.map((ms) => setTimeout(capture, ms));
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      for (const t of timers) clearTimeout(t);
    };
  }, [enabled, hostLaidOut]);

  return { hostRef, image, onHostLayout: () => setHostLaidOut(true) };
}

// ── Overlay layers ───────────────────────────────────────────────────

function EdgeBand({ overlay, w, h }: { overlay: TransitionOverlaySpec; w: number; h: number }) {
  const horizontal = overlay.axis !== 'y';
  const size = (overlay.width ?? 0.18) * (horizontal ? w : h);
  const pos = (overlay.position ?? 0.5) * (horizontal ? w : h) - size / 2;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[alphaHex(overlay.color, 0), alphaHex(overlay.color, overlay.opacity), alphaHex(overlay.color, 0)]}
      start={horizontal ? { x: 0, y: 0.5 } : { x: 0.5, y: 0 }}
      end={horizontal ? { x: 1, y: 0.5 } : { x: 0.5, y: 1 }}
      style={horizontal
        ? { position: 'absolute', left: pos, top: 0, bottom: 0, width: size }
        : { position: 'absolute', top: pos, left: 0, right: 0, height: size }}
    />
  );
}

function TransitionOverlay({ overlay, w, h }: { overlay: TransitionOverlaySpec; w: number; h: number }) {
  if (overlay.ringRadius != null) {
    // Concentric ring stroke (ripple wavefronts) — a centered bordered
    // circle; radius/thickness are fractions of the canvas' small axis.
    const s = Math.min(w, h);
    const r = (overlay.ringRadius ?? 0) * s;
    const thickness = Math.max(1, (overlay.ringThickness ?? 0.05) * s);
    return (
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: (w - 2 * r) / 2,
          top: (h - 2 * r) / 2,
          width: 2 * r,
          height: 2 * r,
          borderRadius: r,
          borderWidth: thickness,
          borderColor: alphaHex(overlay.color, overlay.opacity),
        }}
      />
    );
  }
  if (overlay.axis !== undefined) {
    return <EdgeBand overlay={overlay} w={w} h={h} />;
  }
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: overlay.color, opacity: overlay.opacity }]}
    />
  );
}

// ── Incoming-side clip windows ────────────────────────────────────────

/**
 * One clip window over the incoming frame: the standard inset clip, or a
 * rotated clip space when `clip.angle` is set (diagonal wipes — the insets
 * apply inside the rotated coordinate frame and the canvas-sized content
 * counter-rotates back to axis alignment).
 */
function BClipWindow({
  clip,
  node,
  w,
  h,
  children,
}: {
  clip: TransitionClipInsets | undefined;
  node: TransitionNodeSpec;
  w: number;
  h: number;
  children: React.ReactNode;
}) {
  // Per-window film-frame border (frames family) — width/radius are
  // fractions of the canvas' small axis.
  const s = Math.min(w, h);
  const frameStyle: ViewStyle | undefined = clip?.frame
    ? {
        borderWidth: Math.max(0.5, clip.frame.width * s),
        borderColor: clip.frame.color,
        borderRadius: clip.frame.radius * s,
      }
    : undefined;
  // In-window content displacement (datamosh/morph-flow/frames smears).
  const offsetX = (clip?.offsetX ?? 0) * w;
  const offsetY = (clip?.offsetY ?? 0) * h;
  if (clip?.angle) {
    // A square the size of the canvas diagonal, rotated `clip.angle`°,
    // holds the straight-edge inset clip; the w×h content sits at the
    // square's center and counter-rotates back to axis alignment.
    const diag = Math.hypot(w, h);
    return (
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: (w - diag) / 2,
          top: (h - diag) / 2,
          width: diag,
          height: diag,
          transform: [{ rotate: `${clip.angle}deg` }],
        }}
      >
        <View style={[clipStyle(clip, diag, diag), styles.clip, frameStyle]}>
          <View
            style={[
              styles.clipContent,
              {
                left: (diag - w) / 2 - clip.left * diag + offsetX,
                top: (diag - h) / 2 - clip.top * diag + offsetY,
              },
            ]}
          >
            {/* Counter-rotation and the node's own transform need separate
                views — both write `transform`, and style-array merge would
                drop the counter-rotate. */}
            <View
              style={{ width: w, height: h, transform: [{ rotate: `${-clip.angle}deg` }] }}
            >
              <View style={[{ width: w, height: h }, transitionNodeStyle(node, w, h)]}>
                {children}
              </View>
            </View>
          </View>
        </View>
      </View>
    );
  }
  return (
    <View style={[clipStyle(clip, w, h), styles.clip, frameStyle]} pointerEvents="none">
      <View
        style={[
          styles.clipContent,
          {
            width: w,
            height: h,
            left: -(clip?.left ?? 0) * w + offsetX,
            top: -(clip?.top ?? 0) * h + offsetY,
          },
          transitionNodeStyle(node, w, h),
        ]}
      >
        {children}
      </View>
      {node.blur > 0.5 && (
        <BlurView
          intensity={Math.min(100, node.blur * 4)}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

// ── Snapshot window renderer (multi-window path) ─────────────────────

/**
 * The multi-window reveal drawn from the single B snapshot inside one
 * Skia canvas: per window, a rect clip over the full-frame bitmap with
 * the same content displacement (`offsetX`/`offsetY`), the node's own
 * transform about the frame center (RN pivot parity), and the film-frame
 * border stroke the frames family authors. `bGhost` draws first — behind
 * the windows — when a spec combines a trail with strips.
 *
 * `node.blur` keeps its view-level approximation: per-window BlurViews
 * paint over the canvas at the clip rects, exactly as the live path does.
 */
function SnapshotWindows({
  spec,
  clips,
  image,
  w,
  h,
}: {
  spec: TransitionFrameSpec;
  clips: TransitionClipInsets[];
  image: SkImage;
  w: number;
  h: number;
}) {
  const s = Math.min(w, h);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Canvas style={{ width: w, height: h }}>
        {spec.bGhost && spec.bGhost.opacity > 0.001 && (
          <Group
            origin={{ x: w / 2, y: h / 2 }}
            transform={transitionNodeTransforms(spec.bGhost, w, h)}
            opacity={spec.bGhost.opacity}
          >
            <SkiaImage image={image} x={0} y={0} width={w} height={h} fit="fill" />
          </Group>
        )}
        {clips.map((clip, i) => {
          const rect = windowRect(clip, w, h);
          const border = clip.frame ? Math.max(0.5, clip.frame.width * s) : 0;
          return (
            <Group key={i} clip={Skia.XYWHRect(rect.x, rect.y, rect.width, rect.height)}>
              {/* Same displacement math as BClipWindow: the full frame sits
                  at −(window origin) plus the smear offset, transformed
                  about its own center like the RN view. */}
              <Group
                transform={[
                  { translateX: -clip.left * w + (clip.offsetX ?? 0) * w },
                  { translateY: -clip.top * h + (clip.offsetY ?? 0) * h },
                ]}
              >
                <Group
                  origin={{ x: w / 2, y: h / 2 }}
                  transform={transitionNodeTransforms(spec.b, w, h)}
                  opacity={spec.b.opacity}
                >
                  <SkiaImage image={image} x={0} y={0} width={w} height={h} fit="fill" />
                </Group>
              </Group>
              {clip.frame && (
                <RoundedRect
                  x={rect.x + border / 2}
                  y={rect.y + border / 2}
                  width={Math.max(0, rect.width - border)}
                  height={Math.max(0, rect.height - border)}
                  r={clip.frame.radius * s}
                  style="stroke"
                  strokeWidth={border}
                  color={clip.frame.color}
                />
              )}
            </Group>
          );
        })}
      </Canvas>
      {spec.b.blur > 0.5 &&
        clips.map((clip, i) => {
          const rect = windowRect(clip, w, h);
          return (
            <BlurView
              key={i}
              pointerEvents="none"
              intensity={Math.min(100, spec.b.blur * 4)}
              tint="dark"
              style={{
                position: 'absolute',
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
              }}
            />
          );
        })}
    </View>
  );
}

// ── Component ────────────────────────────────────────────────────────

export interface TransitionStageProps {
  /** The evaluated frame spec for the current progress. */
  spec: TransitionFrameSpec;
  /** Canvas size the spec is denormalized against. */
  width: number;
  height: number;
  /** Outgoing frame content (rendered under spec.a). Optional — the canvas
   *  stage renders its own live A and only needs the B branch + overlays. */
  a?: React.ReactNode;
  /** Incoming frame content (rendered under spec.b, possibly clipped). */
  b?: React.ReactNode;
}

export function TransitionStage({ spec, width, height, a, b }: TransitionStageProps) {
  // Shape-mask reveals (maskwipe family) rasterize into strip windows
  // against the real canvas aspect — one column per slice, the same
  // `bClips` machinery the blinds family already renders.
  const maskWindows = React.useMemo(
    () =>
      spec.bMask
        ? rasterizeTransitionMask(spec.bMask, MASK_RASTER_COLUMNS, width / height)
        : null,
    [spec.bMask, width, height],
  );
  // One clip window per reveal region: `bClips` (strip grids — blinds,
  // datamosh/morph-flow/frames/spray smears) takes precedence, then the
  // rasterized `bMask` windows, otherwise the single `bClip` (or none).
  const bWindows = spec.bClips ?? maskWindows ?? [spec.bClip];
  // Multi-window reveals rasterize the incoming frame once — blinds and
  // invert-mask specs would otherwise mount a live B composite per strip.
  const useSnapshot = b != null && canSnapshotWindows(bWindows);
  const { hostRef, image, onHostLayout } = useIncomingSnapshot(useSnapshot);
  const clips = bWindows.filter((c): c is TransitionClipInsets => c != null);

  return (
    <View style={[styles.root, { width, height }]} pointerEvents="box-none">
      {a != null && (
        <View style={[StyleSheet.absoluteFill, transitionNodeStyle(spec.a, width, height)]}>
          {a}
        </View>
      )}

      {/* A-side blur is a screen-space overlay on the outgoing frame —
          renders even when `a` isn't (the canvas stage transforms its own
          live canvas and only needs the overlay painted over it). */}
      {spec.a.blur > 0.5 && (
        <BlurView
          pointerEvents="none"
          intensity={Math.min(100, spec.a.blur * 4)}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
      )}

      {/* The ONE live B mount for snapshot reveals — parked offscreen so
          the rasterizer reads its real pixels without it painting on
          stage. Kept mounted for the refresh captures above. */}
      {useSnapshot && (
        <View
          ref={hostRef}
          collapsable={false}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={onHostLayout}
          style={[styles.snapshotHost, { width, height, left: -width * 2 }]}
        >
          {b}
        </View>
      )}

      {/* Trailing clone/ghost behind the incoming frame — the clone-slide
          and emphasis families' velocity-scaled duplicate. */}
      {b != null && !useSnapshot && spec.bGhost && spec.bGhost.opacity > 0.001 && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, transitionNodeStyle(spec.bGhost, width, height)]}
        >
          {b}
        </View>
      )}

      {b != null && useSnapshot
        ? image != null && (
            <SnapshotWindows spec={spec} clips={clips} image={image} w={width} h={height} />
          )
        : b != null &&
          bWindows.map((clip, i) => (
            <BClipWindow key={i} clip={clip} node={spec.b} w={width} h={height}>
              {b}
            </BClipWindow>
          ))}

      {spec.overlays.map((overlay, i) => (
        <TransitionOverlay key={i} overlay={overlay} w={width} h={height} />
      ))}

      {/* Screen-space particles (fireflies) — drawn over the composite,
          matching the reference's premultiplied swarm layer. */}
      {spec.particles?.map((particle, i) => (
        <ParticleDot key={i} particle={particle} w={width} h={height} />
      ))}
    </View>
  );
}

/** One particle emitter — a soft-edged dot (fireflies). */
function ParticleDot({ particle, w, h }: { particle: TransitionParticle; w: number; h: number }) {
  const s = Math.min(w, h);
  const r = Math.max(0.5, particle.radius * s);
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: particle.x * w - r,
        top: particle.y * h - r,
        width: 2 * r,
        height: 2 * r,
        borderRadius: r,
        backgroundColor: particle.color,
        opacity: particle.opacity,
      }}
    />
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
  clip: {
    overflow: 'hidden',
  },
  clipContent: {
    position: 'absolute',
  },
  snapshotHost: {
    position: 'absolute',
    top: 0,
  },
});
