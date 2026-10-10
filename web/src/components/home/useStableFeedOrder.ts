'use client';

import { useLayoutEffect, useMemo, useState } from 'react';

export function reconcileFeedOrder<T extends { id: string }>(
  previousIds: readonly string[],
  incoming: readonly T[],
): { ids: string[]; units: T[] } {
  const byId = new Map<string, T>();
  for (const unit of incoming) {
    if (!byId.has(unit.id)) byId.set(unit.id, unit);
  }
  const ids = [...new Set([...previousIds, ...byId.keys()])];
  const units: T[] = [];
  for (const id of ids) {
    const unit = byId.get(id);
    if (unit) units.push(unit);
  }
  return { ids, units };
}

const EMPTY_IDS: readonly string[] = [];

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

export function useStableFeedOrder<T extends { id: string }>(
  incoming: readonly T[],
  scopeKey: string,
  enabled: boolean,
): readonly T[] {
  const [committed, setCommitted] = useState<{ scope: string; ids: readonly string[] }>(
    () => ({ scope: scopeKey, ids: EMPTY_IDS }),
  );
  const previousIds = committed.scope === scopeKey ? committed.ids : EMPTY_IDS;
  const reconciled = useMemo(
    () => reconcileFeedOrder(previousIds, incoming),
    [previousIds, incoming],
  );
  useLayoutEffect(() => {
    if (!enabled) return;
    setCommitted((current) => {
      if (current.scope === scopeKey && sameIds(current.ids, reconciled.ids)) {
        return current;
      }
      return { scope: scopeKey, ids: reconciled.ids };
    });
  }, [enabled, scopeKey, reconciled.ids]);
  return enabled ? reconciled.units : incoming;
}
