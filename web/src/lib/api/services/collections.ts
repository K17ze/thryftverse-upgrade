/**
 * Web collections service — mirrors frontend/src/services/collectionsApi.ts.
 * Server-authoritative boards: itemIds come back resolved from the backend.
 */

import { fetchJson } from '../http';

export interface ApiCollection {
  id: string;
  name: string;
  description: string | null;
  isPrivate: boolean;
  itemIds: string[];
  coverImageUrl?: string | null;
  itemCount?: number;
  /** Server archive stamp (migration 434 — the Pinterest archive_board
   *  grammar, mobile round 7). Non-null IS the archived state; the default
   *  list read excludes archived rows, `?archived=true` is the archive view,
   *  and the detail route still resolves an archived row by id. Null on every
   *  active collection. */
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ListCollectionsResponse {
  ok: boolean;
  collections: ApiCollection[];
}

interface GetCollectionResponse {
  ok: boolean;
  collection: ApiCollection;
}

/** GET /collections — the default list excludes archived rows; pass
 *  `{ archived: true }` for the archive view (most recently archived first).
 *  Archived rows never mix into the default list. */
export async function listCollections(
  opts?: { archived?: boolean },
  signal?: AbortSignal,
): Promise<ApiCollection[]> {
  const res = await fetchJson<ListCollectionsResponse>(
    opts?.archived ? '/collections?archived=true' : '/collections',
    undefined,
    { signal },
  );
  return res.collections;
}

export async function getCollection(
  collectionId: string,
  signal?: AbortSignal,
): Promise<ApiCollection | null> {
  const res = await fetchJson<GetCollectionResponse>(
    `/collections/${encodeURIComponent(collectionId)}`,
    undefined,
    { signal },
  );
  return res.ok ? res.collection : null;
}

export async function createCollection(input: {
  name: string;
  description?: string;
  isPrivate?: boolean;
}): Promise<ApiCollection> {
  const res = await fetchJson<{ ok: true; collection: ApiCollection }>('/collections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: input.name,
      description: input.description,
      isPrivate: input.isPrivate ?? false,
    }),
  });
  return res.collection;
}

/** PATCH /collections/:id — the wire acknowledges with {ok, collectionId}
 *  only (no updated row), so callers must let the invalidated list read
 *  own truth rather than expecting a collection payload back. */
export async function updateCollection(
  collectionId: string,
  patch: { name?: string; description?: string | null; isPrivate?: boolean; archived?: boolean },
): Promise<void> {
  await fetchJson<{ ok: true; collectionId: string }>(
    `/collections/${encodeURIComponent(collectionId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  );
}

export async function deleteCollection(collectionId: string): Promise<void> {
  await fetchJson(`/collections/${encodeURIComponent(collectionId)}`, { method: 'DELETE' });
}

export async function addToCollection(collectionId: string, listingId: string): Promise<void> {
  await fetchJson(`/collections/${encodeURIComponent(collectionId)}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ listingId }),
  });
}

export async function removeFromCollection(collectionId: string, listingId: string): Promise<void> {
  await fetchJson(
    `/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(listingId)}`,
    { method: 'DELETE' },
  );
}

/** POST /collections/:id/items/reorder — persists the full effective item
 *  order (server rewrites sort_order transactionally). A 409 means the
 *  stored membership drifted from the submitted list; refetch the
 *  collection before retrying. */
export async function reorderCollectionItems(
  collectionId: string,
  orderedListingIds: string[],
): Promise<void> {
  await fetchJson<{ ok: true; collectionId: string }>(
    `/collections/${encodeURIComponent(collectionId)}/items/reorder`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedListingIds }),
    },
    { maxRetries: 0 },
  );
}
