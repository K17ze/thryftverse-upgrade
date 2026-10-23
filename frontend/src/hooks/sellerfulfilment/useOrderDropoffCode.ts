import { useCallback, useEffect, useRef, useState } from 'react';
import { getOrderDropoffCode } from '../../services/commerceApi';
import { parseApiError } from '../../lib/apiClient';
import type { DropoffCodeState } from '../../components/sellerfulfilment/DropoffCode';

/**
 * Loads the seller's drop-off code once a label exists. Keyed on the label
 * URL so a regenerated label re-fetches; a stale response from an earlier
 * label never overwrites a newer one.
 */
export function useOrderDropoffCode(orderId: string, labelUrl: string | null) {
  const [state, setState] = useState<DropoffCodeState | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(() => {
    if (!labelUrl) {
      setState(null);
      return;
    }
    const request = ++requestRef.current;
    setState({ status: 'loading' });
    getOrderDropoffCode(orderId)
      .then((code) => {
        if (request === requestRef.current) setState({ status: 'ready', code });
      })
      .catch((error: unknown) => {
        if (request === requestRef.current) setState({ status: 'error', message: parseApiError(error).message });
      });
  }, [orderId, labelUrl]);

  useEffect(() => {
    load();
    return () => { requestRef.current++; };
  }, [load]);

  return { state, retry: load };
}
