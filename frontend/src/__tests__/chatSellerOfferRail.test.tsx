/**
 * chatSellerOfferRail.test.tsx
 *
 * The attachment rail's seller entry — the buyer-side "Make an offer" row's
 * sibling. One restrained entry, not a toolbar:
 *
 *  - the row renders only where it is actionable: the viewer is the linked
 *    listing's seller, a 1:1 thread with a resolved partner (the caller
 *    passes the handler only then), and a listing is linked. A buyer, a
 *    group thread, or an unlinked conversation renders no row — no dead
 *    control (§11);
 *  - pressing the row dispatches the `private_offer` action and closes the
 *    sheet — the same menu grammar every other rail row uses;
 *  - the buyer's own `offer` row is untouched by the seller's arrival;
 *  - both new catalogue keys resolve to real copy in the namespace the sheet
 *    renders through (the chatActionVocabulary contract, extended to the new
 *    row).
 *
 * The harness mocks the sheet shell, icon and press primitive (the same
 * boundary mocks makeOfferSheetAnatomy uses) and keeps ChatActionSheet real.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const CATALOGUE = JSON.parse(
  readFileSync(new URL('../i18n/locales/en.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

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
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS, isDark: false }),
}));

// The real catalogue, resolved the way the sheet resolves it: a missing key
// renders as the key itself, so a label equal to its key fails the copy
// assertions below instead of passing silently.
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string) => {
      const node = key.split('.').reduce<unknown>(
        (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
        CATALOGUE.messaging,
      );
      return typeof node === 'string' ? node : key;
    },
  }),
}));

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));

vi.mock('../components/BottomSheet', async () => {
  const ReactModule = await import('react');
  return {
    BottomSheet: ({ children }: { children?: import('react').ReactNode }) =>
      ReactModule.createElement(ReactModule.Fragment, null, children),
  };
});

vi.mock('../components/AnimatedPressable', async () => {
  const ReactModule = await import('react');
  return {
    AnimatedPressable: (props: Record<string, unknown>) =>
      ReactModule.createElement('AnimatedPressable', props, props.children as React.ReactNode),
  };
});

import { ChatActionSheet } from '../components/chat/ChatActionSheet';

type Renderer = TestRenderer.ReactTestRenderer;

const SEND_PRIVATE_OFFER = 'Send private offer';
const MAKE_AN_OFFER = 'Make an offer';

function renderRail(props: Partial<React.ComponentProps<typeof ChatActionSheet>> = {}) {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  let renderer!: Renderer;
  act(() => {
    renderer = TestRenderer.create(
      <ChatActionSheet
        visible
        onClose={onClose}
        onSelect={onSelect}
        hasLinkedListing
        {...props}
      />,
    );
  });
  return { renderer, onSelect, onClose };
}

const rowByLabel = (renderer: Renderer, label: string) =>
  renderer.root
    .findAllByType('AnimatedPressable' as never)
    .find((node) => node.props.accessibilityLabel === label);

const textOf = (renderer: Renderer) =>
  renderer.root.findAllByType('Text' as never).map((node) => node.props.children);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the seller private-offer rail entry', () => {
  it('renders for a seller on a linked listing and dispatches private_offer', () => {
    const onSendPrivateOffer = vi.fn();
    const { renderer, onSelect, onClose } = renderRail({
      isSeller: true,
      onSendPrivateOffer,
    });

    const row = rowByLabel(renderer, SEND_PRIVATE_OFFER);
    expect(row, 'the seller private-offer row is missing').toBeTruthy();
    // The copy resolves from the catalogue, not the key.
    expect(textOf(renderer)).toContain(SEND_PRIVATE_OFFER);
    expect(textOf(renderer)).toContain('Offer a price only they will see');
    expect(textOf(renderer)).not.toContain('attachments.sendPrivateOffer');

    act(() => { row!.props.onPress(); });
    expect(onSelect).toHaveBeenCalledWith('private_offer');
    expect(onClose).toHaveBeenCalled();
    // The row dispatches the action; the caller owns the navigation.
    expect(onSendPrivateOffer).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('renders no row for a buyer — the buyer keeps their own offer row', () => {
    const { renderer } = renderRail({
      isSeller: false,
      onSendPrivateOffer: vi.fn(),
    });
    expect(rowByLabel(renderer, SEND_PRIVATE_OFFER)).toBeUndefined();
    // The buyer's side of the rail is untouched by the seller's arrival.
    expect(rowByLabel(renderer, MAKE_AN_OFFER)).toBeTruthy();
    act(() => renderer.unmount());
  });

  it('renders no row when the caller passes no handler (group thread, no partner)', () => {
    const { renderer } = renderRail({ isSeller: true });
    expect(rowByLabel(renderer, SEND_PRIVATE_OFFER)).toBeUndefined();
    act(() => renderer.unmount());
  });

  it('renders no row without a linked listing', () => {
    const { renderer } = renderRail({
      isSeller: true,
      hasLinkedListing: false,
      onSendPrivateOffer: vi.fn(),
    });
    expect(rowByLabel(renderer, SEND_PRIVATE_OFFER)).toBeUndefined();
    act(() => renderer.unmount());
  });
});