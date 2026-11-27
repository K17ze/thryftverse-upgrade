// ───────────────────────────────────────────────────────────────────────────
// CaptionCues — timed caption cues authored as ordinary text layers.
//
// A caption cue is NOT a new layer type. It is a text layer flagged
// `payload.isCaption === true` whose visibility window lives in the existing
// `layer.timeRange` (absolute timeline ms). A cue with no `timeRange` is
// untimed: it resolves to its owning page's window, matching how the timeline
// projector treats every non-media layer. The poster serialization already
// recognizes the marker (compositionContract), the renderer already draws the
// layer, and `addLayerToPage` already normalizes text typography — this module
// only authors and edits records. It adds no rendering, schema or track
// machinery.
//
// The legacy `caption_` id prefix is honored alongside the explicit marker:
// compositionContract treats it as a caption for documents written before the
// flag existed, so cue ops must too — otherwise old cues would be invisible to
// this module while still serializing as captions.
//
// Every function is immutable, pure and returns `null` on invalid input rather
// than producing a corrupt document. History lives above this module: callers
// commit each returned document (or `updates` patch through `updateLayerOnPage`)
// exactly once per user action.
// ───────────────────────────────────────────────────────────────────────────

import type {
  CreatorDocument,
  CreatorLayer,
  TextLayer,
  TextLayerPayload,
} from './index';
import {
  addLayerToPage,
  baseLayer,
  highlightModeFor,
  removeLayerFromPage,
  resolveInlineTextAppearance,
  type HighlightMode,
} from './index';
import { pageSpanMs, pageStartMsById } from './timelineDocOps';
import { makeStableId } from '../../../../utils/createStableId';

/** True when the layer is a caption cue: a text layer flagged `isCaption`,
 *  or a legacy cue identified by the `caption_` id prefix. */
export function isCaptionTextLayer(layer: CreatorLayer): layer is TextLayer {
  return layer.type === 'text'
    && (layer.payload.isCaption === true || layer.id.startsWith('caption_'));
}

/** A caption cue resolved against the timeline: the backing layer plus its
 *  effective absolute window. `timed` is false when the layer stores no
 *  `timeRange` — the window shown is then the owning page's. */
export interface CaptionCue {
  layer: TextLayer;
  /** Index into `document.pages` — cues can live on any page, not just the
   *  active one. */
  pageIndex: number;
  pageId: string;
  startMs: number;
  endMs: number;
  timed: boolean;
}

/**
 * Every caption cue in the document, sorted by resolved start time (then end,
 * then document order) — the order the captions sheet lists them.
 */
export function listDocumentCaptionCues(doc: CreatorDocument): CaptionCue[] {
  const starts = pageStartMsById(doc);
  const cues: CaptionCue[] = [];
  doc.pages.forEach((page, pageIndex) => {
    const pageStart = starts.get(page.id) ?? 0;
    const pageEnd = pageStart + pageSpanMs(page);
    page.layers.forEach((layer) => {
      if (!isCaptionTextLayer(layer)) return;
      const timed = layer.timeRange != null;
      cues.push({
        layer,
        pageIndex,
        pageId: page.id,
        startMs: timed ? layer.timeRange!.startMs : pageStart,
        endMs: timed ? layer.timeRange!.endMs : pageEnd,
        timed,
      });
    });
  });
  cues.sort((a, b) =>
    a.startMs - b.startMs
    || a.endMs - b.endMs
    || a.pageIndex - b.pageIndex
    || doc.pages[a.pageIndex].layers.indexOf(a.layer) - doc.pages[b.pageIndex].layers.indexOf(b.layer),
  );
  return cues;
}

export interface CaptionTimeRange {
  startMs: number;
  endMs: number;
}

/** Default cue length when the user adds a caption at the playhead. */
export const CAPTION_CUE_DEFAULT_DURATION_MS = 2500;
/** Closest two cue edges may sit while remaining independently draggable. */
export const CAPTION_CUE_MIN_GAP_MS = 500;
/** Matches `TextLayerPayloadSchema.text` max — the field is hard-capped. */
export const CAPTION_CUE_MAX_TEXT_LENGTH = 500;
/** Target line length when splitting an over-long cue into consecutive cues. */
export const CAPTION_SPLIT_MAX_CHARS = 42;

/**
 * Clamp a cue range into `bounds` (when given) and require a positive span.
 * Returns null for non-finite input or an empty/inverted range — callers treat
 * null as "reject this edit" rather than writing a corrupt timeRange.
 */
export function normalizeCaptionCueRange(
  startMs: number,
  endMs: number,
  bounds?: { minMs: number; maxMs: number },
): CaptionTimeRange | null {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  let s = startMs;
  let e = endMs;
  if (bounds) {
    const min = Math.min(bounds.minMs, bounds.maxMs);
    const max = Math.max(bounds.minMs, bounds.maxMs);
    s = Math.min(Math.max(s, min), max);
    e = Math.min(Math.max(e, min), max);
  }
  if (e - s < 1) return null;
  return { startMs: Math.round(s), endMs: Math.round(e) };
}

