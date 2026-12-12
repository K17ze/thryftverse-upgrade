import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSharedValue } from 'react-native-reanimated';
import { LIGHT_COLORS } from '../constants/colors';

const { player, listeners, replaceAsync, play, pause } = vi.hoisted(() => {
  const eventListeners = new Map<string, Set<(payload?: unknown) => void>>();
  const replace = vi.fn(async (_source: unknown) => undefined);
  const start = vi.fn();
  const stop = vi.fn();
  const value = {
    currentTime: 0,
    duration: 12,
    timeUpdateEventInterval: 0,
    muted: true,
    loop: false,
    replaceAsync: replace,
    play: start,
    pause: stop,
    addListener: vi.fn((name: string, listener: (payload?: unknown) => void) => {
      const callbacks = eventListeners.get(name) ?? new Set();
      callbacks.add(listener);
      eventListeners.set(name, callbacks);
      return { remove: () => callbacks.delete(listener) };
    }),
  };
  return {
    player: value,
    listeners: eventListeners,
    replaceAsync: replace,
    play: start,
    pause: stop,
  };
});

vi.mock('expo-video', () => ({
  useVideoPlayer: (_source: unknown, setup?: (instance: typeof player) => void) => {
    // The test component mirrors the hook's mount-only player setup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    React.useEffect(() => setup?.(player), []);
    return player;
  },
  VideoView: (props: Record<string, unknown>) => React.createElement('VideoView', props),
}));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../hooks/useMotionConfig', () => ({ useMotionConfig: () => ({ spring: { tap: {}, lift: {}, entrance: {} } }) }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('expo-image', () => ({ Image: Object.assign(() => null, { prefetch: vi.fn(async () => true) }) }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => ({
    'detail.videoUnavailable': 'Video unavailable',
    'detail.retryVideo': 'Retry loading video',
    'common:states.loading': 'Loading...',
    'common:buttons.retry': 'Retry',
  }[key] ?? key) }),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('Pressable', props),
}));
vi.mock('react-native-gesture-handler', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    FlatList: (props: Record<string, unknown>) => {
      const data = props.data as unknown[];
      const renderItem = props.renderItem as (info: { item: unknown; index: number }) => React.ReactNode;
      return React.createElement('gallery-pages', null, ...data.map((item, index) => renderItem({ item, index })));
    },
  };
});

import { CommerceMediaStage } from '../components/commerce/CommerceMediaStage';
import { MediaStage } from '../components/media/MediaStage';

const emit = (name: string, payload?: unknown) => {
  for (const listener of listeners.get(name) ?? []) listener(payload);
};

function Screen({ suspended = false, media = [{ id: 'clip', uri: 'clip.mp4', kind: 'video' as const }] }: {
  suspended?: boolean;
  media?: Array<{ id: string; uri: string; kind: 'video' }>;
}) {
  const scrollY = useSharedValue(0);
  return <CommerceMediaStage
      objectId="video-item"
      topInset={0}
      scrollY={scrollY}
      media={media}
      playbackSuspended={suspended}
      onBack={() => undefined}
      onShare={() => undefined}
      onOpenFullscreen={() => undefined}
    />;
}

function mount(suspended = false) {
  return TestRenderer.create(<Screen suspended={suspended} />);
}

describe('commerce video lifecycle', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    listeners.clear();
    replaceAsync.mockClear();
    play.mockClear();
    pause.mockClear();
  });
  afterEach(() => { vi.clearAllTimers(); });

  it('retries a terminal source failure on the same native player', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = mount(); });
    expect(replaceAsync).toHaveBeenCalledWith('clip.mp4');
    await act(async () => emit('statusChange', { status: 'error' }));
    const retry = () => tree.root.findByProps({ accessibilityLabel: 'Retry loading video' });
    await act(async () => retry().props.onPress());
    expect(replaceAsync).toHaveBeenLastCalledWith('clip.mp4');
    await act(async () => emit('statusChange', { status: 'readyToPlay' }));
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Retry loading video' })).toHaveLength(0);
    await act(async () => tree.unmount());
  });

  it('does not connect offscreen video sources before their page is selected', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<Screen media={[
        { id: 'first', uri: 'first.mp4', kind: 'video' },
        { id: 'next', uri: 'next.mp4', kind: 'video' },
      ]} />);
    });
    expect(replaceAsync).toHaveBeenCalledTimes(1);
    expect(replaceAsync).toHaveBeenCalledWith('first.mp4');
    expect(replaceAsync).not.toHaveBeenCalledWith('next.mp4');
    await act(async () => tree.unmount());
  });

  it('keeps user play intent through offscreen suspension and resumes on return', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = mount(); });
    await act(async () => emit('statusChange', { status: 'readyToPlay' }));
    const playControl = () => tree.root.findAllByProps({ accessibilityLabel: 'Play video' }).at(-1)!;
    await act(async () => playControl().props.onPress());
    expect(play).toHaveBeenCalled();
    await act(async () => emit('playingChange', { isPlaying: true }));
    expect(listeners.get('timeUpdate')?.size).toBe(1);
    await act(async () => tree.update(<Screen suspended />));
    await act(async () => emit('playingChange', { isPlaying: false }));
    expect(listeners.get('timeUpdate')?.size ?? 0).toBe(0);
    const resumesBeforeReturn = play.mock.calls.length;
    await act(async () => tree.update(<Screen suspended={false} />));
    expect(pause).toHaveBeenCalled();
    expect(play.mock.calls.length).toBeGreaterThan(resumesBeforeReturn);
    await act(async () => tree.unmount());
  });

  it('reloads a failed fullscreen source without replacing its player or view key', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const onMediaFailure = vi.fn();
    const onMediaRecovered = vi.fn();
    await act(async () => {
      tree = TestRenderer.create(<MediaStage items={[{ id: 'clip', uri: 'stage.mp4', kind: 'video' }]}
        presentation="inline" pageWidth={390} pageHeight={500} chrome="none"
        labels={{ retry: 'Retry' }} onMediaFailure={onMediaFailure} onMediaRecovered={onMediaRecovered} />);
    });
    await act(async () => emit('statusChange', { status: 'error' }));
    expect(onMediaFailure).toHaveBeenCalledTimes(1);
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Retry' }).props.onPress());
    expect(replaceAsync).toHaveBeenLastCalledWith('stage.mp4');
    await act(async () => emit('statusChange', { status: 'readyToPlay' }));
    expect(onMediaRecovered).toHaveBeenCalledTimes(1);
    expect(tree.root.findByType('VideoView' as never).props.player).toBe(player);
    await act(async () => tree.update(<MediaStage items={[{ id: 'clip', uri: 'stage-refreshed.mp4', kind: 'video' }]}
      presentation="inline" pageWidth={390} pageHeight={500} chrome="none" labels={{ retry: 'Retry' }}
      onMediaFailure={onMediaFailure} onMediaRecovered={onMediaRecovered} />));
    expect(replaceAsync).toHaveBeenLastCalledWith('stage-refreshed.mp4');
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Retry' })).toHaveLength(0);
    await act(async () => tree.unmount());
  });
});
