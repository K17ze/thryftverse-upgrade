/**
 * usePosterDraftExport — draft export for the Poster composer (Edits
 * parity: export without posting).
 *
 * Extracted from PosterComposerScreen (pure extraction — no behavioral
 * change). Renders the active page to an image via the export service
 * (native module or JS Skia fallback) and saves it to the camera roll.
 * Video compositions stay hidden until the native export module is linked —
 * the JS path cannot decode video sources, so the control is omitted
 * rather than shown as a fake affordance.
 *
 * Export grammar (snap_editor_export parity): the exportability gate runs
 * before any render work — the control is only offered when the
 * composition is exportable, and the tap re-checks before rendering, so a
 * refusal is named rather than discovered mid-render. Playback is paused
 * deterministically at export start (`playbackController.pause` before
 * `prepareExportData`) so the frame being rendered is not moving under
 * the renderer.
 *
 * When the local renderer refuses because it has no drawing for a layer kind
 * the composition carries, the same document is framed by the API's composition
 * renderer and saved from those bytes (`serverFrameExport`). The control itself
 * is unchanged — the alternative engine is reached only after the person already
 * asked for this frame — so nothing is offered that this device cannot honour.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import * as MediaLibrary from 'expo-media-library/legacy';

import {
  exportDocumentImage,
  isImageExportAvailable,
  imageSaveFailureCopy,
  isUnsupportedLayerRefusal,
} from '../export/mediaExportService';
import { posterDraftExportSignal } from '../export/progressSignal';
import type { ExportQuality } from '../export/ExportQualityPicker';
import {
  renderDraftFrameOnServer,
  serverFrameFailureCopy,
  serverFramePreconditions,
} from '../export/serverFrameExport';
import { saveWorkingDocumentToServer } from '../publish/publishExecution';
import type { CreatorDocumentSaveResult } from '../../services/creatorDocumentsApi';
import {
  getExportability,
  exportabilityBlockCopy,
  isExportRefusal,
} from '../export/exportability';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { CreatorDocument, CreatorPage } from '../core/projectStore/composition';
import type { ToastOptions, ToastType } from '../../context/ToastContext';
import type { useHaptic } from '../../hooks/useHaptic';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

/**
 * Toast presenter returned by useToast.
 */
type ShowToast = (message: string, type?: ToastType, options?: ToastOptions) => void;

export interface UsePosterDraftExportInput {
  /** The composition document being edited. */
  document: CreatorDocument;
  /** The active page (export target); may be undefined before load. */
  page: CreatorPage | undefined;
  /** Haptic engine for press/success feedback. */
  haptic: Haptic;
  /** Toast presenter for permission/success/error notices. */
  show: ShowToast;
  /**
   * Deterministic pause at export start (`playbackController.pause`
   * before `prepareExportData`). The screen passes the playback clock's
   * pause; omitted in tests/headless contexts.
   */
  pausePlayback?: () => void;
}

export interface UsePosterDraftExportResult {
  /** Whether the export service can render the active page. */
  canExportDraft: boolean;
  /** Exports the active page to the camera roll. */
  handleExportDraftImage: () => Promise<void>;
  /**
   * True while a render/save is in flight — the canvas shows a
   * render-in-progress chip so a multi-second export never looks dead.
   * Failure still surfaces through the named toast copy.
   */
  isExporting: boolean;
  /** Export tier picked in the overflow quality row (G7). */
  exportQuality: ExportQuality;
  setExportQuality: (quality: ExportQuality) => void;
}

// ── Hook ─────────────────────────────────────────────────────────────

