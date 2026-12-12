/**
 * useLookVideoSave — save the edited video of a Look to this device.
 *
 * The Look composer lets a person trim, speed up, curve, reverse and freeze
 * a clip and burn text or stickers over it. Until now the only file the
 * composer could produce from that work was a still image: `exportDocumentVideo`
 * existed with a working on-device pipeline behind it (capability refusal,
 * output verification, cancellation, real progress) and no screen ever called
 * it. So the edits were real, the pipeline was real, and the person could not
 * get the video. This hook is the missing connection.
 *
 * What it holds, because the pipeline can do all of it:
 *   - an offer that is checked before it is shown (`canSaveVideo` comes from
 *     the same plan the exporter runs, so the control is not a maybe);
 *   - real progress, capped below 1 until the output file has been verified;
 *   - a Stop that reaches the native session, and a stopped save that is not
 *     delivered — whoever stops a save does not want the file;
 *   - an outcome stated as what happened, including the device's own refusal.
 *
 * What it deliberately does not claim: the full-fidelity render. An edit the
 * single-clip contract cannot express (a volume fade, a filter, an effects
 * recipe, a reframing) is not downgraded silently — the copy points at
 * publishing, where the server renderer does keep those edits.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import * as MediaLibrary from 'expo-media-library/legacy';

import {
  describeOnDeviceVideoSave,
  prepareOnDeviceVideoSave,
  startOnDeviceVideoSave,
  startPreparedVideoSave,
  type PrepareVideoSaveResult,
  type StartedVideoSave,
  type VideoSaveError,
} from '../../export/mediaExportService';
import {
  exportabilityBlockCopy,
} from '../../export/exportability';
import { lookVideoSaveSignal } from '../../export/progressSignal';
import type { OnDeviceVideoSaveCause } from '../../export/videoExportAdapter';
import type { VideoExportUnsupportedReason } from '../../../../modules/thryft-video-export/src';
import type { CreatorDocument, CreatorPage } from '../../core/projectStore/composition';
import type { ExportQuality } from '../../export/ExportQualityPicker';
import { useToast } from '../../../context/ToastContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

/** The translator shape this module's copy functions accept — the same
 *  `t` `useAppTranslation('creator')` returns. Declared structurally so the
 *  exported copy helpers stay callable outside React (tests pass a stub). */
export type VideoSaveTranslate = ReturnType<typeof useAppTranslation>['t'];

/** The haptics a save actually uses. Declared as the shape needed rather than
 *  the whole haptic API, as `useConversationCommerce` and the support hooks
 *  already do — a caller passing `useHaptic()` satisfies it unchanged. */
export type VideoSaveHaptics = {
  light: () => void;
  medium: () => void;
};

export type VideoSaveStatus = 'idle' | 'saving' | 'stopping' | 'savingToPhotos';

export interface VideoSaveState {
  status: VideoSaveStatus;
  /** 0..1 from the native session. Below 1 until the file is verified. */
  progress: number;
}

export interface LookVideoSaveResult {
  /** The on-device pipeline can express this frame right now. */
  canSaveVideo: boolean;
  state: VideoSaveState;
  start: () => Promise<void>;
  stop: () => void;
  /**
   * `exportSnapForPreupload` at the seam this flow actually has: run the
   * export's prepare stage (gate → plan → overlay rasterise → frozen
   * request) while the surface carrying the save action is open, so a
   * later `start()` is only the encode. Idempotent per document revision;
   * a no-op while a save is running or the frame is not saveable.
   */
  warmUp: () => void;
}

/**
 * What a refusal means, in the user's terms. Every branch names the thing
 * that is actually true about their frame or their device — none of them is
 * "something went wrong", and none of them promises a fix this path cannot
 * provide.
 */
