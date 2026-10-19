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
 */
import { useCallback, useMemo, useRef } from 'react';
import * as MediaLibrary from 'expo-media-library/legacy';

import {
  exportDocumentImage,
  isImageExportAvailable,
  imageSaveFailureCopy,
} from '../export/mediaExportService';
import {
  getExportability,
  exportabilityBlockCopy,
  isExportRefusal,
} from '../export/exportability';
import { useAppTheme } from '../../theme/ThemeContext';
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

  const handleExportDraftImage = useCallback(async () => {
    if (!page || isExportingRef.current) return;
    isExportingRef.current = true;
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
        show('Allow photo access to save', 'info');
        return;
      }
      const exported = await exportDocumentImage(document, page.id, { palette: colors });
      if (!exported) {
        show('Export is not available for this frame', 'info');
        return;
      }
      await MediaLibrary.saveToLibraryAsync(exported.uri);
      show('Saved to camera roll', 'success');
      haptic.medium();
    } catch (err) {
      // A gate refusal that slipped past the offer is named, not generic.
      if (isExportRefusal(err)) {
        show(exportabilityBlockCopy(err.block), 'info');
        return;
      }
      console.warn('[PosterComposer] draft export failed', err);
      const named = imageSaveFailureCopy(err, 'poster');
      if (named) {
        show(named, 'error');
        return;
      }
      show('Could not export frame', 'error');
    } finally {
      isExportingRef.current = false;
    }
  }, [document, page, haptic, show, pausePlayback]);
  return { canExportDraft, handleExportDraftImage };
}