export function usePosterDraftExport({
  document,
  page,
  haptic,
  show,
  pausePlayback,
}: UsePosterDraftExportInput): UsePosterDraftExportResult {
  // A sticker card's chrome is the theme's, so the export is given the same
  // colours the canvas is painted with rather than a palette the service invented.
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  // The gate decides whether the control exists at all: exportability of
  // the composition AND a render path that can express it. An export that
  // would refuse after the tap is what a dead button looks like from the
  // inside.
  const canExportDraft = useMemo(() => {
    if (!page) return false;
    const gate = getExportability(document, { kind: 'image', pageId: page.id });
    return gate.exportable && isImageExportAvailable(document, page.id);
  }, [document, page]);
  const isExportingRef = useRef(false);
  // Render-in-progress state for the canvas chip — the ref stays the
  // synchronous re-entry guard; this drives the visible indicator.
  const [isExporting, setIsExporting] = useState(false);
  // Export tier (G7) — the overflow sheet's quality row writes here; the
  // export call reads it at tap time so a mid-sheet change applies.
  const [exportQuality, setExportQuality] = useState<ExportQuality>('feed');
  // Server-document save bookkeeping for the server-frame render path.
  // The render reads the persisted creator_documents row — it can never
  // see unsaved local edits — so the working document is synced before
  // the request, hash-gated inside saveWorkingDocumentToServer.
  const serverDocMetaRef = useRef<CreatorDocumentSaveResult | null>(null);

  const handleExportDraftImage = useCallback(async () => {
    if (!page || isExportingRef.current) return;
    isExportingRef.current = true;
    setIsExporting(true);
    // The canvas chip reads progress through the signal — the prop path to
    // PosterCanvasStage crosses surfaces this hook cannot reach. `null`
    // progress = the phase is still indeterminate (gate, permission,
    // prepare); the first real 0..1 event flips the chip to determinate.
    posterDraftExportSignal.publish({ active: true, progress: null });
    // Deterministic pause before any render work — the frame under export
    // must not be a moving target.
    pausePlayback?.();
    try {
      const gate = getExportability(document, { kind: 'image', pageId: page.id });
      if (!gate.exportable) {
        show(exportabilityBlockCopy(gate.block), 'info');
        return;
      }
      haptic.light();
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) {
        show(t('poster.export.allowPhotoAccess'), 'info');
        return;
      }
      const exported = await exportDocumentImage(document, page.id, {
        palette: colors,
        quality: exportQuality,
        // Both render paths honour this: the native module reports real
        // frame progress and jsExportImage emits milestone progress
        // (0.05 → per-layer → 0.9 → verified). Engines that report nothing
        // leave the chip indeterminate rather than fabricating a percent.
        onProgress: (p) => posterDraftExportSignal.publish({
          active: true,
          progress: Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : null,
        }),
      });
      if (!exported) {
        show(t('poster.export.notAvailable'), 'info');
        return;
      }
      await MediaLibrary.saveToLibraryAsync(exported.uri);
      show(t('poster.export.savedToCameraRoll'), 'success');
      haptic.medium();
    } catch (err) {
      // A gate refusal that slipped past the offer is named, not generic.
      if (isExportRefusal(err)) {
        show(exportabilityBlockCopy(err.block), 'info');
        return;
      }
      console.warn('[PosterComposer] draft export failed', err);
      const named = imageSaveFailureCopy(err, 'poster');

      // The device renderer draws seven of the thirteen overlay kinds. When it
      // refuses because a kind has no drawing here, the same document can still
      // be framed by the renderer that does draw it — the person's intent
      // (save this frame) is unchanged, only the engine moves. The frame is only
      // asked for when this page's media is reachable by the server: a photo
      // that exists solely on this device has no server-side frame, and the
      // local refusal is then the true answer.
      if (isUnsupportedLayerRefusal(err) && serverFramePreconditions(document, page.id).possible) {
        // The local render's last percent must not freeze on the chip
        // while the server frame renders — that phase reports no progress,
        // so the chip goes honestly indeterminate again.
        posterDraftExportSignal.publish({ active: true, progress: null });
        // The server renderer frames the persisted creator_documents row.
        // If the working document has unsaved edits, exporting it as-is
        // would return the last-saved pixels — silently not what is on
        // screen. Sync first; if the sync cannot complete, decline rather
        // than ship a stale frame.
        try {
          await saveWorkingDocumentToServer(document, serverDocMetaRef);
        } catch (syncError) {
          console.warn('[PosterComposer] could not sync document for server frame render', syncError);
          show(t('poster.export.failed'), 'error');
          return;
        }
        const frame = await renderDraftFrameOnServer({ document, pageId: page.id });
        if (frame.ok) {
          await MediaLibrary.saveToLibraryAsync(frame.savedUri);
          show(t('poster.export.savedToCameraRoll'), 'success');
          haptic.medium();
          return;
        }
        console.warn('[PosterComposer] server frame render refused', frame.cause, frame.detail ?? '');
        show(serverFrameFailureCopy(frame.cause, frame.detail), 'error');
        return;
      }

      if (named) {
        show(named, 'error');
        return;
      }
      show(t('poster.export.failed'), 'error');
    } finally {
      isExportingRef.current = false;
      setIsExporting(false);
      posterDraftExportSignal.publish({ active: false, progress: null });
    }
  }, [document, page, haptic, show, pausePlayback, t, exportQuality]);
  return {
    canExportDraft,
    handleExportDraftImage,
    isExporting,
    exportQuality,
    setExportQuality,
  };
}
