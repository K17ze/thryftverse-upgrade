import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../lib/accountScope';
import {
  consumeOfferAttempt, decodeOfferAttempt, offerAttemptKey, runOfferAttempt, type OfferAttemptResult, type OfferTerms,
} from '../../services/listingOfferAttempt';
import { appStorage, useMMKVString } from '../../storage/mmkv';

export function usePendingListingOffer(listingId: string, parentOfferId?: string, targetUserId?: string) {
  const scope = useSyncExternalStore(subscribeAccountScope, getAccountScope, getAccountScope);
  const target = useMemo(
    () => ({ listingId, parentOfferId, targetUserId }),
    [listingId, parentOfferId, targetUserId],
  );
  const key = scope.ownerId ? offerAttemptKey(scope.ownerId, target) : '';
  const [raw] = useMMKVString(appStorage, key);
  const pending = scope.ownerId ? decodeOfferAttempt(raw, scope.ownerId, target) : null;
  return { scope, target, key, pending };
}

export function useListingOfferAttempt(listingId: string, parentOfferId?: string, targetUserId?: string) {
  const { scope, target, key, pending } = usePendingListingOffer(listingId, parentOfferId, targetUserId);
  const [missingKey, setMissingKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const activeOperation = useRef<{ key: string; generation: number } | null>(null);
  const [working, setWorking] = useState<{ key: string; generation: number } | null>(null);
  const currentKey = useRef(key);
  currentKey.current = key;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const run = async (action: Parameters<typeof runOfferAttempt>[2]): Promise<OfferAttemptResult> => {
    if (activeOperation.current?.key === key && activeOperation.current.generation === scope.generation) {
      return { status: 'ignored' };
    }
    const operation = { key, generation: scope.generation };
    activeOperation.current = operation;
    setWorking(operation);
    setMissingKey(null);
    setFailedKey(null);
    try {
      const result = await runOfferAttempt(scope, target, action);
      if (!mounted.current || currentKey.current !== key || !isAccountScopeCurrent(scope)) {
        return { status: 'ignored' };
      }
      if (action.kind !== 'submit') {
        if (result.status === 'missing') setMissingKey(action.idempotencyKey);
        if (result.status === 'unconfirmed' || result.status === 'store_unavailable') {
          setFailedKey(action.idempotencyKey);
        }
      }
      return result;
    } finally {
      if (activeOperation.current === operation) {
        activeOperation.current = null;
        if (mounted.current) setWorking(null);
      }
    }
  };

  const mayRetry = pending != null && pending.idempotencyKey === missingKey;
  return {
    pending,
    mayRetry,
    checkFailed: pending != null && pending.idempotencyKey === failedKey,
    isWorking: working?.key === key && working.generation === scope.generation,
    submit: (terms: OfferTerms) => run({ kind: 'submit', terms }),
    acknowledge: (result: Extract<OfferAttemptResult, { status: 'confirmed' }>) => {
      if (mounted.current && currentKey.current === key) consumeOfferAttempt(scope, target, result.idempotencyKey);
    },
    check: () => pending ? run({ kind: 'check', idempotencyKey: pending.idempotencyKey }) : undefined,
    retry: () => pending && mayRetry ? run({ kind: 'retry', idempotencyKey: pending.idempotencyKey }) : undefined,
  };
}
