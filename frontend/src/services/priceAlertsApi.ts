import { fetchJson } from '../lib/apiClient';
import type { QueuedRequest } from '../lib/offlineQueue';
import { useOfflineQueue } from '../lib/offlineQueue';

/** True while an account-owned price-alert mutation can still replay later. */
export function isQueuedPriceAlertWrite(
  request: Pick<QueuedRequest, 'ownerId' | 'url' | 'options'>,
  listingId: string,
  ownerId: string | undefined,
): boolean {
  if (!ownerId || request.ownerId !== ownerId) return false;
  const pathname = request.url.split(/[?#]/, 1)[0];
  const method = (request.options.method ?? 'GET').toUpperCase();
  if (!pathname.endsWith('/price-alerts') || (method !== 'POST' && method !== 'DELETE')) return false;
  try {
    const body = typeof request.options.body === 'string'
      ? JSON.parse(request.options.body) as { listingId?: unknown }
      : null;
    return body?.listingId === listingId;
  } catch {
    return false;
  }
}

export interface PriceAlertPendingWriteState {
  queued: boolean;
  deadLetter: boolean;
}

export function usePriceAlertPendingWriteState(listingId: string | undefined, ownerId: string | undefined): PriceAlertPendingWriteState {
  const queued = useOfflineQueue((state) => Boolean(listingId && ownerId
    && state.queue.some((request) => isQueuedPriceAlertWrite(request, listingId, ownerId))));
  const deadLetter = useOfflineQueue((state) => Boolean(listingId && ownerId
    && state.deadLetterQueue.some((request) => isQueuedPriceAlertWrite(request, listingId, ownerId))));
  return { queued, deadLetter };
}

export function getPriceAlertPendingWriteState(listingId: string, ownerId: string | undefined): PriceAlertPendingWriteState {
  const state = useOfflineQueue.getState();
  return {
    queued: state.queue.some((request) => isQueuedPriceAlertWrite(request, listingId, ownerId)),
    deadLetter: state.deadLetterQueue.some((request) => isQueuedPriceAlertWrite(request, listingId, ownerId)),
  };
}

interface PriceAlertResponse {
  ok: true;
  alertId: string;
  enabled: boolean;
}

interface PriceAlertStatusResponse {
  ok: true;
  enabled: boolean;
}

/**
 * Enable a price-drop alert for a listing.
 * The backend will push a notification when the listing's price drops.
 */
export async function enablePriceAlert(listingId: string): Promise<string> {
  const res = await fetchJson<PriceAlertResponse>('/price-alerts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ listingId }),
  });
  return res.alertId;
}

/**
 * Disable a price-drop alert for a listing.
 */
export async function disablePriceAlert(listingId: string): Promise<void> {
  await fetchJson<PriceAlertResponse>('/price-alerts', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ listingId }),
  });
}

/**
 * Check whether a price-drop alert is currently enabled for a listing.
 */
export async function getPriceAlertStatus(listingId: string): Promise<boolean> {
  const res = await fetchJson<PriceAlertStatusResponse>(`/price-alerts/${encodeURIComponent(listingId)}`);
  return res.enabled;
}
