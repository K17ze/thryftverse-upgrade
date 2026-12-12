import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppIcon } from '../components/common/AppIcon';
import {
  SemanticIconMap,
  EXTRA_ICON_STATE_PAIRS,
  ICON_STATE_PAIRS,
  resolveIconName,
  type SemanticIconDef,
} from '../theme/iconTokens';

/**
 * State-grammar contract (icon-milestone I1): active=filled / inactive=outline,
 * resolved through `resolveIconName` and `AppIcon`'s `focused`/`variant` props.
 *
 * The pair table is asserted against the SHIPPED Ionicons glyphmap — a pair
 * name the font does not carry would render as a broken glyph on device, so
 * validity is checked for real rather than trusted.
 */

// Mock theme context (same harness as iconographySystem.test.tsx).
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
      discovery: '#8E44AD',
      commerceTrust: '#0E7C66',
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
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    selection: vi.fn(),
  }),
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

/** The bundled Ionicons glyph table — see auctionNotificationGlyphMap.test. */
const IONICONS_GLYPHS: ReadonlySet<string> = new Set(
  Object.keys(
    JSON.parse(
      fs.readFileSync(
        path.resolve(
          path.dirname(fileURLToPath(import.meta.url)),
          '../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json',
        ),
        'utf-8',
      ),
    ) as Record<string, number>,
  ),
);

function glyphOf(element: React.ReactElement): string {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer.root.findByType('Ionicons').props.name;
}

describe('resolveIconName — pair table integrity', () => {
  it('every SemanticIconMap slot names a glyph the font actually ships', () => {
    for (const [key, def] of Object.entries(SemanticIconMap)) {
      const d = def as SemanticIconDef;
      expect(IONICONS_GLYPHS.has(d.outline), `${key}.outline '${d.outline}' not in glyphmap`).toBe(true);
      expect(IONICONS_GLYPHS.has(d.filled), `${key}.filled '${d.filled}' not in glyphmap`).toBe(true);
    }
  });

  it('every extra pair names two real glyphs, outline + filled', () => {
    for (const [outline, filled] of EXTRA_ICON_STATE_PAIRS) {
      expect(IONICONS_GLYPHS.has(outline), `extra outline '${outline}' not in glyphmap`).toBe(true);
      expect(IONICONS_GLYPHS.has(filled), `extra filled '${filled}' not in glyphmap`).toBe(true);
    }
  });

  it('every name in the derived pair table resolves to a real glyph in both states', () => {
    for (const name of Object.keys(ICON_STATE_PAIRS)) {
      const inactive = resolveIconName(name, { active: false });
      const active = resolveIconName(name, { active: true });
      expect(IONICONS_GLYPHS.has(inactive), `'${name}' inactive → '${inactive}' not in glyphmap`).toBe(true);
      expect(IONICONS_GLYPHS.has(active), `'${name}' active → '${active}' not in glyphmap`).toBe(true);
      // A pair member must actually resolve to its own pair, not pass
      // through — except semantic registry keys, which resolve their own
      // (outline, filled) slots instead ('create' is the registry name whose
      // outline is 'add' while also being 'edit's filled member).
      if (!(name in SemanticIconMap)) {
        const pair = ICON_STATE_PAIRS[name];
        expect(inactive).toBe(pair.outline);
        expect(active).toBe(pair.filled);
      }
    }
  });

  it('semantic names resolve their registry pair in both states', () => {
    expect(resolveIconName('heart', { active: false })).toBe('heart-outline');
    expect(resolveIconName('heart', { active: true })).toBe('heart');
    expect(resolveIconName('bookmark', { active: true })).toBe('bookmark');
    // Tab-bar glyphs — the highest-traffic grammar consumers.
    expect(resolveIconName('home', { active: true })).toBe('home');
    expect(resolveIconName('home', { active: false })).toBe('home-outline');
    expect(resolveIconName('explore', { active: false })).toBe('search-outline');
    expect(resolveIconName('inbox', { active: true })).toBe('chatbubble-ellipses');
    expect(resolveIconName('profile', { active: true })).toBe('person');
  });

  it('raw glyph names resolve to their pair member in both directions', () => {
    expect(resolveIconName('heart-outline', { active: true })).toBe('heart');
    expect(resolveIconName('heart', { active: false })).toBe('heart-outline');
    expect(resolveIconName('flash', { active: false })).toBe('flash-outline');
    expect(resolveIconName('flash-outline', { active: true })).toBe('flash');
    expect(resolveIconName('ribbon-outline', { active: true })).toBe('ribbon');
  });

  it('unpaired names resolve unchanged when active — no invented variants', () => {
    // 'alert-sharp' is a real glyphmap key with no outline/filled partner —
    // the same unpaired example resolveIconName's doc cites. ('cloud-offline-
    // outline' used to fill this slot; it joined the pair table when the
    // `offline` semantic name was registered — see iconTokens.ts.)
    expect(resolveIconName('alert-sharp', { active: true })).toBe('alert-sharp');
    expect(resolveIconName('alert-sharp', { active: false })).toBe('alert-sharp');
    expect(resolveIconName('some-future-glyph', { active: true })).toBe('some-future-glyph');
  });

  it('with no declared state, raw names pass through untouched', () => {
    // Filled-at-rest call sites (chevrons, close, play) keep their glyph.
    expect(resolveIconName('heart-outline')).toBe('heart-outline');
    expect(resolveIconName('flash')).toBe('flash');
    // Semantic names keep their documented resting default (outline slot).
    expect(resolveIconName('heart')).toBe('heart-outline');
  });
});

