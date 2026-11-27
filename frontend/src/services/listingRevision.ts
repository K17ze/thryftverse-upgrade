import { isAccountScopeCurrent, type AccountScope } from '../lib/accountScope';
import { ApiRequestError, fetchJson, isRecord } from '../lib/apiClient';
import { appStorage } from '../storage/mmkv';
import { createStableId } from '../utils/createStableId';
import type { ListingImageInput, ListingPatchInput } from './listingsApi';

export interface ListingRevisionInput {
  changes: Omit<ListingPatchInput, 'expectedUpdatedAt' | 'imageUrl' | 'coverFinalizationId'> & { expectedUpdatedAt: string };
  attachments: Omit<ListingImageInput, 'listingId'>[];
  legacyCoverId?: string;
}

interface PendingRevision {
  version: 1;
  ownerId: string;
  listingId: string;
  request: ListingRevisionInput & { revisionId: string };
}

export interface ListingRevisionReceipt {
  ok: true;
  listingId: string;
  revisionId: string;
  status: string;
  updatedAt: string;
}

export type ListingRevisionResult =
  | { status: 'confirmed'; receipt: ListingRevisionReceipt; publishing: boolean }
  | { status: 'rejected'; error: unknown }
  | { status: 'missing' | 'unconfirmed' | 'ignored' | 'storage_error' };

export function listingRevisionKey(ownerId: string, listingId: string): string {
  return `listing-revision:v1:${encodeURIComponent(ownerId)}:${encodeURIComponent(listingId)}`;
}

export function decodePendingRevision(raw: string | undefined, ownerId: string, listingId: string): PendingRevision | null {
  if (!raw) return null;
  try {
    const entry: unknown = JSON.parse(raw);
    if (!isRecord(entry) || entry.version !== 1 || entry.ownerId !== ownerId || entry.listingId !== listingId
      || !isRecord(entry.request) || typeof entry.request.revisionId !== 'string'
      || !isRecord(entry.request.changes) || typeof entry.request.changes.expectedUpdatedAt !== 'string'
      || !Array.isArray(entry.request.attachments)) return null;
    return entry as unknown as PendingRevision;
  } catch {
    return null;
  }
}

export function consumeListingRevision(scope: AccountScope, listingId: string, revisionId: string): void {
  if (!scope.ownerId || !isAccountScopeCurrent(scope)) return;
  const key = listingRevisionKey(scope.ownerId, listingId);
  try {
    if (decodePendingRevision(appStorage.getString(key), scope.ownerId, listingId)?.request.revisionId === revisionId) {
      appStorage.remove(key);
    }
  } catch {
    // A retained receipt can be checked again if local cleanup failed.
  }
}

const active = new Set<string>();

export async function runListingRevision(
  scope: AccountScope,
  listingId: string,
  action: { kind: 'submit'; input: ListingRevisionInput } | { kind: 'check' | 'retry'; revisionId: string },
): Promise<ListingRevisionResult> {
  const ownerId = scope.ownerId;
  if (!ownerId || !listingId || !isAccountScopeCurrent(scope)) return { status: 'ignored' };
  const key = listingRevisionKey(ownerId, listingId);
  if (active.has(key)) return { status: 'ignored' };
  active.add(key);
  try {
    const raw = appStorage.getString(key);
    let pending = decodePendingRevision(raw, ownerId, listingId);
    if (raw && !pending) return { status: 'storage_error' };
    if (action.kind === 'submit') {
      if (pending) return { status: 'unconfirmed' };
      pending = {
        version: 1,
        ownerId,
        listingId,
        request: { ...action.input, revisionId: createStableId('edit') },
      };
      appStorage.set(key, JSON.stringify(pending));
    } else if (pending?.request.revisionId !== action.revisionId) {
      return { status: 'ignored' };
    }
    if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };

    const { request } = pending;
    const route = `/listings/${encodeURIComponent(listingId)}/revisions`;
    try {
      const receipt = action.kind === 'check'
        ? await fetchJson<ListingRevisionReceipt>(`${route}/${encodeURIComponent(request.revisionId)}`, undefined, { accountScope: scope, skipDedup: true })
        : await fetchJson<ListingRevisionReceipt>(route, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(request),
          }, { accountScope: scope, immediateWrite: true });
      if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
      if (receipt?.ok !== true || receipt.listingId !== listingId || receipt.revisionId !== request.revisionId
        || !receipt.status || !Number.isFinite(Date.parse(receipt.updatedAt))) return { status: 'unconfirmed' };
      return { status: 'confirmed', receipt, publishing: request.changes.status === 'active' };
    } catch (error) {
      if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
      const response = error instanceof ApiRequestError ? error : undefined;
      const details = isRecord(response?.details) ? response.details : undefined;
      if (action.kind === 'check') {
        // An absent receipt can race a commit. It only enables exact replay.
        return { status: response?.status === 404 && details?.code === 'LISTING_REVISION_NOT_FOUND' ? 'missing' : 'unconfirmed' };
      }
      const code = details?.code;
      const status = response?.status;
      const rejectedBeforeCommit = details?.status === 'not_sent'
        || (status != null && status >= 400 && status < 500 && status !== 408 && code !== 'LISTING_REVISION_MISMATCH');
      const staleReplay = action.kind === 'retry' && code === 'LISTING_STALE';
      if ((action.kind === 'submit' && rejectedBeforeCommit) || staleReplay) {
        consumeListingRevision(scope, listingId, request.revisionId);
        return { status: 'rejected', error };
      }
      return { status: 'unconfirmed' };
    }
  } catch {
    return { status: 'storage_error' };
  } finally {
    active.delete(key);
  }
}
