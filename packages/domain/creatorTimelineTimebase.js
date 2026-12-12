'use strict';

const DEFAULT_CREATOR_FPS = 30;

/** Resolve the project frame rate, matching the creator document schema. */
function resolveCreatorFps(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 120
    ? value
    : DEFAULT_CREATOR_FPS;
}

function resolveCreatorFrameDurationMs(fps) {
  return 1000 / resolveCreatorFps(fps);
}

/** Resolve FPS from the untrusted canvas field used by legacy documents. */
function resolveCreatorCanvasFps(canvas) {
  if (!canvas || typeof canvas !== 'object' || Array.isArray(canvas)) {
    return DEFAULT_CREATOR_FPS;
  }
  return resolveCreatorFps(canvas.fps);
}

/** Quantize a timeline delta to the nearest project frame. */
function quantizeCreatorTimelineDeltaMs(deltaMs, fps) {
  if (typeof deltaMs !== 'number' || !Number.isFinite(deltaMs)) return 0;
  const frameMs = resolveCreatorFrameDurationMs(fps);
  return Math.round(deltaMs / frameMs) * frameMs;
}

module.exports = {
  DEFAULT_CREATOR_FPS,
  resolveCreatorFps,
  resolveCreatorFrameDurationMs,
  resolveCreatorCanvasFps,
  quantizeCreatorTimelineDeltaMs,
};
