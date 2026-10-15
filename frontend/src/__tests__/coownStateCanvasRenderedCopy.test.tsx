/**
 * coownStateCanvasRenderedCopy.test.tsx
 *
 * The coown canvas is the app's second state surface: it renders the exchange states (stale,
 * halted, restricted, thin) and, on fifteen files, the ordinary ones - including a wallet screen
 * and a seller-earnings screen that pass no title or subtitle at all. Until this change those
 * screens answered in English whatever the app's language was, in wording that differed from the
 * wording the rest of the app uses for the same state.
 *
 * This renders the component with no wording supplied and checks what lands on screen.
 *
 * @see docs/flagship-elevation/IMPLEMENTATION-LOG.md
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null, default: () => null }));
vi.mock('react-native-reanimated', () => {
  const React = require('react') as typeof import('react');
  const createMock = (name: string) => (props: Record<string, unknown>) => React.createElement(name, props);
  const keep = <T,>(value: T): T => value;
  const hosts = {
    View: createMock('ReanimatedView'),
    Text: createMock('ReanimatedText'),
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
    FadeOut: { duration: () => ({}) },
  };
});

import { CoOwnStateCanvas } from '../components/coown/CoOwnStateCanvas';
import { setI18nLocale } from '../i18n/i18n';

type JsonNode = { type?: string; props?: Record<string, unknown>; children?: Array<string | JsonNode> };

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

describe('the coown state canvas answers in the app’s language', () => {
  it('uses the shared wording for a shared state, in German', async () => {
    await setI18nLocale('de');
    const texts = render(<CoOwnStateCanvas variant="error" />);
    expect(texts).toContain('Das konnte nicht geladen werden');
    expect(texts).toContain('Prüfe deine Verbindung und versuche es erneut.');
    // The wording this canvas held in code for every language before this change.
    expect(texts).not.toContain('Could not load');
    expect(texts).not.toContain('Tap below to try again.');
  });

  it('says the same thing about being offline as the rest of the app, in Japanese', async () => {
    await setI18nLocale('ja');
    const offline = render(<CoOwnStateCanvas variant="offline" />);
    expect(offline).toContain('オフラインです');
    expect(offline).toContain('再接続すると最新の内容が読み込めます。');
    expect(offline).not.toContain('You are offline');
  });

  it('states an exchange-only state in the language of the user', async () => {
    await setI18nLocale('ja');
    const thin = render(<CoOwnStateCanvas variant="thin" />);
    expect(thin).toContain('流動性が低い市場です');
    expect(thin).toContain('片側に注文がありません。指値注文を使うか、見積もりを依頼してください。');

    await setI18nLocale('es');
    const restricted = render(<CoOwnStateCanvas variant="restricted" />);
    expect(restricted).toContain('No disponible en tu región');
    expect(restricted).toContain('Este instrumento no está disponible para operar en tu región.');
  });

  it('fills the detail an exchange state carries, in that language’s own order', async () => {
    await setI18nLocale('de');
    const stale = render(<CoOwnStateCanvas variant="stale" staleTimestamp="14:20" />);
    expect(stale).toContain('Letzte zuverlässige Daten: 14:20. Es wird erneut verbunden…');

    await setI18nLocale('ko');
    const halted = render(<CoOwnStateCanvas variant="halted" haltReason="주문 지연" />);
    expect(halted).toContain('거래가 중단되었습니다: 주문 지연');
  });

  it('keeps a screen’s own wording ahead of the shared wording', async () => {
    await setI18nLocale('fr');
    const texts = render(
      <CoOwnStateCanvas
        variant="error"
        title="Carnet d’ordres indisponible"
        subtitle="Le prix affiché peut ne pas refléter l’état actuel du carnet."
      />,
    );
    expect(texts).toContain('Carnet d’ordres indisponible');
    expect(texts).toContain('Le prix affiché peut ne pas refléter l’état actuel du carnet.');
    expect(texts).not.toContain('Impossible de charger');
  });

  it('leaves no English state wording behind in the component', () => {
    const source = readFileSync(fileURLToPath(new URL('../components/coown/CoOwnStateCanvas.tsx', import.meta.url)), 'utf8');
    for (const held of [
      'const DEFAULTS',
      'Preparing the marketplace',
      'Tap below to try again.',
      'Trading is temporarily suspended.',
      'No active orders on one side.',
      'Showing the last reliable data.',
    ]) {
      expect(source).not.toContain(held);
    }
    expect(source).toContain('useAppTranslation(\'stateCopy\')');
    expect(source).toContain('variants.stale.bodyWithData');
  });
});