/**
 * The window a new cue occupies when added at `playheadMs`: `CAPTION_CUE_
 * DEFAULT_DURATION_MS` long, shifted to fit inside the page window, and
 * shortened to the page span when the page is shorter than the default.
 * Returns null when the page window is empty.
 */
export function defaultCaptionCueTimeRange(
  pageStartMs: number,
  pageEndMs: number,
  playheadMs: number,
): CaptionTimeRange | null {
  const span = pageEndMs - pageStartMs;
  if (!Number.isFinite(span) || span <= 0) return null;
  const minGap = Math.min(CAPTION_CUE_MIN_GAP_MS, span);
  const desired = Math.min(CAPTION_CUE_DEFAULT_DURATION_MS, span);
  const anchor = Number.isFinite(playheadMs) ? playheadMs : pageStartMs;
  const start = Math.min(
    Math.max(anchor, pageStartMs),
    Math.max(pageStartMs, pageEndMs - minGap),
  );
  const end = Math.min(start + desired, pageEndMs);
  return normalizeCaptionCueRange(start, end);
}

export interface BuildCaptionCueOptions {
  text: string;
  timeRange?: CaptionTimeRange;
  /** Test seam — production callers omit it and get a fresh caption id. */
  id?: string;
}

/**
 * A new caption cue layer: lower-third block (the standard caption anchor),
 * centered, semi-transparent dark highlight with the per-line 'highlight'
 * silhouette — the authored caption look, distinct from poster body text.
 * `addLayerToPage` re-assigns zIndex to top and runs `authorTextTypography`
 * on insert, so callers must route the result through it (or
 * `addCaptionCueToDocument`).
 */
export function buildCaptionCueLayer(options: BuildCaptionCueOptions): TextLayer {
  const base: TextLayerPayload = {
    text: options.text.trim().slice(0, CAPTION_CUE_MAX_TEXT_LENGTH),
    textStyle: 'clean',
    fill: { space: 'srgb', r: 1, g: 1, b: 1, a: 1 },
    textColor: '#ffffff',
    alignment: 'center',
    opacity: 1,
    isCaption: true,
  };
  const appearance = resolveInlineTextAppearance(base, 'semi', '#ffffff');
  const payload: TextLayerPayload = {
    ...base,
    ...appearance,
    // Captions keep the per-line highlight silhouette across style changes —
    // a 'block' caption reads as a sticker, not a caption.
    background: appearance.background
      ? { ...appearance.background, style: 'highlight' as const }
      : appearance.background,
  };
  const layer: TextLayer = {
    ...baseLayer(options.id ?? makeStableId('caption'), 10),
    type: 'text',
    x: 0.5,
    y: 0.78,
    width: 0.88,
    height: 0.14,
    manuallyPositioned: true,
    ...(options.timeRange ? { timeRange: options.timeRange } : {}),
    payload,
  };
  return layer;
}

/**
 * Insert a caption cue on `pageIndex`. Returns the next document plus the new
 * layer id (so the caller can select it), or null when the page is missing,
 * the text is empty after trimming, or a provided timeRange is invalid.
 */
export function addCaptionCueToDocument(
  doc: CreatorDocument,
  pageIndex: number,
  options: { text: string; timeRange?: CaptionTimeRange },
): { document: CreatorDocument; layerId: string } | null {
  const page = doc.pages[pageIndex];
  if (!page) return null;
  const text = options.text.trim().slice(0, CAPTION_CUE_MAX_TEXT_LENGTH);
  if (!text) return null;
  let timeRange: CaptionTimeRange | undefined;
  if (options.timeRange) {
    timeRange = normalizeCaptionCueRange(options.timeRange.startMs, options.timeRange.endMs) ?? undefined;
    if (!timeRange) return null;
  }
  const layer = buildCaptionCueLayer({ text, timeRange, id: makeStableId('caption') });
  return { document: addLayerToPage(doc, pageIndex, layer), layerId: layer.id };
}

/**
 * `updates` patch for `updateLayerOnPage` that rewrites a cue's text.
 * Returns null when the layer is not a cue or the text trims to empty —
 * an empty caption is never written.
 */
export function captionCueTextUpdates(
  layer: CreatorLayer,
  text: string,
): Partial<TextLayer> | null {
  if (!isCaptionTextLayer(layer)) return null;
  const trimmed = text.trim().slice(0, CAPTION_CUE_MAX_TEXT_LENGTH);
  if (!trimmed) return null;
  return {
    type: 'text',
    payload: { ...layer.payload, text: trimmed },
  };
}

