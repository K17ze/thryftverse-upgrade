export const DEFAULT_CREATOR_FPS: 30;

export function resolveCreatorFps(value?: unknown): number;

export function resolveCreatorFrameDurationMs(fps?: unknown): number;

export function resolveCreatorCanvasFps(canvas?: unknown): number;

export function quantizeCreatorTimelineDeltaMs(deltaMs: number, fps?: unknown): number;
