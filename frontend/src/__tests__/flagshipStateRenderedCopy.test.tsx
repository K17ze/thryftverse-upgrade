/**
 * flagshipStateRenderedCopy.test.tsx
 *
 * The registry test proves the resolver reads the catalogues. This proves the surface does too:
 * a screen that renders `<FlagshipState variant="error" />` with no title, no subtitle and no
 * action label - which 40 of the app's state elements do - gets the wording of the language the
 * app is running in, and a screen that supplies its own wording still wins.
 *
 * @see docs/flagship-elevation/IMPLEMENTATION-LOG.md
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#TEXT_PRIMARY', textSecondary: '#TEXT_SECONDARY', textMuted: '#TEXT_MUTED',
      surface: '#SURFACE', surfaceRaised: '#RAISED', borderSubtle: '#BORDER', borderStrong: '#BORDER_STRONG',
      danger: '#DANGER', warning: '#WARNING', success: '#SUCCESS', brand: '#BRAND', brandMuted: '#BRAND_MUTED',
      iconPrimary: '#ICON', iconMuted: '#ICON_MUTED', scrim: '#SCRIM', overlay: '#OVERLAY',
      gradientStart: '#G1', gradientEnd: '#G2', background: '#BACKGROUND', backgroundSecondary: '#BACKGROUND_2',
      skeleton: '#SKELETON', skeletonHighlight: '#SKELETON_HL', textInverse: '#INVERSE',
    },
  }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ warning: vi.fn(), error: vi.fn(), impact: vi.fn(), selection: vi.fn(), success: vi.fn() }),
}));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false, useReducedTransparency: () => false }));
vi.mock('expo-linear-gradient', () => ({
  LinearGradient: () => null,
  default: () => null,
}));
// The shared mock covers the animation API most surfaces use; this component also loops the
// loading shimmer with withRepeat and stops it on unmount with cancelAnimation.
vi.mock('react-native-reanimated', () => {
  const React = require('react') as typeof import('react');
  const createMock = (name: string) => (props: Record<string, unknown>) => React.createElement(name, props);
  const keep = <T,>(value: T): T => value;
  const hosts = {
    View: createMock('ReanimatedView'),
    Text: createMock('ReanimatedText'),
    ScrollView: createMock('ReanimatedScrollView'),
    createAnimatedComponent: keep,
  };
  return {
    ...hosts,
    default: hosts,
    useSharedValue: (initial: unknown) => ({ value: initial }),
    useAnimatedStyle: () => ({}),
    interpolate: () => 0,
    withSpring: keep,
    withTiming: keep,
    withRepeat: keep,
    withSequence: (...values: unknown[]) => values[0],
    withDelay: (_delay: unknown, value: unknown) => value,
    cancelAnimation: () => undefined,
    runOnJS: keep,
    Easing: { inOut: keep, out: keep, in: keep, linear: keep, bezier: () => keep },
    FadeIn: { duration: () => ({}) },
    FadeInDown: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
  };
});
import { FlagshipState } from '../components/flagship/FlagshipState';
import { setI18nLocale } from '../i18n/i18n';

type JsonNode = { type?: string; props?: Record<string, unknown>; children?: Array<string | JsonNode> };

/** Every string the surface actually put on screen, whatever the host component is called. */
function renderedText(node: JsonNode | string | null): string[] {
  if (!node) return [];
  if (typeof node === 'string') return [node];
  const out: string[] = [];
  for (const child of node.children ?? []) out.push(...renderedText(child));
  return out;
}

function render(element: React.ReactElement): string[] {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(element); });
  const texts = renderedText(tree.toJSON() as JsonNode);
  tree.unmount();
  return texts;
}

describe('a state surface with no wording of its own reads the catalogues', () => {
  it('renders German for a German user', async () => {
    await setI18nLocale('de');
    const texts = render(<FlagshipState variant="error" />);
    expect(texts).toContain('Das konnte nicht geladen werden');
    expect(texts).toContain('Prüfe deine Verbindung und versuche es erneut.');
    expect(texts).not.toContain('Something went wrong');
    expect(texts).not.toContain('We could not load this. Tap below to try again.');
  });

  it('renders Japanese for a Japanese user on the empty and offline variants', async () => {
    await setI18nLocale('ja');
    const empty = render(<FlagshipState variant="empty" />);
    expect(empty).toContain('表示するものはまだありません');
    expect(empty).toContain('また後で確認してください。いつも新しいものがあります。');

    const offline = render(<FlagshipState variant="offline" />);
    expect(offline).toContain('オフラインです');
    expect(offline).toContain('再接続すると最新の内容が読み込めます。');
  });

  it('renders Spanish recovery wording when the surface asks for an action', async () => {
    await setI18nLocale('es');
    const texts = render(<FlagshipState variant="error" onAction={() => undefined} />);
    expect(texts).toContain('No se pudo cargar');
    expect(texts).toContain('Reintentar');
  });

  it('still puts a screen\u2019s own words first', async () => {
    await setI18nLocale('fr');
    const texts = render(
      <FlagshipState
        variant="error"
        title="Impossible de charger votre porte-monnaie"
        subtitle="Vérifiez votre connexion et réessayez."
      />,
    );
    expect(texts).toContain('Impossible de charger votre porte-monnaie');
    expect(texts).not.toContain('Impossible de charger');
  });
});
