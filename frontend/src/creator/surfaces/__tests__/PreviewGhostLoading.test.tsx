import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { View, Text, StyleSheet } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

// expo-linear-gradient is a native module — the harness answers it with a
// plain host element so the tree can be asserted on.
let gradientProps: { colors?: unknown; start?: unknown; end?: unknown } | null = null;
vi.mock('expo-linear-gradient', () => ({
  LinearGradient: (props: { colors?: unknown; start?: unknown; end?: unknown }) => {
    gradientProps = props;
    return React.createElement('LinearGradient', props);
  },
}));

const MOCK_COLORS = {
  background: '#000000',
  surfaceAlt: '#1c1c1e',
  scrimTextSecondary: 'rgba(255,255,255,0.7)',
};
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: MOCK_COLORS }),
}));
import { PreviewGhostLoading } from '../../surfaces/PreviewGhostLoading';
import type { CreatorDocument } from '../../core/projectStore/composition';
import { Radius } from '../../../theme/designTokens';

const docWith = (background: Record<string, unknown>) =>
  ({ canvas: { aspectRatio: 0.8, background } }) as unknown as CreatorDocument;

function render(doc: CreatorDocument) {
  gradientProps = null;
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <PreviewGhostLoading document={doc} width={320} height={400} label="Preparing preview…" />,
    );
  });
  return tree;
}

const ghostRoot = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findByProps({ accessibilityRole: 'progressbar' });

describe('PreviewGhostLoading — the layout skeleton, not a grey box', () => {
  it('occupies the exact canvas geometry the live preview will fill', () => {
    const tree = render(docWith({ type: 'color', value: '#101010' }));
    const ghost = ghostRoot(tree);
    expect(StyleSheet.flatten(ghost.props.style)).toMatchObject({ width: 320, height: 400 });
    // Same corner geometry as CreatorCanvas in view/preview mode.
    expect(StyleSheet.flatten(ghost.props.style)).toMatchObject({ borderRadius: Radius.lg });
    expect(ghost.props.accessibilityLabel).toBe('Preparing preview…');
    act(() => tree.unmount());
  });

  it('paints the authored color background — real data, rendered free', () => {
    const tree = render(docWith({ type: 'color', value: '#123456' }));
    const fill = tree.root
      .findAllByType(View)
      .find((v) => StyleSheet.flatten(v.props.style)?.backgroundColor === '#123456');
    expect(fill).toBeDefined();
    act(() => tree.unmount());
  });

  it('paints an authored gradient with the document\'s own stops and angle', () => {
    const tree = render(docWith({
      type: 'gradient',
      value: '#ff0000',
      secondaryValue: '#0000ff',
      gradientAngle: 45,
    }));
    expect(gradientProps?.colors).toEqual(['#ff0000', '#0000ff']);
    act(() => tree.unmount());
  });

  it('honours custom gradient stops over the two-stop fallback', () => {
    render(docWith({
      type: 'gradient',
      value: '#ff0000',
      gradientStops: [
        { position: 0, color: '#111111' },
        { position: 0.5, color: '#222222' },
        { position: 1, color: '#333333' },
      ],
    }));
    expect(gradientProps?.colors).toEqual(['#111111', '#222222', '#333333']);
  });

  it.each(['image', 'blur'] as const)(
    'falls back to the muted canvas fill for %s backgrounds (decode has not run)',
    (type) => {
      const tree = render(docWith({ type, value: '#123456' }));
      const ghost = ghostRoot(tree);
      // Theme-independent scrim well (ScrimChrome.trackWell): the editor is
      // a dark room in both app themes, so a themed surfaceAlt fill would
      // flash near-white in light mode before decode completes.
      expect(StyleSheet.flatten(ghost.props.style)).toMatchObject({
        backgroundColor: 'rgba(0,0,0,0.35)',
      });
      expect(gradientProps).toBeNull();
      act(() => tree.unmount());
    },
  );

  it('carries the honest status caption inside the canvas region', () => {
    const tree = render(docWith({ type: 'color', value: '#101010' }));
    const caption = tree.root.findByType(Text);
    expect(caption.props.children).toBe('Preparing preview…');
    act(() => tree.unmount());
  });
});
