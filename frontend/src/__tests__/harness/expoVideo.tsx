import React from 'react';
import { vi } from 'vitest';

/**
 * Test harness surface for `expo-video`.
 *
 * The real package imports `react-native/Libraries/Image/resolveAssetSource`, a
 * subpath that is resolved by Node rather than by the harness alias, so any
 * module that reaches it cannot load in Node at all.
 *
 * The player returned here records the calls the app makes and reports a paused
 * player at time zero until one of those calls is made. Playback, decoding,
 * seeking accuracy and the video surface itself are native behaviour and are not
 * represented here.
 */

export interface HarnessVideoPlayer {
  currentTime: number;
  duration: number;
  status: 'unknown' | 'loading' | 'playing' | 'paused';
  time: { currentTime: number; duration: number; playableDuration: number; seekableTimeRanges: [] };
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  seekTo: ReturnType<typeof vi.fn>;
  insertVideoTrack: ReturnType<typeof vi.fn>;
  replaceVideoTrack: ReturnType<typeof vi.fn>;
  removeVideoTrack: ReturnType<typeof vi.fn>;
  setPlaybackRate: ReturnType<typeof vi.fn>;
  setMuted: ReturnType<typeof vi.fn>;
  videoTracks: [];
  subscribedEvents: string[];
}

export const createVideoPlayer = (_source?: unknown): HarnessVideoPlayer => ({
  currentTime: 0,
  duration: 0,
  status: 'unknown',
  time: { currentTime: 0, duration: 0, playableDuration: 0, seekableTimeRanges: [] },
  play: vi.fn(() => undefined),
  pause: vi.fn(() => undefined),
  seekTo: vi.fn(() => undefined),
  insertVideoTrack: vi.fn(() => 0),
  replaceVideoTrack: vi.fn(() => undefined),
  removeVideoTrack: vi.fn(() => undefined),
  setPlaybackRate: vi.fn(() => undefined),
  setMuted: vi.fn(() => undefined),
  videoTracks: [],
  subscribedEvents: [],
});

export const useVideoPlayer = (source?: unknown, callback?: (player: HarnessVideoPlayer) => void) => {
  const playerRef = React.useRef<HarnessVideoPlayer | null>(null);
  if (!playerRef.current) playerRef.current = createVideoPlayer(source);
  const player = playerRef.current;
  React.useEffect(() => {
    callback?.(player);
  }, [callback, player]);
  return player;
};

export const VideoView = (props: Record<string, unknown>) =>
  React.createElement('VideoView', props);

export const useVideoScreenshot = (_player?: unknown) => ({
  requestVideoScreenshot: vi.fn(async () => null),
});

export default { createVideoPlayer, useVideoPlayer, VideoView, useVideoScreenshot };
