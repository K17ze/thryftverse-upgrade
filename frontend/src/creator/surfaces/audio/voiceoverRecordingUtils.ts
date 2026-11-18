/**
 * Pure helpers for the voiceover recorder — no expo/RN imports so they
 * stay unit-testable in isolation. The hook (`useVoiceoverRecorder.ts`)
 * owns the expo-audio wiring; this module owns the take/status mapping
 * and HUD time formatting.
 */

export interface VoiceoverRecording {
  uri: string;
  /** Elapsed capture time at stop, milliseconds. */
  durationMs: number;
  /** Real byte size read from the file — required by the audio contract
   *  (sizeBytes <= 0 is rejected as invalid_size). */
  sizeBytes: number;
}

/** Maps a finished recorder state to the sheet-facing take, or null when
 *  the capture produced no usable file. */
export function voiceoverTakeFromStatus(
  uri: string | null | undefined,
  durationSeconds: number,
  sizeBytes: number,
): VoiceoverRecording | null {
  if (!uri || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return null;
  return { uri, durationMs: Math.round(durationSeconds * 1000), sizeBytes };
}

/** Formats elapsed capture time as m:ss for the record HUD. */
export function formatVoiceoverElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}
