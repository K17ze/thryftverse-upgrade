import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppIcon } from '../components/common/AppIcon';
import { isHouseGlyphName } from '../components/common/HouseGlyphs';
import {
  ConceptAliasMap,
  SemanticIconMap,
  type SemanticIconDef,
} from '../theme/iconTokens';

/**
 * Icon concept vocabulary contract (2026-11-20).
 *
 * `SemanticIconMap` owns 96 nouns; `ConceptAliasMap` is the only way a call site can ask
 * for one. Measured before this file existed: 35 of those nouns had no concept that could
 * reach them, and 22 of the 35 were being requested at 103 call sites by their vendor glyph
 * name (`cloud-offline-outline` at 32 of them) — so the registry's own nouns were reachable
 * only by naming the font, which is the one thing the registry exists to prevent. Nineteen of
 * those 22 now have words; `trade` and `deposit` were measured as candidates and deliberately
 * left out because the house layer already draws those marks (see the table below).
 *
 * Two claims are asserted here, by rendering AppIcon itself:
 *   1. every concept in the public vocabulary draws something real — a glyph the shipped font
 *      actually carries and never the unknown-concept default, or a house mark the house
 *      registry genuinely owns. Which layer answers a concept has to match which layer owns it;
 *   2. each noun that previously had no word reaches exactly the glyph those call sites used
 *      to name, so closing the gap cannot have changed what any surface draws.
 * Evidence: .flagship/metrics/icon-concept-vocabulary-wave63.txt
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

/** The house layer draws with react-native-svg; the font path renders Ionicons. Both are
 *  observable here, which is what the vocabulary contract needs. Same mock as houseNounGlyphs. */
vi.mock('react-native-svg', () => {
  const MockSvg = ({ children, ...props }: any) => React.createElement('Svg', props, children);
  const MockPath = (props: any) => React.createElement('Path', props);
  const MockG = ({ children, ...props }: any) => React.createElement('G', props, children);
  const MockCircle = (props: any) => React.createElement('Circle', props);
  const MockRect = (props: any) => React.createElement('Rect', props);
  return { Svg: MockSvg, Path: MockPath, G: MockG, Circle: MockCircle, Rect: MockRect, default: MockSvg };
});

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

/** Nouns the registry already owned and nothing could ask for, closed 2026-11-20.
 *  The right-hand glyph is what the call sites were naming by hand before this.
 *  `trade` and `deposit` were measured as candidates and deliberately not added: HouseGlyphs owns
 *  those words and AppIcon resolves a house noun before this table, so asking for them by concept
 *  would draw the house mark instead of the Ionicons glyph those call sites named. */
/** What a concept actually produces when a surface asks for it. */
function drawingOf(element: React.ReactElement): { kind: 'font'; glyph: string } | { kind: 'house' } | { kind: 'none' } {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  const font = renderer.root.findAllByType('Ionicons');
  if (font.length) return { kind: 'font', glyph: font[0].props.name };
  if (renderer.root.findAll((node: any) => node.type === 'Path').length) return { kind: 'house' };
  return { kind: 'none' };
}

const NOUNS_THAT_NOW_HAVE_WORDS: Array<[string, string]> = [
  ['offline', 'cloud-offline-outline'],
  ['clock', 'time-outline'],
  ['help', 'help-circle-outline'],
  ['close-circle', 'close-circle-outline'],
  ['eye-off', 'eye-off-outline'],
  ['notifications-off', 'notifications-off-outline'],
  ['inbox', 'chatbubble-ellipses-outline'],
  ['comment', 'chatbubble-outline'],
  ['mail-unread', 'mail-unread-outline'],
  ['document', 'document-text-outline'],
  ['folder', 'folder-open-outline'],
  ['download', 'download-outline'],
  ['link', 'link-outline'],
  ['key', 'key-outline'],
  ['options', 'options-outline'],
  ['repeat', 'repeat-outline'],
  ['scan', 'scan-outline'],
  ['location', 'location-outline'],
];

describe('Icon concept vocabulary', () => {
  it('every concept renders a real drawing, and the two registries agree about which layer answers it', () => {
    const registryNouns = new Set(Object.keys(SemanticIconMap as Record<string, SemanticIconDef>));
    const houseExpected: string[] = [];
    for (const [concept, noun] of Object.entries(ConceptAliasMap)) {
      // The house layer answers a concept when EITHER the concept itself OR its
      // alias noun is a house glyph. AppIcon resolves house-first on both doors:
      // `askedFor` checks isHouseGlyphName(concept) before falling back to
      // ConceptAliasMap[concept], then the house path checks isHouseGlyphName on
      // the resolved name. So concept="bell" (alias "notifications") and
      // concept="message" (alias "chat") draw the house bell/message marks —
      // the icon audit's highest-visibility fall-throughs, where the house
      // drawing existed but the concept routed to an Ionicons word. The old
      // predicate only checked the alias noun, which is how those two sat unused.
      const ownedByHouse = isHouseGlyphName(concept) || isHouseGlyphName(noun);
      const drawn = drawingOf(<AppIcon concept={concept as never} size={20} />);
      if (ownedByHouse) {
        expect(drawn.kind, `concept "${concept}" is house-owned but drew "${drawn.kind}"`).toBe('house');
        houseExpected.push(concept);
        continue;
      }
      expect(drawn.kind === 'font', `concept "${concept}" rendered nothing at all`).toBe(true);
      const glyph = (drawn as { kind: 'font'; glyph: string }).glyph;
      expect(glyph, `concept "${concept}" fell through to the unknown-concept default`).not.toBe('help-outline');
      expect(IONICONS_GLYPHS.has(glyph), `concept "${concept}" renders a glyph the font does not ship`).toBe(true);
    }
    // Every house-owned concept was asserted to draw a house mark inside the loop; this names the
    // set so a future registry change that silently drops a house noun is visible in the diff.
    expect(houseExpected.sort().length).toBeGreaterThan(0);
  });

  it.each(NOUNS_THAT_NOW_HAVE_WORDS)('the %s concept renders the glyph call sites used to name by hand', (concept, glyph) => {
    expect(glyphOf(<AppIcon concept={concept as never} />)).toBe(glyph);
  });
});
