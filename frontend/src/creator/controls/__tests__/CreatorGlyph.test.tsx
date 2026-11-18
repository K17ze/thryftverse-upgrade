import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { CreatorGlyph } from '../CreatorGlyph';

// react-native-svg is aliased to the host-element harness in vitest.config.ts,
// so every SVG node lands as a plain element whose props can be asserted.

const render = (ui: React.ReactElement): ReactTestInstance => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(ui);
  });
  return renderer.root;
};

// react-test-renderer types its element-lookup parameter as a component ElementType, not
// as a host tag name. These two helpers carry that documented `as never` cast once, over
// the tag vocabulary this file actually renders, instead of repeating a cast at every call.
const HOST_TAGS = ['Circle', 'Path', 'Rect', 'Svg'] as const;
type HostTag = (typeof HOST_TAGS)[number];
const allHosts = (root: ReactTestInstance, tag: HostTag): ReactTestInstance[] =>
  root.findAllByType(tag as never);
const firstHost = (root: ReactTestInstance, tag: HostTag): ReactTestInstance =>
  root.findByType(tag as never);

describe('CreatorGlyph — Snap toolbar parity glyphs', () => {
  it('renders "timeline" as a container with three track insets', () => {
    const root = render(<CreatorGlyph name="timeline" size={24} color="#FFF" />);
    const rects = allHosts(root, 'Rect');
    expect(rects.length).toBe(3);
    expect(rects.every((r) => r.props.stroke === 'currentColor')).toBe(true);
    // The container shell is the shared 20x20 r5 box.
    const dValues = allHosts(root, 'Path').map((p) => p.props.d);
    expect(dValues.length).toBe(1);
    expect(dValues[0]).toContain('M7 2h10a5');
  });

  it('renders "timeline" selected as a solid strip with knocked tracks', () => {
    const root = render(<CreatorGlyph name="timeline" size={24} color="#FFF" selected />);
    const path = firstHost(root, 'Path');
    expect(path.props.fill).toBe('currentColor');
    expect(path.props.fillRule).toBe('evenodd');
    // Three track slots survive as knockouts in the one silhouette.
    expect((path.props.d as string).match(/z/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('renders "transition" as two overlapping frames', () => {
    const root = render(<CreatorGlyph name="transition" size={24} color="#FFF" />);
    const rects = allHosts(root, 'Rect');
    expect(rects.length).toBe(2);
    expect(rects.every((r) => r.props.stroke === 'currentColor')).toBe(true);
  });

  it('renders "transition" selected as the merged silhouette', () => {
    const root = render(<CreatorGlyph name="transition" size={24} color="#FFF" selected />);
    const path = firstHost(root, 'Path');
    expect(path.props.fill).toBe('currentColor');
    expect(path.props.fillRule).toBe('evenodd');
  });

  it('renders "audio-muted" as the speaker body plus a mute cross', () => {
    const root = render(<CreatorGlyph name="audio-muted" size={24} color="#FFF" />);
    const dValues = allHosts(root, 'Path').map((p) => p.props.d);
    expect(dValues).toContain('M3.5 9v6h4l5.5 4.4V4.6L7.5 9H3.5z');
    expect(dValues).toContain('M15.5 9.5l6 6M21.5 9.5l-6 6');
  });

  it('renders "audio-muted" selected with a filled speaker', () => {
    const root = render(<CreatorGlyph name="audio-muted" size={24} color="#FFF" selected />);
    const speaker = allHosts(root, 'Path')
      .find((p) => p.props.d === 'M3.5 9v6h4l5.5 4.4V4.6L7.5 9H3.5z');
    expect(speaker?.props.fill).toBe('currentColor');
  });
});

describe('CreatorGlyph — decorative vs labeled accessibility', () => {
  it('hides a label-less glyph from accessibility services', () => {
    const root = render(<CreatorGlyph name="trim" size={24} color="#FFF" />);
    const svg = firstHost(root, 'Svg');
    expect(svg.props.accessible).toBe(false);
    expect(svg.props.accessibilityElementsHidden).toBe(true);
    expect(svg.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(svg.props.accessibilityRole).toBeUndefined();
    // No hint is authored — a static glyph has no action to hint at, and a
    // hardcoded English string cannot be localized.
    expect(svg.props.accessibilityHint).toBeUndefined();
  });

  it('exposes a labeled glyph as an image and forwards a hint', () => {
    const root = render(
      <CreatorGlyph
        name="trim"
        size={24}
        color="#FFF"
        accessibilityLabel="Trim clip"
        accessibilityHint="Shows trim handles"
      />,
    );
    const svg = firstHost(root, 'Svg');
    expect(svg.props.accessible).toBe(true);
    expect(svg.props.accessibilityLabel).toBe('Trim clip');
    expect(svg.props.accessibilityHint).toBe('Shows trim handles');
    expect(svg.props.accessibilityRole).toBe('image');
    expect(svg.props.accessibilityElementsHidden).toBe(false);
    expect(svg.props.importantForAccessibility).toBe('yes');
  });
});

describe('CreatorGlyph — family discipline', () => {
  it('never paints a literal color — every fill/stroke is currentColor or none', () => {
    // The selected product-tag eyelet was the one glyph breaking the
    // one-color rule with a hardcoded '#000000'.
    const root = render(<CreatorGlyph name="product-tag" size={24} color="#FFF" selected />);
    const painted = [...allHosts(root, 'Path'), ...allHosts(root, 'Circle')].flatMap(
      (el) => [el.props.fill, el.props.stroke],
    );
    expect(painted.filter((p) => p !== undefined && p !== 'none')).not.toContain('#000000');
    expect(
      allHosts(root, 'Circle').every(
        (c) => c.props.fill === 'currentColor' || c.props.stroke === 'currentColor',
      ),
    ).toBe(true);
  });

  it('warns and renders an empty Svg for an unknown glyph name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const root = render(<CreatorGlyph name={'nope' as never} size={24} color="#FFF" />);
    expect(warn).toHaveBeenCalledOnce();
    expect(firstHost(root, 'Svg').props.viewBox).toBe('0 0 24 24');
    expect(allHosts(root, 'Path')).toHaveLength(0);
    warn.mockRestore();
  });
});
