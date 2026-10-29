/**
 * gridLayout — the media-layer grid-collage feature (IG `video_grid_collage`
 * / `video_static_grid` / `video_grid_zoom` family).
 *
 * The IG technique is UV-space tiling: every cell samples the SAME full
 * frame (`fract(uv * N)`), so an N×N collage shows N² identical copies of
 * the media, each squeezed into its cell. It is a LAYOUT effect, not a
 * transform — which is why it does not live in `motionEffects.ts` (the
 * `grid-zoom` motion preset is the honest single-layer-transform read of
 * the same grammar; this field is the real thing).
 *
 * Authored shape (`mediaLayer.payload.gridLayout`):
 *   { size: 2..8, introMs: 0..5000 }
 *
 *   - `size` is the square grid dimension (IG's static_grid "amount":
 *     default 3, range 2–8; the picker offers 2/3/4).
 *   - `introMs` is the grid_collage `fixedIntro` — a linear reveal where
 *     the single full-frame image zooms out into the N×N grid over the
 *     first `introMs` of the clip (manifest: 2000 ms default, 0.5–5.0 s
 *     range, linear curve). 0 = static grid from the first frame
 *     (the `video_static_grid` grammar).
 *
 * Rendering contract (the degrade table every surface honours):
 *
 *   - Editor/viewer, image layers — REAL: a single Skia ImageShader in
 *     `repeat` tile mode whose local matrix scales the layer-fitted image
 *     by `gridPatternScale` about the layer centre. s = 1/N paints the N×N
 *     grid; animating s from 1 → 1/N is the intro (centre-anchored, the
 *     same read as the iglu's center-cell zoom).
 *   - Editor/viewer, video layers — the native VideoView cannot be
 *     sampled per-pixel (the `skiaVideoFrames` capability is hidden
 *     today), so the preview tiles the layer's POSTER FRAME in a view
 *     grid — the authored layout is fully real, only the per-cell frames
 *     are static. When `skiaVideoFrames` ships, the same repeat-shader
 *     path covers live decode.
 *   - Still export (device `jsExportImage` + backend `sharp`) — REAL:
 *     the layer's fitted raster is drawn once per cell at the layer's
 *     fit (each cell = the whole layer content at 1/N). The intro is
 *     motion; a still carries the settled layout (patternScale = 1/N) —
 *     the same "rest pose" contract as motion effects.
 *   - Video export (backend FFmpeg) — REAL: `split` → per-branch
 *     `scale` → `xstack` tiles the stream into the authored grid, and an
 *     animated `crop` zoom renders the intro (the container-zoom
 *     approximation of the iglu's sampling-window morph — identical at
 *     the endpoints, the same beat between).
 *
 * The same module also carries the `video_grid_zoom` intro (the
 * `grid-zoom` motion preset): the iglu samples
 * `fract((uv−0.5)·3·scale+0.5)` with `scale = mix(1, 1/3, progress)`
 * driven by a fixedIntro — the clip opens as a 3×3 tiling and zooms
 * into the centre cell over 750 ms (exponentialInOut) until the full
 * media fills the frame, then plays normally. That is exactly this
 * module's pattern-scale grammar run in reverse with a different
 * curve: the effective tile count is `3·scale` (3 → 1, continuously),
 * so `gridZoomPatternScale` below evaluates the same `s` every grid
 * renderer already consumes — no renderer changes needed beyond
 * resolving the synthetic grid.
 *
 * This module is intentionally PURE TypeScript with ZERO imports — the same
 * file is vendored verbatim into `backend/api/src/lib/media/gridLayout.ts`
 * and a mirror test asserts the two copies never drift. Do not add imports.
 */

// ── Vocabulary ──────────────────────────────────────────────────────

/**
 * The authored payload shape persisted on
 * `mediaLayer.payload.gridLayout`. Absent field = no collage. Unknown or
 * malformed values normalize to undefined so a document written by a
 * newer build degrades to a single layer rather than failing to render.
 */
export interface GridLayout {
  /** Square grid dimension: `size` columns × `size` rows (2–8). */
  size: number;
  /** Intro reveal duration in ms (0 = static grid — no intro). */
  introMs: number;
}

export const GRID_LAYOUT_MIN_SIZE = 2;
export const GRID_LAYOUT_MAX_SIZE = 8;
export const GRID_LAYOUT_MAX_INTRO_MS = 5000;

