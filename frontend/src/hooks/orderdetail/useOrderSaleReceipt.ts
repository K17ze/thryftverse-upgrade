import { useCallback, useEffect, useRef, useState } from 'react';
import { getOrderSaleReceipt, type OrderSaleReceipt } from '../../services/commerceApi';

export interface UseOrderSaleReceiptResult {
  /** The live-sale receipt for this order. `null` is a verdict — the order
   *  was not a live sale, or the read hasn't resolved. Never a stub. */
  receipt: OrderSaleReceipt | null;
  /** True only for the first load — subsequent refreshes are silent. */
  isLoading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Fetches the party-gated sale receipt for an order (W28-A —
 * GET /orders/:id/sale-receipt). A null receipt (non-live order) and a
 * non-party read (403/404) both resolve to `null`; transient failures keep
 * the last known receipt so a flaky refresh doesn't blank the section.
 */
export function useOrderSaleReceipt(orderId: string | undefined): UseOrderSaleReceiptResult {
  const [receipt, setReceipt] = useState<OrderSaleReceipt | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!orderId) {
      setIsLoading(false);
      return;
    }
    try {
      const result = await getOrderSaleReceipt(orderId);
      if (!isMountedRef.current) return;
      setReceipt(result);
    } catch {
      // A failed read must not degrade the order surface — keep whatever
      // receipt was last resolved; the durable order fields still render.
    } finally {
      if (isMountedRef.current) setIsLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { receipt, isLoading, refresh };
}