export function videoSaveFailureCopy(
  error: VideoSaveError,
  t: VideoSaveTranslate,
): { message: string; tone: 'info' | 'error' } {
  if (error.type === 'cancelled') {
    return { message: t('look.videoSave.cancelled', { defaultValue: 'Video save stopped' }), tone: 'info' };
  }
  if (error.type === 'not_supported') {
    return { message: compositionRefusalCopy(error.cause, t), tone: 'info' };
  }
  if (error.type === 'not_exportable') {
    // The exportability gate's own vocabulary — the composition itself is
    // not in a renderable state, so the copy names the block exactly.
    return { message: exportabilityBlockCopy(error.block), tone: 'info' };
  }
  if (error.type === 'unsupported') {
    return { message: deviceRefusalCopy(error.reason, t), tone: 'info' };
  }
  return { message: t('look.videoSave.failed', { defaultValue: 'Could not save this video' }), tone: 'error' };
}

function compositionRefusalCopy(cause: OnDeviceVideoSaveCause, t: VideoSaveTranslate): string {
  switch (cause) {
    case 'audio_edit_unsupported':
      return t('look.videoSave.causeAudioEdit', { defaultValue: 'Audio fades and volume edits need the full render — publish this Look to get the video with them.' });
    case 'video_edit_unsupported':
      return t('look.videoSave.causeVideoEdit', { defaultValue: 'Filters and effects need the full render — publish this Look to get the video with them.' });
    case 'media_source_remote':
      return t('look.videoSave.causeMediaRemote', { defaultValue: 'This clip is not stored on this device yet, so it cannot be saved from here.' });
    case 'overlay_animated':
      return t('look.videoSave.causeOverlayAnimated', { defaultValue: 'Animated layers need the full render — publish this Look to get the video with them.' });
    case 'gif_overlay':
    case 'overlay_unsupported':
    case 'overlay_render_failed':
      return t('look.videoSave.causeOverlayUnsupported', { defaultValue: 'This frame has layers the on-device save cannot burn in — publishing renders them.' });
    case 'media_masked':
      return t('look.videoSave.causeMediaMasked', { defaultValue: 'A masked clip cannot be saved as video from here.' });
    case 'background_not_supported':
      return t('look.videoSave.causeBackground', { defaultValue: 'This background is not supported for a video save.' });
    case 'multi_page':
    case 'media_layer_count':
    case 'media_not_video':
    case 'no_page':
      return t('look.videoSave.causeNotSingleClip', { defaultValue: 'This frame is not a single video clip.' });
  }
}

function deviceRefusalCopy(reason: VideoExportUnsupportedReason | undefined, t: VideoSaveTranslate): string {
  switch (reason) {
    case 'codec_unavailable':
      return t('look.videoSave.deviceCodec', { defaultValue: 'This device has no decoder for that video format.' });
    case 'decoder_resolution_unavailable':
      return t('look.videoSave.deviceDecoderResolution', { defaultValue: 'This device cannot decode a clip at that size.' });
    case 'encoder_unavailable':
      return t('look.videoSave.deviceEncoder', { defaultValue: 'This device has no encoder for that video format.' });
    default:
      // No reason means the on-device pipeline is not linked in this build.
      // The composed video still exists — publishing renders it server-side.
      return t('look.videoSave.deviceUnavailable', { defaultValue: 'Video saving is not available in this build yet.' });
  }
}

