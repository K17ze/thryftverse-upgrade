import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { CreatorGlyph } from '../CreatorGlyph';

// react-native-svg is aliased to the host-element harness in vitest.config.ts,
// so every SVG node lands as a plain element whose props can be asserted.

const render = (ui: React.ReactElement): any => {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(ui);
  });
  return renderer.root;
};

describe('CreatorGlyph — Snap toolbar parity glyphs', () => {
  it('renders "timeline" as a filmstrip with cell dividers and a playhead pin', () => {
    const root = render(<CreatorGlyph name="timeline" size={24} color="#FFF" />);
    const rect = root.findByType('Rect');
    expect(rect.props.width).toBe('18');
    const dValues = root.findAllByType('Path').map((p: any) => p.props.d);
    expect(dValues).toContain('M9 8v10M15 8v10');
    expect(dValues).toContain('M10 3.5h4l-2 3z');
  });

  it('renders "timeline" selected with a filled strip and knocked dividers', () => {
    const root = render(<CreatorGlyph name="timeline" size={24} color="#FFF" selected />);
    expect(root.findByType('Rect').props.fill).toBe('currentColor');
    const divider = root.findAllByType('Path').find((p: any) => p.props.d === 'M9 8v10M15 8v10');
    expect(divider?.props.strokeOpacity).toBe(0.4);
  });

  it('renders "transition" as a frame with a diagonal wipe seam', () => {
    const root = render(<CreatorGlyph name="transition" size={24} color="#FFF" />);
    expect(root.findByType('Rect').props.width).toBe('16');
    const dValues = root.findAllByType('Path').map((p: any) => p.props.d);
    expect(dValues).toContain('M14 6l-8 12');
    // The wiped half is hinted at low opacity in the outline variant.
    expect(dValues).toContain('M14 6l-8 12H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h8z');
  });

  it('fills the wiped half of "transition" when selected', () => {
    const root = render(<CreatorGlyph name="transition" size={24} color="#FFF" selected />);
    const wedge = root
      .findAllByType('Path')
      .find((p: any) => p.props.d === 'M14 6l-8 12H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h8z');
    expect(wedge?.props.fill).toBe('currentColor');
    expect(wedge?.props.fillOpacity).toBeUndefined();
  });

  it('renders "audio-muted" as the speaker body plus a mute cross', () => {
    const root = render(<CreatorGlyph name="audio-muted" size={24} color="#FFF" />);
    const dValues = root.findAllByType('Path').map((p: any) => p.props.d);
    expect(dValues).toContain('M4 9v6h4l5 4V5L8 9H4z');
    expect(dValues).toContain('M16.5 9.5l5 5M21.5 9.5l-5 5');
  });

  it('renders "audio-muted" selected with a filled speaker', () => {
    const root = render(<CreatorGlyph name="audio-muted" size={24} color="#FFF" selected />);
    const speaker = root
      .findAllByType('Path')
      .find((p: any) => p.props.d === 'M4 9v6h4l5 4V5L8 9H4z');
    expect(speaker?.props.fill).toBe('currentColor');
  });
});

describe('CreatorGlyph — decorative vs labeled accessibility', () => {
  it('hides a label-less glyph from accessibility services', () => {
    const root = render(<CreatorGlyph name="trim" size={24} color="#FFF" />);
    const svg = root.findByType('Svg');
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
    const svg = root.findByType('Svg');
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
    const painted = [...root.findAllByType('Path'), ...root.findAllByType('Circle')].flatMap(
      (el: any) => [el.props.fill, el.props.stroke],
    );
    expect(painted.filter((p: any) => p !== undefined && p !== 'none')).not.toContain('#000000');
    expect(
      root.findAllByType('Circle').every(
        (c: any) => c.props.fill === 'currentColor' || c.props.stroke === 'currentColor',
      ),
    ).toBe(true);
  });

  it('warns and renders an empty Svg for an unknown glyph name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const root = render(<CreatorGlyph name={'nope' as never} size={24} color="#FFF" />);
    expect(warn).toHaveBeenCalledOnce();
    expect(root.findByType('Svg').props.viewBox).toBe('0 0 24 24');
    expect(root.findAllByType('Path')).toHaveLength(0);
    warn.mockRestore();
  });
});