/**
 * `updates` patch that writes a cue's absolute `timeRange`, clamped to
 * `bounds` (the cue's page window in practice). Returns null for non-cue
 * layers, invalid ranges, or a no-op identical to the stored range — so a
 * redundant commit never earns a history entry.
 *
 * An untimed cue materializes its resolved window on first write: callers
 * pass the cue's effective end so the untouched edge keeps its value.
 */
export function captionCueTimingUpdates(
  layer: CreatorLayer,
  timeRange: CaptionTimeRange,
  bounds?: { minMs: number; maxMs: number },
): Partial<TextLayer> | null {
  if (!isCaptionTextLayer(layer)) return null;
  const range = normalizeCaptionCueRange(timeRange.startMs, timeRange.endMs, bounds);
  if (!range) return null;
  const current = layer.timeRange;
  if (current && current.startMs === range.startMs && current.endMs === range.endMs) return null;
  return { timeRange: range };
}

/**
 * `updates` patch that sets a cue's highlight mode ('none' | 'semi' |
 * 'solid'). The per-line 'highlight' silhouette is forced back on whenever a
 * box exists — captions never fall back to the block silhouette. Returns null
 * for non-cue layers or when the mode is already active.
 */
export function captionHighlightUpdates(
  layer: CreatorLayer,
  mode: HighlightMode,
): Partial<TextLayer> | null {
  if (!isCaptionTextLayer(layer)) return null;
  if (highlightModeFor(layer.payload) === mode) return null;
  const appearance = resolveInlineTextAppearance(layer.payload, mode, '#ffffff');
  return {
    type: 'text',
    payload: {
      ...layer.payload,
      ...appearance,
      background: appearance.background
        ? { ...appearance.background, style: 'highlight' as const }
        : appearance.background,
    },
  };
}

/**
 * Remove a cue layer, preserving everything else. Returns null when the page
 * or layer is missing, the layer is not a cue, or the layer is locked —
 * matching `removeLayer`'s protection so a locked cue cannot be deleted
 * through this path either.
 */
export function removeCaptionCueFromDocument(
  doc: CreatorDocument,
  pageIndex: number,
  layerId: string,
): CreatorDocument | null {
  const page = doc.pages[pageIndex];
  const layer = page?.layers.find((l) => l.id === layerId);
  if (!page || !layer || !isCaptionTextLayer(layer) || layer.locked) return null;
  return removeLayerFromPage(doc, pageIndex, layerId);
}

/**
 * Word-wrap `text` into chunks of at most `maxChars`, preferring breaks at
 * whitespace. A single word longer than the limit stays whole — splitting
 * mid-word would corrupt the caption. Empty input yields [].
 */
export function splitCaptionText(text: string, maxChars = CAPTION_SPLIT_MAX_CHARS): string[] {
  const limit = Math.max(1, Math.floor(maxChars));
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const chunks: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = word;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Split one cue into consecutive cues covering equal slices of its effective
 * window — timed cues divide their `timeRange`, untimed cues divide the page
 * window (each child gains an explicit range). The replacements inherit the
 * cue's payload styling and keyframes (re-anchored to fresh layer ids) and
 * occupy the cue's z-order slot, so the split is invisible except for the new
 * ids and ranges. Returns null when the layer is not an unlocked cue, the
 * text produces fewer than two chunks, or the window is degenerate.
 */
export function splitCaptionCueInDocument(
  doc: CreatorDocument,
  pageIndex: number,
  layerId: string,
  options?: { maxChars?: number },
): CreatorDocument | null {
  const page = doc.pages[pageIndex];
  const layer = page?.layers.find((l) => l.id === layerId);
  if (!page || !layer || !isCaptionTextLayer(layer) || layer.locked) return null;
  const chunks = splitCaptionText(layer.payload.text, options?.maxChars ?? CAPTION_SPLIT_MAX_CHARS);
  if (chunks.length < 2) return null;

  const pageStart = pageStartMsById(doc).get(page.id) ?? 0;
  const winStart = layer.timeRange?.startMs ?? pageStart;
  const winEnd = layer.timeRange?.endMs ?? pageStart + pageSpanMs(page);
  if (!(winEnd - winStart > 0)) return null;

  const slice = (winEnd - winStart) / chunks.length;
  const index = page.layers.indexOf(layer);
  const replacements = chunks.map((chunk, i) => {
    const id = makeStableId('caption');
    return {
      ...layer,
      id,
      timeRange: {
        startMs: winStart + i * slice,
        endMs: i === chunks.length - 1 ? winEnd : winStart + (i + 1) * slice,
      },
      keyframes: layer.keyframes?.map((kf) => ({
        ...kf,
        id: makeStableId('keyframe'),
        layerId: id,
      })),
      payload: { ...layer.payload, text: chunk },
    };
  });

  const pages = doc.pages.map((p, i) =>
    i === pageIndex
      ? { ...p, layers: [...p.layers.slice(0, index), ...replacements, ...p.layers.slice(index + 1)] }
      : p,
  );
  return { ...doc, pages, updatedAt: new Date().toISOString() };
}
