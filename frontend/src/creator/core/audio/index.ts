/**
 * Audio core module — barrel export for the Thryftverse creator audio system.
 *
 * Per spec 09_POSTER_TIMELINE_CAMERA_AUDIO §10:
 *  P0: source clip volume, music track, mute, offset/trim, fades
 *  P1: real waveform extraction, voiceover, ducking
 *
 * Usage:
 *   import { extractWaveform, computeVolumeAtTime } from '../core/audio';
 */

// ── Waveform extraction ──────────────────────────────────────────────
export {
  extractWaveform,
  clearWaveformCache,
  type WaveformData,
} from './WaveformExtractor';

// ── Beat analysis ────────────────────────────────────────────────────
// GAP-EDT-07 (wave 33): the reference engines name beat tracking as an
// engine capability, not a UI feature — so the analysis lives here and the
// poster timeline consumes it. `analyzeBeatGrid` is pure/testable;
// `useBeatGrid` is the timeline-facing consumer.
export {
  analyzeBeatGrid,
  analyzeWaveformData,
  beatMarkersInWindow,
  BEAT_DEFAULT_MIN_BPM,
  BEAT_DEFAULT_MAX_BPM,
  BEAT_CONFIDENCE_THRESHOLD,
  type BeatAnalysisStatus,
  type BeatGrid,
  type BeatGridOptions,
} from './beatAnalysis';
export { useBeatGrid, BEAT_ANALYSIS_BARS } from './useBeatGrid';

// ── Audio mixing ─────────────────────────────────────────────────────
// Only the volume-at-time fade computation is exported — it is consumed
// by CreatorCanvas for fade-in/out preview parity with export's afade
// filters. The wider mix API (ducking, mix curves) lives in AudioMixer
// for the future multi-track audio surface.
export {
  computeVolumeAtTime,
} from './AudioMixer';
