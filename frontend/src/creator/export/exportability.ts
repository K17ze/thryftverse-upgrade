/**
 * exportability — the pre-render gate (`snap_editor_export` parity:
 * `getExportability`/`Exportability` + `isEntityDurationValid` +
 * `showInvalidDurationAlertIfNeeded`).
 *
 * The grammar the benchmark states: an export refuses an invalid
 * composition *up front*, with a named reason, before any render work
 * starts — not mid-render inside the encoder. Everything this module
 * checks is knowable from the document alone, so it is synchronous and
 * does no I/O: the same answer the export paths run is the answer an
 * interface can ask before it offers the control, which is what keeps an
 * offered export from turning into a refusal after the tap.
 *
 * What this gate does NOT answer is capability — "can this device render
 * this" belongs to the module probes (`isImageExportAvailable`,
 * `describeOnDeviceVideoSave`) and to the device's own refusal inside the
 * export call. The split mirrors the benchmark: `Exportability` is about
 * the composition being valid to render at all; capability is a separate
 * axis that may still decline a valid composition.
 */
import { projectTimeline } from '../core/playback';
import type { CreatorDocument } from '../core/projectStore/composition';
import { namespaceT } from '../../i18n/i18n';

/**
 * The per-clip ceiling an export may render. The app's own input grammar
 * already enforces it — the media picker refuses clips longer than
 * `MAX_VIDEO_DURATION_MS` (60s) and the page schema caps `durationMs` at
 * 60000 — but drafts, recovered documents and migrated compositions can
 * carry longer timelines, and an encoder that discovers a 10-minute
 * composition mid-render has already done the work the gate exists to
 * prevent. Duration validity is per clip (the `isEntityDurationValid`
 * analog): a multi-frame poster is a sequence of entities, each bounded,
 * not one unbounded render.
 */
export const MAX_EXPORT_CLIP_DURATION_MS = 60_000;

/**
 * Why a composition is not exportable. Every member is a fact about the
 * document, not about the device — device refusals arrive separately as
 * `VideoExportError`/`VideoSaveError` from inside the pipeline.
 */
export type ExportabilityBlockReason =
  /** The document carries no pages at all. */
  | 'no_pages'
  /** The requested page is not part of this composition. */
  | 'page_not_found'
  /** A video export was asked for a composition with no media clips. */
  | 'no_media'
  /** A clip projects to zero or negative output time — an encoder would
   *  produce an empty or corrupt file rather than a video. */
  | 'duration_too_short'
  /** A clip's projected output exceeds `MAX_EXPORT_CLIP_DURATION_MS`. */
  | 'duration_too_long';

export interface ExportabilityBlock {
  reason: ExportabilityBlockReason;
  /** The page the offending clip/layer belongs to, when known. */
  pageId?: string;
  /** The offending projected duration, for duration blocks. */
  durationMs?: number;
  /** The bound that was violated, for duration blocks. */
  limitMs?: number;
}

export type Exportability =
  | { exportable: true }
  | { exportable: false; block: ExportabilityBlock };

/**
 * What is being exported. An image export renders a single frame — a
 * still has no duration, so duration validity does not apply to it. A
 * video export renders the projected timeline, so every clip's duration
 * is checked.
 */
export type ExportTarget =
  | { kind: 'image'; pageId: string }
  | { kind: 'video' };

function refuse(block: ExportabilityBlock): Exportability {
  return { exportable: false, block };
}

/**
 * Is this composition in a state that may be exported at all?
 *
 * Runs before any render work — this is the check `exportDocumentImage`,
 * `exportDocumentVideo`, `exportThumbnail` and the on-device video save
 * all run first, and the same check an interface can run to decide
 * whether to offer the control at all.
 */
export function getExportability(
  document: CreatorDocument,
  target: ExportTarget,
): Exportability {
  if (document.pages.length === 0) {
    return refuse({ reason: 'no_pages' });
  }

  if (target.kind === 'image') {
    const page = document.pages.find((p) => p.id === target.pageId);
    if (!page) {
      return refuse({ reason: 'page_not_found', pageId: target.pageId });
    }
    // A still has no duration axis — any page that exists is renderable.
    return { exportable: true };
  }

  // Video export — duration validity over the projected timeline, the
  // `isEntityDurationValid` check: each clip is an entity and must land
  // inside (0, MAX_EXPORT_CLIP_DURATION_MS].
  const timeline = projectTimeline(document);
  if (timeline.clips.length === 0) {
    return refuse({ reason: 'no_media' });
  }
  for (const clip of timeline.clips) {
    if (!(clip.durationMs > 0)) {
      return refuse({
        reason: 'duration_too_short',
        pageId: clip.pageId,
        durationMs: clip.durationMs,
      });
    }
    if (clip.durationMs > MAX_EXPORT_CLIP_DURATION_MS) {
      return refuse({
        reason: 'duration_too_long',
        pageId: clip.pageId,
        durationMs: clip.durationMs,
        limitMs: MAX_EXPORT_CLIP_DURATION_MS,
      });
    }
  }
  return { exportable: true };
}

// ── The typed refusal the export paths throw ────────────────────────

/**
 * The error shape an export entry point throws when the gate refuses.
 * Carried as a member of `VideoSaveError` and thrown (never returned as
 * `null`) by `exportDocumentImage`/`exportDocumentVideo`/`exportThumbnail`
 * — `null` in this service means "no render path is linked, fall back to
 * source media", which is a different situation from "this composition
 * may not be rendered".
 */
export interface ExportRefusal {
  type: 'not_exportable';
  block: ExportabilityBlock;
}

export function exportRefusal(block: ExportabilityBlock): ExportRefusal {
  return { type: 'not_exportable', block };
}

export function isExportRefusal(error: unknown): error is ExportRefusal {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { type?: unknown }).type === 'not_exportable' &&
    typeof (error as { block?: unknown }).block === 'object' &&
    (error as { block?: unknown }).block !== null
  );
}

/**
 * What a refusal means, in the user's terms — the copy an alert/toast
 * presenter shows for each block (`showInvalidDurationAlertIfNeeded`'s
 * honest-message counterpart). Every branch names what is actually true
 * about the composition; none is "something went wrong".
 */
export function exportabilityBlockCopy(block: ExportabilityBlock): string {
  // Resolved at call time — a module-level translator would freeze the
  // language at import (see namespaceT's contract in i18n/i18n.ts).
  const t = namespaceT('creator');
  switch (block.reason) {
    case 'no_pages':
      return t('export.exportability.noPages');
    case 'page_not_found':
      return t('export.exportability.pageNotFound');
    case 'no_media':
      return t('export.exportability.noMedia');
    case 'duration_too_short':
      return t('export.exportability.durationTooShort');
    case 'duration_too_long': {
      const limitS = Math.round((block.limitMs ?? MAX_EXPORT_CLIP_DURATION_MS) / 1000);
      return t('export.exportability.durationTooLong', { seconds: limitS });
    }
  }
}
