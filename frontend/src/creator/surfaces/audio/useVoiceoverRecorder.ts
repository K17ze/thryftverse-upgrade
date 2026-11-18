/**
 * useVoiceoverRecorder — microphone capture for creator voiceover tracks.
 *
 * Wraps expo-audio's `useAudioRecorder` (HIGH_QUALITY preset → `.m4a` AAC,
 * accepted by `validateCreatorAudioFile`) behind a small state machine the
 * audio sheet can render directly:
 *
 *   idle → requesting → recording → recorded
 *                    ↘ denied / error   (recoverable — retry or dismiss)
 *
 * The recorded file stays on-device until "Use recording" routes it through
 * `uploadAudioSelection` with `sourceType: 'voiceover'` — the same upload +
 * validation path as a picked file, so size/MIME/duration contracts are
 * identical. Ducking already treats the resulting track as the priority
 * source (AudioConfig.duckingEnabled is sheet-driven, independent of
 * sourceType).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { getInfoAsync } from 'expo-file-system/legacy';
import {
  voiceoverTakeFromStatus,
  type VoiceoverRecording,
} from './voiceoverRecordingUtils';

export type { VoiceoverRecording } from './voiceoverRecordingUtils';
export { formatVoiceoverElapsed } from './voiceoverRecordingUtils';

export type VoiceoverRecorderStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'recorded'
  | 'denied'
  | 'error';

export interface UseVoiceoverRecorderResult {
  status: VoiceoverRecorderStatus;
  /** Live elapsed seconds while recording (0 otherwise). */
  elapsedSeconds: number;
  /** The finished take, present only in 'recorded' status. */
  recording: VoiceoverRecording | null;
  /** Requests permission (if needed), prepares and starts capture. */
  start: () => Promise<void>;
  /** Stops capture and freezes the take for review. */
  stop: () => Promise<void>;
  /** Discards the current take (or an in-progress one) back to idle. */
  reset: () => void;
}

export function useVoiceoverRecorder(): UseVoiceoverRecorderResult {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const [status, setStatus] = useState<VoiceoverRecorderStatus>('idle');
  const [recording, setRecording] = useState<VoiceoverRecording | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Never leave the mic hot after the sheet unmounts.
      try {
        if (recorderState.isRecording) recorder.stop();
      } catch {
        // Recorder may already be released — nothing to clean up.
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = useCallback(async () => {
    setStatus('requesting');
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!mountedRef.current) return;
      if (!permission.granted) {
        setStatus('denied');
        return;
      }
      await recorder.prepareToRecordAsync();
      if (!mountedRef.current) return;
      recorder.record();
      setRecording(null);
      setStatus('recording');
    } catch {
      if (mountedRef.current) setStatus('error');
    }
  }, [recorder]);

  const stop = useCallback(async () => {
    if (status !== 'recording') return;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      // recorder.currentTime is authoritative post-stop (seconds); the
      // hook state lags by a render.
      const durationSeconds = recorder.currentTime ?? 0;
      let sizeBytes = 0;
      if (uri) {
        try {
          const info = await getInfoAsync(uri);
          sizeBytes = info.exists ? (info as { size?: number }).size ?? 0 : 0;
        } catch {
          sizeBytes = 0;
        }
      }
      if (!mountedRef.current) return;
      const take = voiceoverTakeFromStatus(uri, durationSeconds, sizeBytes);
      if (take) {
        setRecording(take);
        setStatus('recorded');
      } else {
        // Too short / unreadable — treat as a failed take, not a crash.
        setStatus('error');
      }
    } catch {
      if (mountedRef.current) setStatus('error');
    }
  }, [recorder, status]);

  const reset = useCallback(() => {
    if (recorderState.isRecording) {
      try {
        recorder.stop();
      } catch {
        // Already stopped — fall through to the state reset.
      }
    }
    setRecording(null);
    setStatus('idle');
  }, [recorder, recorderState.isRecording]);

  return {
    status,
    elapsedSeconds: status === 'recording' ? (recorderState.durationMillis ?? 0) / 1000 : 0,
    recording,
    start,
    stop,
    reset,
  };
}
