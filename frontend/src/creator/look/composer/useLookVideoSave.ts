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
  startOnDeviceVideoSave,
  type VideoSaveError,
} from '../../export/mediaExportService';
import type { OnDeviceVideoSaveCause } from '../../export/videoExportAdapter';
import type { VideoExportUnsupportedReason } from '../../../../modules/thryft-video-export/src';
import type { CreatorDocument, CreatorPage } from '../../core/projectStore/composition';
import { useToast } from '../../../context/ToastContext';

/** The haptics a save actually uses. Declared as the shape needed rather than
 *  the whole haptic API, as `useConversationCommerce` and the support hooks
 *  already do — a caller passing `useHaptic()` satisfies it unchanged. */
export type VideoSaveHaptics = {
  light: () => void;
  medium: () => void;
};

export type VideoSaveStatus = 'idle' | 'saving';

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
}

/**
 * What a refusal means, in the user's terms. Every branch names the thing
 * that is actually true about their frame or their device — none of them is
 * "something went wrong", and none of them promises a fix this path cannot
 * provide.
 */
export function videoSaveFailureCopy(
  error: VideoSaveError,
): { message: string; tone: 'info' | 'error' } {
  if (error.type === 'cancelled') {
    return { message: 'Video save stopped', tone: 'info' };
  }
  if (error.type === 'not_supported') {
    return { message: compositionRefusalCopy(error.cause), tone: 'info' };
  }
  if (error.type === 'unsupported') {
    return { message: deviceRefusalCopy(error.reason), tone: 'info' };
  }
  return { message: 'Could not save this video', tone: 'error' };
}

function compositionRefusalCopy(cause: OnDeviceVideoSaveCause): string {
  switch (cause) {
    case 'audio_edit_unsupported':
      return 'Audio fades and volume edits need the full render — publish this Look to get the video with them.';
    case 'video_edit_unsupported':
      return 'Filters and effects need the full render — publish this Look to get the video with them.';
    case 'media_source_remote':
      return 'This clip is not stored on this device yet, so it cannot be saved from here.';
    case 'gif_overlay':
    case 'overlay_unsupported':
    case 'overlay_render_failed':
      return 'This frame has layers the on-device save cannot burn in — publishing renders them.';
    case 'media_masked':
      return 'A masked clip cannot be saved as video from here.';
    case 'background_not_supported':
      return 'This background is not supported for a video save.';
    case 'multi_page':
    case 'media_layer_count':
    case 'media_not_video':
    case 'no_page':
      return 'This frame is not a single video clip.';
  }
}

function deviceRefusalCopy(reason: VideoExportUnsupportedReason | undefined): string {
  switch (reason) {
    case 'codec_unavailable':
      return 'This device has no decoder for that video format.';
    case 'decoder_resolution_unavailable':
      return 'This device cannot decode a clip at that size.';
    case 'encoder_unavailable':
      return 'This device has no encoder for that video format.';
    default:
      // No reason means the on-device pipeline is not linked in this build.
      // The composed video still exists — publishing renders it server-side.
      return 'Video saving is not available in this build yet.';
  }
}

export function useLookVideoSave({
  document,
  page,
  haptic,
  show,
  onSettled,
}: {
  document: CreatorDocument;
  page: CreatorPage | undefined;
  haptic: VideoSaveHaptics;
  show: ReturnType<typeof useToast>['show'];
  /** Called once when a save reaches its end — saved, refused, stopped or
   *  failed. The surface that hosts the progress uses it to get out of the
   *  way: a toast lives in the app tree (components/Toast.tsx) and a native
   *  Modal presents above it, so an outcome announced behind the sheet is an
   *  outcome nobody reads. */
  onSettled?: () => void;
}): LookVideoSaveResult {
  const [state, setState] = useState<VideoSaveState>({ status: 'idle', progress: 0 });

  const canSaveVideo = page
    ? describeOnDeviceVideoSave(document, page.id).supported
    : false;

  const cancelRef = useRef<(() => void) | null>(null);
  const runningRef = useRef(false);

  const stop = useCallback(() => {
    // The session's own promise then rejects with `cancelled`, which is where
    // the state goes back to idle — the stop button never declares the outcome.
    cancelRef.current?.();
  }, []);

  const start = useCallback(async () => {
    if (!page || runningRef.current) return;
    if (!describeOnDeviceVideoSave(document, page.id).supported) return;

    runningRef.current = true;
    haptic.light();
    setState({ status: 'saving', progress: 0 });

    const permission = await MediaLibrary.requestPermissionsAsync(true);
    if (!permission.granted) {
      runningRef.current = false;
      cancelRef.current = null;
      setState({ status: 'idle', progress: 0 });
      show('Allow photo access to save', 'info');
      onSettled?.();
      return;
    }

    const started = startOnDeviceVideoSave(document, page.id, {
      quality: 'feed',
      jobId: `look-save-${document.id}-${page.id}`,
      onProgress: (progress) => {
        setState((prev) => (prev.status === 'saving' ? { ...prev, progress } : prev));
      },
    });
    cancelRef.current = started.cancel;

    try {
      const result = await started.promise;
      await MediaLibrary.saveToLibraryAsync(result.uri);
      haptic.medium();
      show('Saved to camera roll', 'success');
    } catch (error) {
      const copy = videoSaveFailureCopy(error as VideoSaveError);
      if (copy.tone === 'error') {
        console.warn('[LookVideoSave] export failed', error);
      }
      show(copy.message, copy.tone);
    } finally {
      runningRef.current = false;
      cancelRef.current = null;
      setState({ status: 'idle', progress: 0 });
      // Every path that ends a save ends the surface that was showing it.
      onSettled?.();
    }
  }, [document, page, haptic, show, onSettled]);

  // Leaving the composer leaves the save with it. An encode that outlives the
  // screen would finish into a file no one asked for any more.
  useEffect(() => () => { cancelRef.current?.(); }, []);

  return { canSaveVideo, state, start, stop };
}