export function useLookVideoSave({
  document,
  page,
  haptic,
  show,
  onSettled,
  pausePlayback,
  quality = 'feed',
}: {
  document: CreatorDocument;
  page: CreatorPage | undefined;
  haptic: VideoSaveHaptics;
  /** Export tier (G7) — 'feed' default keeps prior callers unchanged. */
  quality?: ExportQuality;
  show: ReturnType<typeof useToast>['show'];
  /** Called once when a save reaches its end — saved, refused, stopped or
   *  failed. The surface that hosts the progress uses it to get out of the
   *  way: a toast lives in the app tree (components/Toast.tsx) and a native
   *  Modal presents above it, so an outcome announced behind the sheet is an
   *  outcome nobody reads. */
  onSettled?: () => void;
  /**
   * Deterministic pause at export start (`playbackController.pause`
   * before `prepareExportData`). The Look canvas has no playback clock —
   * its video layer autoplays — so the composer passes the live player's
   * pause. Omitted in tests/headless contexts.
   */
  pausePlayback?: () => void;
}): LookVideoSaveResult {
  const { t } = useAppTranslation('creator');
  const [state, setState] = useState<VideoSaveState>({ status: 'idle', progress: 0 });

  // The overflow row that reports this save lives inside LookOverflowMenu's
  // group list — a different subtree than this hook — so progress travels
  // through the shared signal rather than props. `progress` is null while
  // idle so a stale snapshot can never read as "0% of a save".
  useEffect(() => {
    lookVideoSaveSignal.publish(
      state.status === 'saving'
        ? { active: true, progress: state.progress }
        : { active: false, progress: null },
    );
  }, [state]);

  const canSaveVideo = page
    ? describeOnDeviceVideoSave(document, page.id).supported
    : false;

  const cancelRef = useRef<(() => void) | null>(null);
  const phaseRef = useRef<VideoSaveStatus>('idle');
  const mountedRef = useRef(true);
  // The warmed prepare, keyed by the exact document object it was built
  // from. A document is immutable once committed, so identity is the
  // freshness check — a prepared request for a previous revision is a
  // stale artifact, never a valid commit.
  const preparedRef = useRef<{
    document: CreatorDocument;
    pageId: string;
    quality: ExportQuality;
    result: PrepareVideoSaveResult;
  } | null>(null);
  const preparingRef = useRef<{
    document: CreatorDocument;
    pageId: string;
    quality: ExportQuality;
    promise: Promise<PrepareVideoSaveResult>;
  } | null>(null);

  const stop = useCallback(() => {
    if (phaseRef.current !== 'saving') return;
    phaseRef.current = 'stopping';
    setState((current) => ({ ...current, status: 'stopping' }));
    cancelRef.current?.();
  }, []);

  /**
   * Prepare the export while the surface carrying the save action is
   * open — the `exportSnapForPreupload` semantic at the seam this flow
   * actually has. Only ever runs for a frame the offer already accepted:
   * warming a frame the plan declined would be speculative work for an
   * action that cannot be taken. A refusal isn't shown here — `start`
   * surfaces the prepared result's typed error when the tap commits.
   */
  const warmUp = useCallback(() => {
    if (!page || phaseRef.current !== 'idle') return;
    if (!describeOnDeviceVideoSave(document, page.id).supported) return;
    if (preparedRef.current?.document === document && preparedRef.current.pageId === page.id && preparedRef.current.quality === quality) return;
    if (preparingRef.current?.document === document && preparingRef.current.pageId === page.id && preparingRef.current.quality === quality) return;

    const entry = {
      document,
      pageId: page.id,
      quality,
      promise: prepareOnDeviceVideoSave(document, page.id, {
        quality,
        jobId: `look-save-${document.id}-${page.id}`,
      }),
    };
    preparingRef.current = entry;
    void entry.promise
      .then((result) => {
        if (preparingRef.current === entry) {
          preparingRef.current = null;
          preparedRef.current = {
            document: entry.document,
            pageId: entry.pageId,
            quality: entry.quality,
            result,
          };
        }
      })
      .catch(() => {
        // A warm-up that threw is dropped silently — it is speculative
        // work, not a user action. `start` re-runs the same prepare and
        // surfaces whatever it says.
        if (preparingRef.current === entry) preparingRef.current = null;
      });
  }, [document, page, quality]);

  const start = useCallback(async () => {
    if (!page || phaseRef.current !== 'idle') return;
    if (!describeOnDeviceVideoSave(document, page.id).supported) return;

    phaseRef.current = 'saving';
    setState({ status: 'saving', progress: 0 });

    const isStopping = () => phaseRef.current === 'stopping';
    let saveActive = true;
    const jobId = `look-save-${document.id}-${page.id}`;
    const onProgress = (progress: number) => {
      if (!saveActive || !mountedRef.current || phaseRef.current !== 'saving') return;
      setState((prev) => (prev.status === 'saving' ? { ...prev, progress } : prev));
    };

    try {
      pausePlayback?.();
      haptic.light();
      // The permission request sits INSIDE the try: a rejected await
      // (permission module error, not a denial) must still reach the
      // finally below — outside it, runningRef stayed true and the sheet
      // was stuck on 'saving' with a dead Stop.
      const permission = await MediaLibrary.requestPermissionsAsync(true);
      if (isStopping()) throw { type: 'cancelled' } satisfies VideoSaveError;
      if (!permission.granted) {
        show(t('look.export.allowPhotoAccess'), 'info');
        return;
      }

      // Consume the warm-up when it is still fresh for this document —
      // the tap is then only the encode stage. Anything stale or absent
      // falls back to the composed prepare+start, so the save is honest
      // about what it rendered either way.
      let warmed = preparedRef.current?.document === document && preparedRef.current.pageId === page.id && preparedRef.current.quality === quality
        ? preparedRef.current.result
        : null;
      if (!warmed && preparingRef.current?.document === document && preparingRef.current.pageId === page.id && preparingRef.current.quality === quality) {
        warmed = await preparingRef.current.promise.catch(() => null);
      }
      preparedRef.current = null;
      preparingRef.current = null;

      // Stopped while a warm-up was being awaited — never reach the
      // encode stage.
      if (isStopping()) throw { type: 'cancelled' } satisfies VideoSaveError;

      let started: StartedVideoSave;
      if (warmed !== null) {
        // A warmed refusal is the gate's answer — surface its typed error
        // through the same path as a fresh one.
        if (!warmed.ok) throw warmed.error;
        started = startPreparedVideoSave(warmed.prepared, { onProgress });
      } else {
        started = startOnDeviceVideoSave(document, page.id, {
          quality,
          jobId,
          onProgress,
        });
      }
      cancelRef.current = started.cancel;
      // Stopped between the warm-up resolve and the commit: hand the
      // encode a session that is already cancelled.
      if (isStopping()) started.cancel();

      const result = await started.promise;
      // Native cancellation is cooperative. Stop can arrive while an already
      // verified file is crossing the bridge, so check again before Photos.
      if (isStopping()) throw { type: 'cancelled' } satisfies VideoSaveError;
      cancelRef.current = null;
      phaseRef.current = 'savingToPhotos';
      setState({ status: 'savingToPhotos', progress: 1 });
      await MediaLibrary.saveToLibraryAsync(result.uri);
      if (mountedRef.current) {
        haptic.medium();
        show(t('look.export.savedToCameraRoll'), 'success');
      }
    } catch (error) {
      const failure: VideoSaveError = isStopping() ? { type: 'cancelled' } : error as VideoSaveError;
      const copy = videoSaveFailureCopy(failure, t);
      if (copy.tone === 'error') {
        console.warn('[LookVideoSave] export failed', error);
      }
      if (mountedRef.current) show(copy.message, copy.tone);
    } finally {
      saveActive = false;
      phaseRef.current = 'idle';
      cancelRef.current = null;
      if (mountedRef.current) {
        setState({ status: 'idle', progress: 0 });
      }
      onSettled?.();
    }
  }, [document, page, haptic, show, onSettled, pausePlayback, t, quality]);

  // Leaving the composer leaves the save with it. An encode that outlives the
  // screen would finish into a file no one asked for any more.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (phaseRef.current === 'saving') {
        phaseRef.current = 'stopping';
        cancelRef.current?.();
      }
      lookVideoSaveSignal.publish({ active: false, progress: null });
    };
  }, []);

  return { canSaveVideo, state, start, stop, warmUp };
}
