import { resolveCreatorAudioContentType } from '../../../../../packages/domain/creatorAudioContract';
import { namespaceT } from '../../../i18n/i18n';

export {
  CREATOR_AUDIO_CONTENT_TYPES,
  CREATOR_AUDIO_FILE_ACCEPT,
  MAX_CREATOR_AUDIO_UPLOAD_BYTES,
  validateCreatorAudioFile,
} from '../../../../../packages/domain/creatorAudioContract';

/**
 * AudioTypes — contracts for the creator audio browser.
 *
 * The native sheet supports user-owned audio files. It does not claim a
 * licensed library or invent tracks; imported audio is uploaded and bound to
 * the media finalization receipt before it enters a composition.
 */

/**
 * A resolved audio track ready for composition layer creation.
 *
 * `sourceType` distinguishes where the audio originates:
 *  - `upload`    — a user-selected and finalized audio file
 *  - `original`  — the video's own recorded audio track
 *  - `voiceover` — a creator-recorded voiceover clip
 *
 * Every selected track is backed by a user-picked source URI.
 */
export interface AudioTrack {
  id: string;
  title: string;
  artist?: string;
  durationMs?: number;
  uri: string;
  sourceType: 'upload' | 'original' | 'voiceover';
  finalizationId?: string;
  mediaAssetId?: string;
  artworkUrl?: string;
  artworkFinalizationId?: string;
  artworkMediaAssetId?: string;
  /** Cached waveform samples (0..1 normalized amplitudes). Populated
   *  by the WaveformExtractor when the track is loaded. */
  waveform?: number[];
}

/**
 * Audio configuration applied to a composition.
 *
 *  - `trackId`         — selected library/voiceover track id, or null when
 *                        only original video audio is used.
 *  - `volume`          — mix volume for the selected track (0.0–1.0).
 *  - `startOffsetMs`   — offset into the track where playback begins
 *                        (0 to track duration). Clamped to the track's
 *                        duration when applied.
 *  - `originalVolume`  — mix volume for the video's original audio
 *                        (0.0–1.0). 0 mutes original audio entirely.
 */
export interface AudioConfig {
  trackId: string | null;
  volume: number;        // 0.0-1.0
  startOffsetMs: number; // 0 to track duration
  originalVolume: number; // 0.0-1.0 for original video audio
  // Audio fade (P1). Smooth volume ramp at start/end of the track.
  fadeInMs: number;      // 0 to track duration
  fadeOutMs: number;     // 0 to track duration
  // Audio ducking (P1). When enabled, the original/background audio is
  // automatically lowered when a voiceover or priority track is active.
  duckingEnabled?: boolean;
  /** 0..1 — how much to lower original audio when the track plays.
   *  0 = fully mute original, 1 = no change. Default: 0.3 */
  duckingLevel?: number;
  // ── Timeline integration (spec 09 §10 P0) ──
  // Trim: where in the source track playback starts/ends. When absent,
  // the full track (from startOffsetMs) is used.
  trimStartMs?: number;
  trimEndMs?: number;
  // ── Selected-track metadata ──
  // Populated by the sheet when an uploaded/voiceover track is selected so
  // the music layer payload records the real track (trackName/artistName/
  // previewUrl feed the sticker label and the waveform in posterDerived).
  // The native sheet sets these values from finalized user uploads.
  trackName?: string;
  artistName?: string;
  /** Source audio URI — feeds the music payload's `previewUrl`. */
  previewUrl?: string;
  /** Source duration — feeds the music payload's `durationMs`. */
  durationMs?: number;
  previewFinalizationId?: string;
  previewMediaAssetId?: string;
  artworkUrl?: string;
  artworkFinalizationId?: string;
  artworkMediaAssetId?: string;
}

/** Backwards-compatible native alias for the shared browser/server policy. */
export const resolveAudioContentType = resolveCreatorAudioContentType;

/** Keep a human-readable user-provided file title within the canonical 120-char field. */
export function titleFromAudioFileName(fileName: string): string {
  const basename = fileName.split(/[\\/]/).pop() ?? '';
  const withoutExtension = basename.replace(/\.[^.]+$/, '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (withoutExtension || namespaceT('creator')('audio.uploadedAudio')).slice(0, 120);
}

export function trackFromAudioUpload(
  upload: { publicUrl: string; finalizationId: string; mediaAssetId?: string; durationMs?: number | null },
  fileName: string,
  sourceType: AudioTrack['sourceType'] = 'upload',
): AudioTrack {
  const title = titleFromAudioFileName(fileName);
  return {
    id: upload.mediaAssetId ?? upload.finalizationId,
    title,
    durationMs: upload.durationMs ?? undefined,
    uri: upload.publicUrl,
    sourceType,
    finalizationId: upload.finalizationId,
    mediaAssetId: upload.mediaAssetId,
  };
}

/**
 * Default audio config: no uploaded track, full original audio volume.
 */
export const DEFAULT_AUDIO_CONFIG: AudioConfig = {
  trackId: null,
  volume: 1,
  startOffsetMs: 0,
  originalVolume: 1,
  fadeInMs: 0,
  fadeOutMs: 0,
};
