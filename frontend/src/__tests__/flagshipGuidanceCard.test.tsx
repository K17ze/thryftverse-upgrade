/**
 * flagshipGuidanceCard.test.tsx
 *
 * The one guidance primitive (FlagshipGuidanceCard) and its migration locks:
 *
 *  1. The primitive renders its lines with a dismiss affordance; a dismissal
 *     persists per guideId through the repo's persisted-flags grammar
 *     (services/guidanceDismissal — synchronous MMKV, the same ledger shape
 *     as services/securityNudge) and a dismissed card never renders again.
 *  2. MakeOfferExplainerCard migrates onto the primitive: same testID, same
 *     mechanism/floor copy, and the dismissal now applies to the offer terms
 *     (step-once guidance, not a standing disclaimer).
 *  3. The card grammar the make-offer anatomy locks survives the migration:
 *     minHeight Control.explainerRow + hairline top rule on the testID node.
 *
 * Harness: real MMKV (in-memory fallback under vitest), real i18n for the
 * offers copy (the anatomy test's pattern), theme + icons mocked — this test
 * asserts copy, ledger behaviour and geometry, not glyphs.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// Side-effect import: initializes i18next with the real catalogues so the
// offer copy resolves to English (the anatomy test's pattern) — without it
// useTranslation warns NO_I18NEXT_INSTANCE and renders raw keys.
import '../i18n/i18n';

const COLORS = {
  background: '#ffffff',
  surface: '#ffffff',
  surfaceAlt: '#f0f0f0',
  textPrimary: '#111111',
  textSecondary: '#555555',
  textMuted: '#767676',
  textInverse: '#ffffff',
  border: '#e0e0e0',
  borderSubtle: '#eeeeee',
  brand: '#0066cc',
  dangerText: '#b3261e',
  successText: '#008855',
  warningText: '#996600',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS, isDark: false }),
}));

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (value: number) => `£${Number(value).toFixed(2)}`,
  }),
}));

import { FlagshipGuidanceCard } from '../components/flagship/FlagshipGuidanceCard';
import { MakeOfferExplainerCard } from '../components/ui/MakeOfferExplainerCard';
import {
  isGuidanceDismissed,
  dismissGuidance,
  clearGuidanceDismissal,
} from '../services/guidanceDismissal';
import { Control, Stroke } from '../theme/designTokens';

const textOf = (tree: TestRenderer.ReactTestRenderer): string[] => {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === 'string') { out.push(node); return; }
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node && typeof node === 'object') {
      const children = (node as { children?: unknown }).children;
      if (Array.isArray(children)) children.forEach(walk);
    }
  };
  walk(tree.toJSON());
  return out;
};

const pressDismiss = (tree: TestRenderer.ReactTestRenderer, label: string): void => {
  // Host elements only — the test surface renders Pressable as a forwardRef
  // over a 'Pressable' host, and both instances carry the props; the host is
  // the one the device would receive.
  const dismiss = tree.root.findAll(
    (node) =>
      typeof node.type === 'string' &&
      node.props.accessibilityLabel === label &&
      typeof node.props.onPress === 'function'
  )[0];
  expect(dismiss, 'dismiss control is missing').toBeTruthy();
  act(() => { dismiss!.props.onPress(); });
};

beforeEach(() => {
  clearGuidanceDismissal('test-guide');
  clearGuidanceDismissal('make-offer-explainer');
});

describe('FlagshipGuidanceCard — step-once dismissal', () => {
  const render = (props: Partial<React.ComponentProps<typeof FlagshipGuidanceCard>> = {}) => {
    let tree: TestRenderer.ReactTestRenderer | null = null;
    act(() => {
      tree = TestRenderer.create(
        React.createElement(FlagshipGuidanceCard, {
          guideId: 'test-guide',
          lines: ['How it works — one line.', 'A second fact line.'],
          dismissLabel: 'Got it',
          ...props,
        })
      );
    });
    return tree!;
  };

  it('renders every line and the dismiss affordance', () => {
    const tree = render();
    const text = textOf(tree);
    expect(text).toContain('How it works — one line.');
    expect(text).toContain('A second fact line.');
    expect(
      tree.root.findAll(
        (node) =>
          typeof node.type === 'string' && node.props.accessibilityLabel === 'Got it'
      ).length
    ).toBe(1);
    act(() => { tree.unmount(); });
  });

  it('a dismissal persists per guideId and the card never renders again', () => {
    expect(isGuidanceDismissed('test-guide')).toBe(false);

    const tree = render();
    pressDismiss(tree, 'Got it');
    expect(isGuidanceDismissed('test-guide')).toBe(true);
    // The dismissed card is gone from the tree immediately.
    expect(textOf(tree)).not.toContain('How it works — one line.');
    act(() => { tree.unmount(); });

    // A fresh mount on the same device stays hidden — step-once.
    const remounted = render();
    expect(remounted.toJSON()).toBeNull();
    act(() => { remounted.unmount(); });
  });

  it('dismissals are scoped per guideId — one dismissal never silences another', () => {
    const first = render();
    pressDismiss(first, 'Got it');
    expect(isGuidanceDismissed('test-guide')).toBe(true);
    expect(isGuidanceDismissed('other-guide')).toBe(false);

    const other = render({ guideId: 'other-guide' });
    expect(textOf(other)).toContain('How it works — one line.');
    act(() => { first.unmount(); other.unmount(); });
  });

  it('an empty guidance set renders nothing', () => {
    const tree = render({ lines: [] });
    expect(tree.toJSON()).toBeNull();
    act(() => { tree.unmount(); });
  });

  it('a failed ledger write never fakes persistence — the card returns on remount', async () => {
    // The service swallows storage failures (best-effort), so a failed
    // dismissal leaves the ledger clean: the card hides for the current
    // mount but the next mount shows it again. The honest failure direction.
    const { appStorage } = await import('../storage/mmkv');
    const setSpy = vi.spyOn(appStorage, 'set').mockImplementation(() => {
      throw new Error('storage unavailable');
    });

    const tree = render();
    pressDismiss(tree, 'Got it');
    expect(isGuidanceDismissed('test-guide')).toBe(false);
    act(() => { tree.unmount(); });

    const remounted = render();
    expect(textOf(remounted)).toContain('How it works — one line.');
    act(() => { remounted.unmount(); });
    setSpy.mockRestore();
  });
});

describe('MakeOfferExplainerCard — migrated onto the primitive', () => {
  const renderCard = (props: Partial<React.ComponentProps<typeof MakeOfferExplainerCard>> = {}) => {
    let tree: TestRenderer.ReactTestRenderer | null = null;
    act(() => {
      tree = TestRenderer.create(
        React.createElement(MakeOfferExplainerCard, { offerFloorGbp: null, ...props })
      );
    });
    return tree!;
  };

  it('keeps the anatomy-locked testID, geometry and copy', () => {
    const tree = renderCard({ expiryHours: 48 });
    // Host node — the testID prop also lands on the FlagshipGuidanceCard
    // composite; the locked geometry is the root View's.
    const card = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.testID === 'offer-explainer-card'
    )[0];
    expect(card, 'explainer card is missing').toBeTruthy();
    const style = StyleSheet.flatten(card!.props.style) ?? {};
    expect(style.minHeight).toBe(Control.explainerRow);
    expect(style.borderTopWidth).toBe(Stroke.hairline);

    const text = textOf(tree);
    expect(text).toContain(
      'The seller can accept, decline or counter. Your offer expires after 48 hours.'
    );
    act(() => { tree.unmount(); });
  });

  it('states the declared floor as a second line when the listing carries one', () => {
    const tree = renderCard({ offerFloorGbp: 80 });
    expect(textOf(tree)).toContain('This listing has a minimum offer of £80.00.');
    act(() => { tree.unmount(); });
  });

  it('the offer terms are now step-once dismissible under one guideId', () => {
    const tree = renderCard();
    pressDismiss(tree, 'Got it');
    expect(isGuidanceDismissed('make-offer-explainer')).toBe(true);
    act(() => { tree.unmount(); });

    // Both make-offer surfaces mount the same card — one dismissal retires
    // the guidance everywhere it appears.
    const remounted = renderCard();
    expect(remounted.toJSON()).toBeNull();
    act(() => { remounted.unmount(); });
  });

  it('dismissGuidance writes the ledger directly (the service seam)', () => {
    expect(isGuidanceDismissed('direct-write-guide')).toBe(false);
    dismissGuidance('direct-write-guide');
    expect(isGuidanceDismissed('direct-write-guide')).toBe(true);
    clearGuidanceDismissal('direct-write-guide');
    expect(isGuidanceDismissed('direct-write-guide')).toBe(false);
  });
});