// ── Text layer fit and commit policy ─────────────────────────────────
// This module was `creator/canvas/layers/textLayerFit.ts`, beside the canvas
// renderer that measures a glyph block. What it contains is not renderer
// behaviour:
//   * the bounds a text box may have in the document (`TEXT_BOX_MIN_HIT_PX`,
//     `TEXT_BOX_MAX_WIDTH`) and the conversion from a measured glyph block into
//     the normalized width/height a layer carries;
//   * the parity rule that a text or draw layer's *content* scales with
//     `layer.scale`, which exists because the backend export renderer scales the
//     font by that value and the preview must not disagree with it;
//   * the commit policy for an inline text edit, whose whole purpose is that one
//     edit lands in the document as exactly one undo step — and undo is owned by
//     `creator/core/projectStore/history.ts`, not by a feature.
// Three sub-departments call it (the inline text tool, the Look canvas, the
// Poster canvas) and the persistence test in this layer asserts its commit
// policy. In here, it is one module that reads and writes the record every one
// of them is editing.
//
// The padding constants come from the published text system
// (`modules/thryft-media-export/src/textTypography`), the same values the
// on-device exporter and the server renderer subtract to decide what width a
// paragraph wraps to.
import { TEXT_BOX_DEFAULTS } from '../../../../../modules/thryft-media-export/src/textTypography';
import type { CreatorLayer, TextLayer } from './layers';
import { namespaceT } from '../../../../i18n/i18n';

/** Content padding (in unitScale units) TextLayerContent renders around
    the glyph block. Shared so a commit-time fit sizes the box to wrap
    exactly what is drawn, without clipping. The values come from the published
    text system (`TEXT_BOX_DEFAULTS`): the same inset is subtracted from the
    box by the on-device exporter and by the server renderer to get the width
    a paragraph wraps to, so a caption must not reserve 12/8 here and 8/4
    there — the same text would break across different lines depending on
    which renderer drew it. */
export const TEXT_LAYER_PAD_X = TEXT_BOX_DEFAULTS.paddingX;
export const TEXT_LAYER_PAD_Y = TEXT_BOX_DEFAULTS.paddingY;

/** Minimum on-canvas hit size for a text box (both axes). */
export const TEXT_BOX_MIN_HIT_PX = 44;
/** Text wraps rather than overflowing past this normalized width. */
export const TEXT_BOX_MAX_WIDTH = 0.9;

export interface TextLayerPaddingPx {
  x: number;
  y: number;
}

/** Pixel padding around the glyph block for a given background config. */
export function textLayerPaddingPx(
  background: { paddingX: number; paddingY: number } | undefined,
  unitScale: number,
): TextLayerPaddingPx {
  return {
    x: (background?.paddingX ?? TEXT_LAYER_PAD_X) * unitScale,
    y: (background?.paddingY ?? TEXT_LAYER_PAD_Y) * unitScale,
  };
}

export interface TextLayerMeasurement {
  width: number;
  height: number;
}

export interface TextLayerCanvasSize {
  width: number;
  height: number;
}

/**
 * Converts a measured glyph block (canvas px at layer scale 1) into the
 * normalized width/height the layer should carry — the content plus the
 * padding TextLayerContent renders, clamped to a 44pt hit target on both
 * axes and to TEXT_BOX_MAX_WIDTH (the measurement should already be
 * wrapped to that bound; the clamp guards a wider measurement source).
 * Returns null when the measurement is unusable so the caller can keep
 * the layer's existing box.
 */
export function fitTextLayerBox(
  measured: TextLayerMeasurement | null | undefined,
  canvas: TextLayerCanvasSize,
  padding: TextLayerPaddingPx,
): TextLayerMeasurement | null {
  if (!measured || measured.width <= 0 || measured.height <= 0) return null;
  if (canvas.width <= 0 || canvas.height <= 0) return null;
  const minW = TEXT_BOX_MIN_HIT_PX / canvas.width;
  const minH = TEXT_BOX_MIN_HIT_PX / canvas.height;
  return {
    width: Math.min(
      TEXT_BOX_MAX_WIDTH,
      Math.max((measured.width + padding.x * 2) / canvas.width, minW),
    ),
    height: Math.max((measured.height + padding.y * 2) / canvas.height, minH),
  };
}

/**
 * Whether the layer's contents scale with layer.scale via the view
 * transform. Draw layers always do; text layers always do too — the
 * backend export renderer scales the font by layer.scale, so the canvas
 * must do the same for preview/export parity (including legacy text that
 * pre-dates authored typography).
 */
export function layerScalesContent(layer: CreatorLayer): boolean {
  return layer.type === 'draw' || layer.type === 'text';
}

export type TextEditCommitResult = 'added' | 'updated' | 'removed' | 'discarded';

export interface TextEditCommitInput {
  /** True when the edited layer was an inline draft — not yet in page.layers. */
  isDraft: boolean;
  /** The draft template or the existing committed text layer. */
  layer: TextLayer;
  /** Editor output, already trimmed. Empty means "no caption wanted". */
  text: string;
  /** Authored typography/style updates captured while editing. */
  styleUpdates?: Partial<TextLayer['payload']>;
  /** Fitted box from measuring the rendered text, if available. */
  fit?: TextLayerMeasurement | null;
  addLayer: (layer: CreatorLayer) => void;
  updateLayer: (id: string, updates: Partial<CreatorLayer>, label?: string) => void;
  removeLayer: (id: string) => void;
}

/**
 * Applies the inline-edit commit policy in a single document mutation so
 * each text edit lands as exactly one undo step:
 * - draft + empty  → discarded (no document change, no history entry)
 * - draft + text   → one addLayer carrying the final payload and fitted box
 * - existing + empty → removeLayer (undo restores the previous caption)
 * - existing + text  → one updateLayer with the fitted box
 *
 * `addLayer`/`updateLayer`/`removeLayer` are injected rather than imported:
 * the store and the history stack own the mutation, and this module's job is to
 * decide which single mutation an edit means.
 */
export function commitTextEdit({
  isDraft,
  layer,
  text,
  styleUpdates,
  fit,
  addLayer,
  updateLayer,
  removeLayer,
}: TextEditCommitInput): TextEditCommitResult {
  const trimmed = text.trim();
  const size = fit ?? {};
  if (isDraft) {
    if (trimmed.length === 0) return 'discarded';
    addLayer({
      ...layer,
      ...size,
      payload: { ...layer.payload, text: trimmed, ...styleUpdates },
    });
    return 'added';
  }
  if (trimmed.length === 0) {
    removeLayer(layer.id);
    return 'removed';
  }
  updateLayer(layer.id, {
    type: 'text',
    payload: { ...layer.payload, text: trimmed, ...styleUpdates },
    ...size,
  } as Partial<CreatorLayer>, namespaceT('creator')('composer.history.editText'));
  return 'updated';
}
