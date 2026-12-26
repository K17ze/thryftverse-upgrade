import { useCallback, useEffect, useRef, useState } from 'react';
import { getParcelRecommendation, type ParcelRecommendation } from '../../services/commerceApi';

export interface UseParcelRecommendationResult {
  /** The seller-gated parcel-size estimate for this order. `null` is a verdict
   *  — the read has not resolved, or the order carries no listing data to
   *  derive from. Never a stub band. */
  recommendation: ParcelRecommendation | null;
};

/**
 * Fetches the seller-gated parcel-size recommendation for an order (D5 —
 * Depop shipping parity: `parcelSizeRecsEnabled + showRecommendedParcel`).
 *
 * Same discipline as useOrderSaleReceipt: a null verdict (non-seller read,
 * missing order) and a transient failure both resolve to null and the row
 * stays hidden — the shipment section never degrades because this read
 * failed, and a failed refresh keeps the last resolved recommendation.
 */
export function useParcelRecommendation(
  orderId: string | undefined,
  enabled: boolean,
): UseParcelRecommendationResult {
  const [recommendation, setRecommendation] = useState<ParcelRecommendation | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!orderId || !enabled) {
      setRecommendation(null);
      return;
    }
    try {
      const result = await getParcelRecommendation(orderId);
      if (!isMountedRef.current) return;
      setRecommendation(result);
    } catch {
      // A failed read must not degrade the order surface — keep whatever
      // recommendation was last resolved; the shipment rows still render.
    }
  }, [orderId, enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { recommendation };
}