/**
 * Defensive parse of a serialized `gridLayout` field. Non-integer sizes
 * round to the nearest cell count (a hand-edited doc still renders);
 * out-of-range values clamp rather than fail. Anything that is not a
 * real grid (missing, non-object, size < 2 after rounding) degrades to
 * undefined — forward-compatible values render as a single layer.
 */
export function normalizeGridLayout(raw: unknown): GridLayout | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const size = (raw as { size?: unknown }).size;
  if (typeof size !== 'number' || !Number.isFinite(size)) return undefined;
  const n = Math.round(size);
  if (n < GRID_LAYOUT_MIN_SIZE) return undefined;
  const intro = (raw as { introMs?: unknown }).introMs;
  const introMs =
    typeof intro === 'number' && Number.isFinite(intro)
      ? Math.max(0, Math.min(GRID_LAYOUT_MAX_INTRO_MS, intro))
      : 0;
  return { size: Math.min(GRID_LAYOUT_MAX_SIZE, n), introMs };
}

// ── Evaluation ──────────────────────────────────────────────────────

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * The pattern scale at `clipTimeMs` — the fraction of the layer the
 * media pattern spans, in [1/size, 1]:
 *
 *   s = 1/size → the N×N grid is fully revealed (every cell shows the
 *   whole layer content at 1/N — `fract(uv*N)` semantics).
 *   s = 1      → a single copy fills the layer (the intro's start pose).
 *
 * The intro is linear per the video_grid_collage manifest (`curve:
 * linear`), running 1 → 1/size over [0, introMs] and holding 1/size
 * afterwards. `introMs = 0` is the static grid — always 1/size, and any
 * clip time past the window evaluates there too.
 */
export function gridPatternScale(
  layout: Pick<GridLayout, 'size' | 'introMs'> | null | undefined,
  clipTimeMs: number,
): number {
  if (!layout || layout.size < GRID_LAYOUT_MIN_SIZE) return 1;
  const rest = 1 / layout.size;
  if (layout.introMs <= 0) return rest;
  const p = clamp01(clipTimeMs / layout.introMs);
  return 1 + (rest - 1) * p;
}

/**
 * The inverse view — the zoom factor a container/grid must carry for
 * renderers that scale the whole grid rather than the sampling pattern
 * (the poster-frame degrade and the FFmpeg `crop` stage): zoom = size at
 * the intro start (one cell fills the frame) decaying to 1 (full grid).
 */
export function gridContainerZoom(
  layout: Pick<GridLayout, 'size' | 'introMs'> | null | undefined,
  clipTimeMs: number,
): number {
  const s = gridPatternScale(layout, clipTimeMs);
  return s > 0 ? 1 / s : 1;
}

// ── Cell geometry ───────────────────────────────────────────────────

export interface GridCellRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The N² cell rects for a layer of `width` × `height` pixels, in
 * row-major order (top-left first — the same order FFmpeg's `xstack`
 * layout walks). Cells span the full layer exactly; renderers draw the
 * whole layer content into each rect.
 */
export function gridCellRects(
  size: number,
  width: number,
  height: number,
): GridCellRect[] {
  const n = Math.max(GRID_LAYOUT_MIN_SIZE, Math.round(size));
  const w = width / n;
  const h = height / n;
  const cells: GridCellRect[] = new Array<GridCellRect>(n * n);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      cells[row * n + col] = { x: col * w, y: row * h, width: w, height: h };
    }
  }
  return cells;
}

// ── FFmpeg emission ─────────────────────────────────────────────────

/**
 * The `xstack` `layout` parameter for an N×N tile — row-major cell
 * origins in units of the first input's width/height (`w0`/`h0`), e.g.
 * size 3 → `0_0|w0_0|2w0_0|0_h0|w0_h0|2w0_0|0_2h0|w0_2h0|2w0_2h0`.
 * The caller splits the source stream into N² branches, scales each to
 * the cell size, and stacks them with `xstack=inputs=N²:layout=…`.
 */
export function gridXstackLayout(size: number): string {
  const n = Math.max(GRID_LAYOUT_MIN_SIZE, Math.round(size));
  const cells: string[] = [];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const x = col === 0 ? '0' : col === 1 ? 'w0' : `${col}w0`;
      const y = row === 0 ? '0' : row === 1 ? 'h0' : `${row}h0`;
      cells.push(`${x}_${y}`);
    }
  }
  return cells.join('|');
}

