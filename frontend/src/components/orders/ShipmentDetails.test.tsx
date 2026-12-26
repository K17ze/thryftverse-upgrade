import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * ShipmentDetails — the D5 parcel-recommendation row (Depop shipping parity).
 *
 * Pins the fail-closed contract: the band row renders only for the seller and
 * only when the server's estimate is present — never a stub band, never a
 * buyer-side read. The server's own reason sentence is shown verbatim.
 */

const mocks = vi.hoisted(() => ({
  show: vi.fn(),
}));
vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('./OrderDetailRows', () => ({
  DetailRow: ({ label, value }: { label: string; value: string }) => (
    <React.Fragment>{label}: {value}</React.Fragment>
  ),
}));
vi.mock('../common/AppIcon', () => ({ AppIcon: () => null }));

import { ShipmentDetails } from './ShipmentDetails';
import type { CommerceOrder, ParcelRecommendation } from '../../services/commerceApi';

const order = {
  id: 'order_1',
  status: 'paid',
  shippingProvider: 'Royal Mail',
  trackingNumber: 'AB123456789GB',
  shippingLabelUrl: 'https://label.example.test/l.pdf',
} as unknown as CommerceOrder;

const recommendation: ParcelRecommendation = {
  band: 'small_parcel',
  label: 'Small parcel',
  approxMaxWeightKg: 2,
  approxMaxDimsCm: '45 × 35 × 16 cm',
  basis: 'category',
  reason: 'Estimated from the listing\'s "T-shirts" category',
  isRecommendation: true,
};

function render(props: Partial<React.ComponentProps<typeof ShipmentDetails>>) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <ShipmentDetails
        order={order}
        carrierTrackingUrl={null}
        packageSummary={null}
        isSeller
        onCopyTracking={mocks.show}
        onTrackOnCarrierSite={mocks.show}
        onOpenShippingLabel={mocks.show}
        {...props}
      />,
    );
  });
  const json = JSON.stringify(tree.toJSON());
  act(() => tree.unmount());
  return json;
}

describe('ShipmentDetails parcel recommendation (D5)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders nothing for the parcel row when no recommendation is present', () => {
    const json = render({});
    expect(json).not.toContain('shipment.parcelSize');
  });

  it('renders the band and the server reason verbatim for the seller', () => {
    const json = render({ parcelRecommendation: recommendation });
    expect(json).toContain('shipment.parcelSize');
    expect(json).toContain('Small parcel');
    expect(json).toContain('Estimated from the listing');
  });

  it('never renders the band for the buyer view', () => {
    const json = render({ parcelRecommendation: recommendation, isSeller: false });
    expect(json).not.toContain('shipment.parcelSize');
  });
});