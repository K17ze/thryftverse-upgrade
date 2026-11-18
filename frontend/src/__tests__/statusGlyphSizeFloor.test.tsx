import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { HOUSE_GLYPH_GRAMMAR } from '../components/common/HouseGlyphs';

const GRID = HOUSE_GLYPH_GRAMMAR.grid;

/**
 * The size floor on a status noun (wave 33, 2026-11-15).
 *
 * `verified` and `protection` are the two nouns whose whole meaning is a claim — this
 * is genuine, this is covered. A claim drawn too small to read is not the claim, and
 * three measurements agree on where "too small" is: the reference apps author their
 * status nouns at 21–24dp (77 of 156) and at 16dp (25), with 12dp used 4 times and
 * 14dp once; this product's three authored glyph families agree to 0.02pt only from
 * 16pt upward; and the house ladder cannot reach its own 1.35pt line floor below
 * ~15.4pt because its 2.1-unit ceiling binds first. The full record of those
 * measurements is in `HouseGlyphs.tsx` and `theme/iconTokens.ts`.
 *
 * What is asserted here is the primitive's behaviour, not its source text: asked for a claim at 12pt
 * or 14pt, `AppIcon` answers at 16pt, and the line it draws honours the floor the drawing layer
 * states. Asked for a noun that pictures a thing rather than asserts a status, the same call is left
 * at the size the caller asked for — the rule is about claims, not about inflating every small glyph.
 * It applies to a borrowed glyph too: owning the drawing was never what made a claim readable.
 */

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      textInverse: '#FAFAFA',
      brand: '#2D68FF',
      danger: '#FF3B30',
      warning: '#FF9500',
      success: '#34C759',
      successText: '#0E7C66',
      commerceTrust: '#0E7C66',
      discovery: '#8E44AD',
      scrimTextPrimary: '#FFFFFF',
      scrimTextSecondary: 'rgba(255,255,255,0.72)',
      surface: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      surfaceElevated: '#EEEEEE',
      border: '#E5E5E5',
    },
    isDark: false,
  }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() }),
}));

vi.mock('../context/AccessibilityPreferencesContext', () => ({
  useAccessibilityPreferences: () => ({
    textSize: 'medium',
    textSizeScale: 1,
    reducedMotion: false,
    highContrast: false,
    isHydrated: true,
    setTextSize: vi.fn(),
    setReducedMotion: vi.fn(),
    setHighContrast: vi.fn(),
  }),
}));

function drawn(testID: string, element: React.ReactElement) {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer.root.findByProps({ testID });
}

describe('status nouns are not drawn below the trust-mark floor', () => {
  it('a protection mark asked for at 12pt is drawn at 16pt', () => {
    const glyph = drawn('house-glyph-protection', <AppIcon name="protection" variant="filled" size={IconSize.micro} />);
    expect(glyph.props.width).toBe(16);
    expect(glyph.props.height).toBe(16);
  });

  it('a verified mark asked for at 14pt is drawn at 16pt', () => {
    const glyph = drawn('house-glyph-verified', <AppIcon name="verified" size={IconSize.xs} />);
    expect(glyph.props.width).toBe(16);
  });

  it('the string spelling of a sub-floor rung is answered the same way as the token', () => {
    const glyph = drawn('house-glyph-protection', <AppIcon name="protection" variant="filled" size="micro" />);
    expect(glyph.props.width).toBe(16);
  });

  it('the size it is forced to draws the line the drawing layer promises', () => {
    const glyph = drawn('house-glyph-verified', <AppIcon name="verified" size={IconSize.micro} />);
    const units = Number(glyph.props.strokeWidth);
    const renderedLineWidth = (units * 16) / GRID;
    // 1.35pt is the floor stated in components/common/HouseGlyphs.tsx. The point of the
    // size rule is that the size where it is asked for is a size the floor can be met at.
    expect(renderedLineWidth).toBeGreaterThanOrEqual(1.35);
    // And it stays line art: heavier than the base is allowed, chunkier than the detail
    // weight (2.4 units, the knockout paths) is not.
    expect(units).toBeLessThan(2.4);
  });

  it('a noun that pictures a thing is left at the size its caller asked for', () => {
    const glyph = drawn('house-glyph-case', <AppIcon name="case" size={IconSize.micro} />);
    expect(glyph.props.width).toBe(12);
  });

  // The same rule on a glyph this product did not draw. The house layer deliberately draws no
  // universal idea (houseNounGlyphs.test.tsx), and that is right — but the floor is a rule about a
  // claim being readable, not about who owns the paths. Measured 2026-11-17
  // (.flagship/scripts/house-noun-gaps.mjs): 269 usages of state chrome were asked for as raw
  // platform names, and AppIcon decided the floor only from a concept or a house noun, so every one
  // of them was outside it by construction. The drawing stays borrowed; the size rule reaches it.
  // The borrowed path is read the way the rest of this suite reads it: the font family renders as a
  // host element that forwards what it was asked for, so the test can see the size requested.
  function askedSizeOf(name: string, element: React.ReactElement): unknown {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(element);
    });
    const glyph = renderer.root.findAll(
      (node: any) => node.type === ('Ionicons' as unknown) && node.props?.name === name,
    )[0];
    return glyph?.props?.size;
  }

  it('an alert asked for as a borrowed glyph at 12pt is drawn at 16pt', () => {
    expect(askedSizeOf('alert-circle-outline', <AppIcon name="alert-circle-outline" size={IconSize.micro} />)).toBe(16);
  });

  it('the offline state asked for at 14pt is drawn at 16pt', () => {
    expect(askedSizeOf('cloud-offline-outline', <AppIcon name="cloud-offline-outline" size={IconSize.xs} />)).toBe(16);
  });

  it('a borrowed glyph that carries no status claim keeps the size its caller asked for', () => {
    expect(askedSizeOf('time-outline', <AppIcon name="time-outline" size={IconSize.micro} />)).toBe(12);
  });
});
