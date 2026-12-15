/**
 * SafeZoneOverlay — on-demand safe-region guide.
 *
 * What this guards: the guide floats over the media, and the editor is a dark
 * room in BOTH app themes. The bands must therefore read from fixed,
 * theme-independent scrim values — never from themed surface tokens
 * (colors.brand / brandSubtle) that resolve to near-black in light mode and
 * warm-white in dark mode, which would invert the guide over the media.
 *
 * The assertion is the invariant itself: render the overlay under a dark-theme
 * and a light-theme color set and require the painted band geometry to be
 * byte-identical. A regression that re-introduces a theme-flipping token makes
 * the two renders diverge and fails this test.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { SafeZoneOverlay } from '../SafeZoneOverlay';

// Mutable so a single module mock can serve both theme renders.
let themeIsDark = true;
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => (themeIsDark
    ? { colors: { brand: '#F4F0E8', brandSubtle: 'rgba(244,240,232,0.08)', textPrimary: '#FFFFFF' }, isDark: true }
    : { colors: { brand: '#111111', brandSubtle: 'rgba(17,17,17,0.06)', textPrimary: '#000000' }, isDark: false }),
}));
vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

function renderBands() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <SafeZoneOverlay visible topHeight={96} bottomHeight={88} />,
    );
  });
  const band = (label: string) => {
    const node = tree.root.findAllByProps({ accessibilityLabel: label })[0];
    expect(node, `band ${label} should render`).toBeTruthy();
    const style = node.props.style;
    const entries = Array.isArray(style) ? style : [style];
    const pick = (key: string) => {
      const hit = entries.find((s) => s && typeof s === 'object' && key in s);
      return hit ? (hit as Record<string, unknown>)[key] : undefined;
    };
    return { background: pick('backgroundColor'), edge: pick('borderBottomColor') ?? pick('borderTopColor') };
  };
  const result = { top: band('safeZone.topA11y'), bottom: band('safeZone.bottomA11y') };
  act(() => { tree.unmount(); });
  return result;
}

describe('SafeZoneOverlay — theme-independent scrim grammar', () => {
  it('paints the reserved bands with a fixed scrim wash + light dashed edge', () => {
    const { top, bottom } = renderBands();
    // Both bands paint a real fill and edge — not `undefined` from a missing token.
    expect(top.background).toBeTruthy();
    expect(top.edge).toBeTruthy();
    expect(bottom.background).toBeTruthy();
    expect(bottom.edge).toBeTruthy();
  });

  it('renders identically under the dark and light theme (no flipping token)', () => {
    themeIsDark = true;
    const dark = renderBands();
    themeIsDark = false;
    const light = renderBands();
    expect(light).toEqual(dark);
  });
});