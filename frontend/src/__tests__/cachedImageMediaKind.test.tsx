import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-image', () => ({
  Image: (props: Record<string, unknown>) => React.createElement('ExpoImage', props),
}));
vi.mock('../components/compat/Video', () => ({
  ResizeMode: { CONTAIN: 'contain', COVER: 'cover', STRETCH: 'stretch' },
  Video: (props: Record<string, unknown>) => React.createElement('Video', props),
}));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: (props: Record<string, unknown>) => React.createElement('LinearGradient', props) }));
vi.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: (props: Record<string, unknown>) => React.createElement('AnimatedView', props),
    createAnimatedComponent: (component: unknown) => component,
  },
  cancelAnimation: vi.fn(),
  useSharedValue: (value: unknown) => ({ value }),
  useAnimatedStyle: (factory: () => unknown) => factory(),
  withTiming: (value: unknown) => value,
  withRepeat: (value: unknown) => value,
  withSequence: (...values: unknown[]) => values.at(-1),
  Easing: {
    in: (value: unknown) => value, out: (value: unknown) => value,
    inOut: (value: unknown) => value, ease: 'ease', cubic: 'cubic', quad: 'quad',
  },
}));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: {
    surface: '#fff', surfaceAlt: '#eee', overlay: '#000', scrimTextPrimary: '#fff',
    textPrimary: '#000', textSecondary: '#555', textMuted: '#777', surfaceElevated: '#fff',
  } }),
}));

import { CachedImage, resolveCachedImageSourceUri } from '../components/CachedImage';

const videoDerivative = [{ variant: 'jpeg_400', url: 'poster.jpg', width: 400, height: 300, format: 'jpeg', contentType: 'image/jpeg' }];

describe('CachedImage media kind', () => {
  it('renders an opaque canonical video as video and preserves its URL with cache busting', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<CachedImage uri="https://media.example/item/opaque" mediaKind="video"
        downscaleWidth={120} derivatives={videoDerivative} cacheBuster="rev 2" />);
    });
    const video = tree.root.findByType('Video' as React.ElementType);
    expect(video.props.source.uri).toBe('https://media.example/item/opaque?cb=rev%202');
    expect(tree.root.findAllByType('ExpoImage' as React.ElementType)).toHaveLength(0);
    expect(resolveCachedImageSourceUri('https://media.example/item/opaque?token=a', {
      mediaKind: 'video', downscaleWidth: 120, derivatives: videoDerivative, cacheBuster: 'rev 2',
    })).toBe('https://media.example/item/opaque?token=a&cb=rev%202');
    await act(async () => tree.unmount());
  });

  it('keeps URI inference by default and lets an explicit image kind use image resizing', async () => {
    expect(resolveCachedImageSourceUri('https://cdn.example/video.mp4', { downscaleWidth: 120 }))
      .toBe('https://cdn.example/video.mp4');
    expect(resolveCachedImageSourceUri('https://res.cloudinary.com/demo/image/upload/item.mp4', {
      mediaKind: 'image', downscaleWidth: 120,
    })).toMatch(/\/upload\/w_\d+,f_auto,q_auto\/item\.mp4$/);

    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<CachedImage uri="https://cdn.example/video.mp4" downscaleWidth={120} />); });
    expect(tree.root.findAllByType('Video' as React.ElementType)).toHaveLength(1);
    expect(tree.root.findAllByType('ExpoImage' as React.ElementType)).toHaveLength(0);
    await act(async () => tree.unmount());
  });

});
