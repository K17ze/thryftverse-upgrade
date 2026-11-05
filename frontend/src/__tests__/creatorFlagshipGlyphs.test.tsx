import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { CreatorGlyph, type CreatorGlyphName } from '../creator/controls/CreatorGlyph';

// Mock react-native-svg
vi.mock('react-native-svg', () => {
  const MockSvg = ({ children, ...props }: any) => React.createElement('Svg', props, children);
  const MockPath = (props: any) => React.createElement('Path', props);
  const MockG = ({ children, ...props }: any) => React.createElement('G', props, children);
  const MockCircle = (props: any) => React.createElement('Circle', props);
  const MockRect = (props: any) => React.createElement('Rect', props);
  const MockLine = (props: any) => React.createElement('Line', props);
  const MockDefs = ({ children, ...props }: any) => React.createElement('Defs', props, children);
  const MockClipPath = ({ children, ...props }: any) => React.createElement('ClipPath', props, children);

  return {
    Svg: MockSvg,
    Path: MockPath,
    G: MockG,
    Circle: MockCircle,
    Rect: MockRect,
    Line: MockLine,
    Defs: MockDefs,
    ClipPath: MockClipPath,
    default: MockSvg,
  };
});

describe('Flagship Creator Story Glyphs (Instagram / Snapchat Quality)', () => {
  it('renders TextGlyph ("text") with iconic Aa story typography geometry', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorGlyph name="text" size={24} color="#FFFFFF" testID="glyph-text" />
      );
    });

    const root = renderer.root;
    const paths = root.findAllByType('Path');
    // Outline Aa: one capital-A path, one lowercase-a (bowl + stem) path.
    expect(paths.length).toBe(2);
    const dValues = paths.map((p: any) => p.props.d);
    // Check for capital A coordinates
    expect(dValues.some((d: string) => d.includes('M4 19.5 8 5'))).toBe(true);
    // Check for the current lower-case a bowl and stem. The glyph was
    // redrawn as a compact double-storey form; test its actual geometry rather
    // than coordinates from the previous silhouette.
    expect(dValues.some((d: string) => d.includes('M17.2 12.6a3.3 3.4'))).toBe(true);
    expect(dValues.some((d: string) => d.includes('M20.5 12.8v6.7'))).toBe(true);
  });

  it('renders TextGlyph ("text") in selected filled state with solid Aa paths', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorGlyph name="text" size={24} color="#2D68FF" selected={true} testID="glyph-text-selected" />
      );
    });

    const root = renderer.root;
    const paths = root.findAllByType('Path');
    expect(paths.length).toBe(1);
    expect(paths[0].props.fill).toBe('currentColor');
    expect(paths[0].props.fillRule).toBe('evenodd');
  });

  it('renders StickerGlyph ("sticker") as a peeled-corner sheet', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorGlyph name="sticker" size={24} color="#FFFFFF" testID="glyph-sticker" />
      );
    });

    const root = renderer.root;
    const paths = root.findAllByType('Path');

    // Sheet outline + folded-corner crease + face — the house grammar.
    expect(paths.length).toBe(3);
    const dValues = paths.map((p: any) => p.props.d);
    expect(dValues.some((d: string) => d.includes('M15.8 22v-4.8'))).toBe(true);
    expect(dValues.some((d: string) => d.includes('M9 10.5h.01'))).toBe(true);
  });

  it('renders DrawingGlyph ("drawing") as a pen nib with a crease', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorGlyph name="drawing" size={24} color="#FFFFFF" testID="glyph-drawing" />
      );
    });

    const root = renderer.root;
    const paths = root.findAllByType('Path');
    // Pen body always draws; the crease only shows on the unselected outline.
    expect(paths.length).toBe(2);
    const dValues = paths.map((p: any) => p.props.d);
    expect(dValues.some((d: string) => d.includes('M15.8 3.4a3.1 3.1'))).toBe(true);
    expect(dValues.some((d: string) => d.includes('M14 8l2 2'))).toBe(true);
  });

  it('renders FilterGlyph ("filter") with Instagram magic sparkles cluster', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorGlyph name="filter" size={24} color="#FFFFFF" testID="glyph-filter" />
      );
    });

    const root = renderer.root;
    const paths = root.findAllByType('Path');
    // Colour-filter cone — three overlapping circles.
    const circles2 = root.findAllByType('Circle');
    expect(circles2.length).toBe(3);
    expect(paths.length).toBe(0);
  });

  it('renders ProductTagGlyph ("product-tag") as a luxury boutique fashion hangtag', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorGlyph name="product-tag" size={24} color="#FFFFFF" testID="glyph-product-tag" />
      );
    });

    const root = renderer.root;
    const paths = root.findAllByType('Path');
    const circles = root.findAllByType('Circle');

    // Eyelet hole punch
    expect(circles.length).toBe(1);
    expect(circles[0].props.cx).toBe('16.5');
    expect(circles[0].props.cy).toBe('7.9');

    // Tag body
    expect(paths.length).toBe(1);
    const dValues = paths.map((p: any) => p.props.d);
    expect(dValues.some((d: string) => d.includes('M13.4 3.5H20'))).toBe(true);
  });

  it('renders MusicGlyph ("music") as beamed eighth notes with angled noteheads', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorGlyph name="music" size={24} color="#FFFFFF" testID="glyph-music" />
      );
    });

    const root = renderer.root;
    const paths = root.findAllByType('Path');
    const circles = root.findAllByType('Circle');

    expect(circles.length).toBe(2);
    expect(paths.length).toBeGreaterThanOrEqual(1);
  });

  it('renders all core creative glyphs without throwing', () => {
    const glyphsToTest: CreatorGlyphName[] = [
      'trim',
      'split',
      'crop',
      'rotate',
      'cutout',
      'keyframe',
      'speed-curve',
      'waveform',
      'reverse',
      'freeze-frame',
      'fade-in',
      'fade-out',
      'layers',
      'arrange',
      'bring-forward',
      'bring-back',
      'gradient',
      'eyedropper',
      'opacity',
      'stroke',
      'shadow',
      'text',
      'text-background',
      'caption',
      'align-left',
      'align-center',
      'align-right',
      'bold',
      'italic',
      'underline',
      'safe-zone',
      'product-tag',
      'multi-select',
      'link',
      'timer',
      'hashtag',
      'enhance',
      'adjust',
      'filter',
      'palette',
      'drawing',
      'edit',
      'eraser',
      'sticker',
      'audio',
      'music',
      'voiceover',
      'undo',
      'redo',
    ];

    glyphsToTest.forEach((name) => {
      let renderer: any;
      act(() => {
        renderer = TestRenderer.create(
          <CreatorGlyph name={name} size={24} color="#FFFFFF" accessibilityLabel={name} />
        );
      });
      expect(renderer.root).toBeDefined();
    });
  });
});
