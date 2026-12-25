'use client';

/**
 * /seller-hub/coupons — the seller's discount-code desk (eBay
 * seller-marketing coupon family, OBSERVED via REA). The page is a thin
 * shell over CouponsManager; the seller-hub nav reaches it from the
 * listings header.
 */

import { CouponsManager } from '@/components/seller/CouponsManager';

export default function SellerCouponsPage() {
  return <CouponsManager />;
}