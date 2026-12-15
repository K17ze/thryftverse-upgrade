/**
 * First-paint honesty for the canonical image pipeline.
 *
 * The placeholder a media surface shows before decode is part of the media
 * treatment contract (AGENTS §15; REA: Pinterest ships
 * `animated_pin_placeholder` / `grid_placeholder_loading_gradient` rather
 * than a flat panel):
 *  - a blurhash on the record becomes expo-image's synchronous placeholder —
 *    first paint is the media's own colours, never blank;
 *  - with no blurhash, the LQIP layer paints first paint and the sweep sits
 *    on the container's own tone;
 *  - the sweep carries no hardcoded surface of its own — a fullscreen dark
 *    stage must never flash a light panel in light theme, because the
 *    container (surface or caller canvas) owns the backdrop.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-image', () => ({
  Image: (props: Record<string, unknown>) => React.createElement('ExpoImage', props),
}));
vi.mock('../components/compat/Video', () => ({
  ResizeMode: { CONTAIN: 'contain', COVER: 'cover', STRETCH: 'stretch' },
  Video: (props: Record<string, unknown>) => React.createElement('Video', props),
}));
vi.mock('expo-linear-gradient', () => ({
  LinearGradient: (props: Record<string, unknown>) => React.createElement('LinearGradient', props),
}));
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

import { CachedImage } from '../components/CachedImage';

const BLURHASH = 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.';
const LQIP = 'data:image/jpeg;base64,AAAA';

describe('CachedImage first paint', () => {
  it('hands a record blurhash to expo-image as the synchronous placeholder', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<CachedImage uri="https://cdn.example/a.jpg" blurhash={BLURHASH} />);
    });
    const image = tree.root.findByType('ExpoImage' as React.ElementType);
    expect(image.props.placeholder).toEqual({ blurhash: BLURHASH });
    await act(async () => tree.unmount());
  });

  it('paints the LQIP layer when no blurhash exists, alongside the decode sweep', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<CachedImage uri="https://cdn.example/a.jpg" previewUri={LQIP} />);
    });
    const previews = tree.root.findAllByType('ExpoImage' as React.ElementType)
      .filter(node => (node.props.source as { uri?: string }).uri === LQIP);
    expect(previews).toHaveLength(1);
    // Not blank: the decode sweep is present under the preview.
    expect(tree.root.findAllByType('LinearGradient' as React.ElementType)).toHaveLength(1);
    await act(async () => tree.unmount());
  });

  it('keeps the decode sweep on the container tone — no hardcoded panel of its own', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(
        <CachedImage uri="https://cdn.example/a.jpg" containerStyle={{ backgroundColor: '#111111' }} />,
      );
    });
    // The sweep exists (placeholder, not blank), and nothing in the tree
    // paints a surface tone of its own over the caller's canvas.
    expect(tree.root.findAllByType('LinearGradient' as React.ElementType)).toHaveLength(1);
    const paintedTones = tree.root.findAll((node) => {
      const style = StyleSheet.flatten(node.props.style ?? {}) as { backgroundColor?: string };
      return style?.backgroundColor === '#eee';
    });
    expect(paintedTones).toHaveLength(0);
    await act(async () => tree.unmount());
  });

  it('anchors a cover crop on the authored focal point', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(
        <CachedImage uri="https://cdn.example/a.jpg" contentFit="cover" focalPoint={{ x: 0.25, y: 0.75 }} />,
      );
    });
    const image = tree.root.findByType('ExpoImage' as React.ElementType);
    expect(image.props.contentFit).toBe('cover');
    expect(image.props.contentPosition).toEqual({ top: '75%', left: '25%' });
    await act(async () => tree.unmount());
  });
});