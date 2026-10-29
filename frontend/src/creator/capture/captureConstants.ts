// ── Capture tuning constants ─────────────────────────────────────────
// Shared between CreatorCamera and its extracted capture hooks
// (useCameraRecording, useCaptureGestures, useCameraReview).

export const RECORDING_MAX_DURATION = 15000; // 15s max for video

// Swipe-down-to-dismiss is a top-strip gesture only. Touches beginning
// below this height (relative to the viewfinder root) belong to capture
// grammar — focus taps, shutter hold-drag, staging tray — never dismissal.
export const DISMISS_ZONE_HEIGHT = 120; // pt from the top edge

// ── Hands-free capture ──
// 3-second countdown, then recording begins automatically and stops at
// HANDS_FREE_DEFAULT_DURATION. The user can tap to stop early.
export const HANDS_FREE_COUNTDOWN = 3; // seconds
export const HANDS_FREE_DEFAULT_DURATION = 10000; // 10s default
export const HANDS_FREE_MAX_DURATION = 30000; // 30s max

// ── Capture speed modes ──
// vision-camera supports native fps control via the video output's
// recording options. The selected speed multiplier is stored in the clip
// metadata (CreatorInitialMedia.speed) so the timeline/export engine
// can apply it at playback, and the native recording fps is adjusted
// for true slow-motion (high fps) or fast-motion (low fps).
export const DEFAULT_SPEED = '1';

// ── Photobooth ──
// IG's photobooth fires a fixed strip of stills on one shutter tap — a
// short beat between shots so the user can recompose, then the whole
// strip lands in the composer at once (same path as a gallery multi-pick).
export const PHOTOBOOTH_FRAME_COUNT = 4;
// Beat between shots: long enough to recompose (~1s tick), short enough
// that a 4-shot strip finishes before the pose drifts.
export const PHOTOBOOTH_BEAT_MS = 1100;

// ── Boomerang ──
// A short clip handed to the entry flow as a forward+reverse pair — the
// existing `payload.reversed` pipeline (preview seek, FFmpeg reverse+concat)
// renders the bounce on every surface, so the capture side only needs a
// capped take length. IG boomerang bursts are ~1–2s.
export const BOOMERANG_DURATION_MS = 1600;