/**
 * The FFmpeg expression for the intro zoom factor at stream time `t`
 * (seconds) — the container-zoom form of {@link gridPatternScale}:
 * `size` at t = 0 decaying linearly to 1 at `introMs`, pinned at 1
 * afterwards. Consumed inside a `crop` window (`w='iw/ZOOM'`) whose
 * output rescales to the full frame. Returns null for a static grid —
 * no animated stage is emitted.
 */
export function gridIntroZoomExpr(
  layout: Pick<GridLayout, 'size' | 'introMs'> | null | undefined,
): string | null {
  if (!layout || layout.size < GRID_LAYOUT_MIN_SIZE || layout.introMs <= 0) {
    return null;
  }
  const introSec = layout.introMs / 1000;
  // zoom(t) = size − (size−1)·min(1, t/introSec): linear decay size → 1.
  return `max(1,${layout.size}-(${layout.size}-1)*min(1,t/${introSec.toFixed(4)}))`;
}

// ── Grid zoom (video_grid_zoom) ─────────────────────────────────────
//
// The iglu (`video_grid_zoom.iglu`) tiles the frame through a zoom:
//   zoomed = (uv−0.5)·scale+0.5, sample = fract(3·zoomed)
//   scale  = mix(1, 1/3, progress)   — fixedIntro 750 ms exponentialInOut
// At progress = 0 the frame is the 3×3 grid (`fract(3·uv)`); at
// progress = 1 it is the single centre cell — the full media. Between,
// the effective tile count is `3·scale` (3 → 1 continuously): each
// visible cell always shows the whole source, centre-anchored — the
// same sampling this module's `patternScale` expresses.

/** The fixedIntro's fixed grid dimension — the shader hard-codes 3. */
export const GRID_ZOOM_SIZE = 3;
/** The fixedIntro window (ms) — `behavior.durationMs` in the manifest. */
export const GRID_ZOOM_INTRO_MS = 750;

/**
 * Penner exponentialInOut — the manifest's authored `curve` for the
 * fixedIntro. Endpoint-pinned so t = 0/1 land exactly.
 */
function expoInOut(t: number): number {
  const u = clamp01(t);
  if (u === 0 || u === 1) return u;
  return u < 0.5
    ? 0.5 * Math.pow(2, 20 * u - 10)
    : 1 - 0.5 * Math.pow(2, 10 - 20 * u);
}

/**
 * The sampling pattern scale for the `grid-zoom` motion effect at
 * `clipTimeMs`: `s = 1/(3·scale)` runs 1/3 → 1 over the fixedIntro's
 * 750 ms exponentialInOut, then holds 1 (the single centre cell — the
 * plain media). Renderers consume it exactly like an authored
 * `gridLayout` pattern scale: repeat-tile the fitted media at `s`,
 * centre-anchored; `s ≥ 1` is the untiled frame. t = 0 is the grid —
 * the effect's rest pose, so a still of a grid-zoom layer shows the
 * 3×3 tiling (the honest first frame).
 */
export function gridZoomPatternScale(clipTimeMs: number): number {
  const p = expoInOut(clipTimeMs / GRID_ZOOM_INTRO_MS);
  // Tiles per axis N = 3 − 2p (3 → 1); pattern scale is its inverse.
  return 1 / (GRID_ZOOM_SIZE - (GRID_ZOOM_SIZE - 1) * p);
}

/**
 * The FFmpeg container-zoom expression for the `grid-zoom` crop stage —
 * the zoom a centred `crop` window over the 3×3 tiled raster must carry
 * to reproduce the iglu's sampling morph: `z = 3·s` runs 1 (full grid)
 * → 3 (centre cell only) over the intro, pinned at 3 afterwards. Built
 * for a raster whose cells are FULL layer resolution so the end pose is
 * a lossless copy of the source frame — see compositionRenderer.
 */
export function gridZoomCropExpr(): string {
  const introSec = (GRID_ZOOM_INTRO_MS / 1000).toFixed(4);
  const u = `min(1,t/${introSec})`;
  // e(u) = expoInOut; z = 3/(3−2e) = 3·patternScale.
  return `3/(3-2*if(lt(${u},0.5),0.5*pow(2,20*${u}-10),1-0.5*pow(2,10-20*${u})))`;
}