describe('AppIcon — state grammar wiring', () => {
  it('semantic name + focused swaps outline ↔ filled (the toggle contract)', () => {
    // `star` is a font glyph with a real outline/filled pair. The toggle contract is about the
    // borrowed family's pair table; a house noun (heart, bookmark) routes to the house layer and
    // is covered by the house-routing test below, not here.
    expect(glyphOf(<AppIcon name="star" focused />)).toBe('star');
    expect(glyphOf(<AppIcon name="star" focused={false} />)).toBe('star-outline');
    expect(glyphOf(<AppIcon name="star" />)).toBe('star-outline');
  });

  it('raw outline name + focused resolves the filled pair member', () => {
    expect(glyphOf(<AppIcon concept="star" focused />)).toBe('star');
    expect(glyphOf(<AppIcon concept="eye" focused />)).toBe('eye');
  });

  it('raw filled name + focused={false} resolves the outline pair member', () => {
    expect(glyphOf(<AppIcon name="flash" focused={false} />)).toBe('flash-outline');
  });

  it('variant="filled" resolves a raw outline name through the pair table', () => {
    expect(glyphOf(<AppIcon name="star-outline" variant="filled" />)).toBe('star');
    expect(glyphOf(<AppIcon name="eye-outline" variant="filled" />)).toBe('eye');
  });

  it('unpaired raw names never invent a filled variant', () => {
    // 'alert-sharp' ships in the glyphmap but has no pair partner — state
    // props must pass it through rather than inventing a variant. (Was
    // 'cloud-offline-outline' until the `offline` semantic registration gave
    // it a real pair — iconTokens.ts EXTRA/registry note.)
    expect(glyphOf(<AppIcon name="alert-sharp" focused />)).toBe('alert-sharp');
    expect(glyphOf(<AppIcon name="alert-sharp" variant="filled" />)).toBe('alert-sharp');
  });

  it('filled-at-rest glyphs are untouched when no state is declared', () => {
    expect(glyphOf(<AppIcon concept="forward" />)).toBe('chevron-forward');
    expect(glyphOf(<AppIcon concept="star" />)).toBe('star-outline');
  });

  it('concept + focused resolves the same pair', () => {
    expect(glyphOf(<AppIcon concept="star" focused />)).toBe('star');
    expect(glyphOf(<AppIcon concept="eye" focused={false} />)).toBe('eye-outline');
  });

  it('house-drawn nouns route to the house layer, state included', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(<AppIcon name="verified" focused />);
    });
    const root = renderer.root;
    // A house noun renders an SVG, never an Ionicons glyph.
    expect(root.findByProps({ testID: 'house-glyph-verified' })).toBeTruthy();
    expect(root.findAllByType('Ionicons')).toHaveLength(0);
  });
});
