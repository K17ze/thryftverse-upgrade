'use client';

/**
 * CarrierFailureBanner — the carrier reported a failed delivery or is
 * returning the parcel. Money is still in flight, so the banner carries a
 * danger tone and a pointer to the resolution path, mirroring the mobile
 * handling of 'delivery failed' / 'returned'.
 */

import { Notice } from '@/components/ui/Notice';
import { normaliseOrderStatus } from './orderCapabilities';

interface Props {
  status: string;
  isBuyer: boolean;
}

export function CarrierFailureBanner({ status, isBuyer }: Props) {
  const key = normaliseOrderStatus(status);

  const title = key === 'returned' ? 'Parcel returned' : 'Delivery failed';
  const body =
    key === 'returned'
      ? isBuyer
        ? 'The carrier returned your parcel to the seller. Report it if you still want the item or a refund.'
        : 'The parcel is on its way back to you.'
      : isBuyer
        ? 'The carrier could not deliver your parcel. Your money is still held — report the issue and we will help.'
        : 'The carrier reported a failed delivery. The tracking trail below is the evidence the dispute needs.';

  return (
    <Notice tone="danger" icon="alert" title={title}>
      <p className="mt-0.5 text-caption text-text-secondary">{body}</p>
    </Notice>
  );
}
