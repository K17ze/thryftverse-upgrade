/**
 * ReturnCaseCard — the return-destination contract (migration 436).
 *
 * An approved return needs a destination, and the only honest source is the
 * seller's declared return address, carried by the same case read. This suite
 * pins the fail-closed behaviour: the address renders for a buyer on an
 * approved case; a seller who declared none gets the honest pending line,
 * never a fabricated address; and the block is absent everywhere else (other
 * statuses, other roles). The child fact components are inert here — each has
 * its own unit; this card's contract is WHICH fact reaches the buyer and WHEN.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { ReturnCaseCard } from '../components/orders/ReturnCaseCard';
import type { ReturnCase } from '../services/returnsApi';
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { textPrimary: '#111111', textSecondary: '#666666', textMuted: '#767676', borderSubtle: '#eeeeee', brand: '#0a66c2' } }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), selection: vi.fn() }) }));
vi.mock('../utils/haptics', () => ({ haptics: { selection: vi.fn(), light: vi.fn(), medium: vi.fn() } }));

// The child fact components are separate units with their own tests — the
// card's contract is which fact reaches the buyer and when.
vi.mock('../components/orders/ReturnCaseClaimFacts', () => ({
  ReturnCaseClaimFacts: () => null,
}));
vi.mock('../components/returns/ReturnCaseShipmentFacts', () => ({
  ReturnCaseShipmentFacts: () => null,
}));
vi.mock('../components/returns/ReturnCaseHistory', () => ({
  ReturnCaseHistory: () => null,
}));
vi.mock('../components/orders/ReturnCaseActions', () => ({
  ReturnCaseActions: () => null,
}));

const baseCase = (over: Partial<ReturnCase> = {}): ReturnCase => ({
  id: 'rc_1',
  orderId: 'ord_1',
  buyerId: 'buyer_1',
  sellerId: 'seller_1',
  basis: 'statutory',
  status: 'approved',
  reason: 'not_as_described',
  description: null,
  evidence: [],
  returnWindowDeadline: null,
  returnCarrier: null,
  returnTrackingNumber: null,
  returnLabelUrl: null,
  inspectionNotes: null,
  inspectionCondition: null,
  proposedRemedy: null,
  remedyAmountGbp: null,
  requestedAmountGbp: null,
  stepInEligibleAt: null,
  resolutionNotes: null,
  resolvedAt: null,
  appealReason: null,
  appealedAt: null,
  operatorId: null,
  operatorReason: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
  ...over,
} as ReturnCase);

const declaredAddress = {
  name: 'Thryft Returns Ltd',
  street: '1 Example Street',
  city: 'London',
  postcode: 'EC1A 1AA',
};

const textOf = (node: unknown): string => {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  const props = (node as { props?: { children?: unknown } }).props;
  return props ? textOf(props.children) : '';
};
const allText = (renderer: TestRenderer.ReactTestRenderer): string =>
  renderer.root
    .findAll((n) => typeof n.type === 'string' && (n.type as string) === 'Text')
    .map(textOf)
    .join(' ');

const renderCard = (returnCase: ReturnCase, isBuyer: boolean) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ReturnCaseCard
        returnCase={returnCase}
        events={[]}
        isBuyer={isBuyer}
        isStepInSubmitting={false}
        onStepIn={() => {}}
        onOpenLabel={() => {}}
        formatPrice={(amount) => `£${amount.toFixed(2)}`}
      />,
    );
  });
  return renderer;
};

describe('the return destination block', () => {
  it('shows the declared address to a buyer on an approved case', () => {
    const renderer = renderCard(baseCase({ sellerReturnAddress: declaredAddress }), true);
    const text = allText(renderer);
    expect(text).toContain('Return to');
    expect(text).toContain('Thryft Returns Ltd, 1 Example Street, London, EC1A 1AA');
    act(() => renderer.unmount());
  });

  it('states the honest pending line when the seller declared none', () => {
    const renderer = renderCard(baseCase({ sellerReturnAddress: null }), true);
    const text = allText(renderer);
    expect(text).toContain('The seller hasn\'t provided a return address yet.');
    expect(text).not.toContain('Return to');
    act(() => renderer.unmount());
  });

  it('is absent on any status other than approved', () => {
    const renderer = renderCard(
      baseCase({ status: 'requested', sellerReturnAddress: declaredAddress }),
      true,
    );
    const text = allText(renderer);
    expect(text).not.toContain('Return to');
    expect(text).not.toContain('provided a return address');
    act(() => renderer.unmount());
  });

  it('is absent for a reader who is not the buyer', () => {
    const renderer = renderCard(baseCase({ sellerReturnAddress: declaredAddress }), false);
    const text = allText(renderer);
    expect(text).not.toContain('Return to');
    expect(text).not.toContain('provided a return address');
    act(() => renderer.unmount());
  });
});