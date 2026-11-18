/**
 * useLookDraftExport — draft image export for the Look composer
 * (Edits parity: export without posting).
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 * Renders the look to an image via the export service (native module
 * or JS Skia fallback) and saves to the camera roll. The control is
 * omitted when the service can't render the content (e.g. a video
 * media layer without the native module — JS Skia decodes stills
 * only), never shown as a fake affordance.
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
} from '../../export/mediaExportService';
import {
  getExportability,
  exportabilityBlockCopy,
  isExportRefusal,
} from '../../export/exportability';
import type { ExportQuality } from '../../export/ExportQualityPicker';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorDocument, CreatorPage } from '../../core/projectStore/composition';
import { useToast } from '../../../context/ToastContext';
import type { HapticApi } from './useLookMultiSelectActions';

export function useLookDraftExport({
  document,
  page,
  haptic,
  show,
  pausePlayback,
  quality = 'feed',
}: {
  document: CreatorDocument;
  page: CreatorPage | undefined;
  haptic: HapticApi;
  /** Export tier (G7) — 'feed' default keeps prior callers unchanged. */
  quality?: ExportQuality;
  show: ReturnType<typeof useToast>['show'];
  /**
   * Deterministic pause at export start (`playbackController.pause`
   * before `prepareExportData`). The screen passes the canvas video
   * player's pause; omitted in tests/headless contexts.
   */
  pausePlayback?: () => void;
}) {
  // A sticker card's chrome is the theme's, so the export is given the same
  // colours the canvas is painted with rather than a palette the service invented.
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  // ── Draft export (Edits parity: export without posting) ──────────────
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
        show(t('look.export.allowPhotoAccess'), 'info');
        return;
      }
      const exported = await exportDocumentImage(document, page.id, { palette: colors, quality });
      if (!exported) {
        show(t('look.export.notAvailable'), 'info');
        return;
      }
      await MediaLibrary.saveToLibraryAsync(exported.uri);
      show(t('look.export.savedToCameraRoll'), 'success');
      haptic.medium();
    } catch (err) {
      // A gate refusal that slipped past the offer is named, not generic.
      if (isExportRefusal(err)) {
        show(exportabilityBlockCopy(err.block), 'info');
        return;
      }
      console.warn('[LookComposer] draft export failed', err);
      const named = imageSaveFailureCopy(err, 'look');
      if (named) {
        show(named, 'error');
        return;
      }
      show(t('look.export.failed'), 'error');
    } finally {
      isExportingRef.current = false;
    }
  }, [document, page, haptic, show, pausePlayback, t, quality]);

  return { canExportDraft, handleExportDraftImage };
}
