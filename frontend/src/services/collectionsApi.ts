import { fetchJson } from '../lib/apiClient';

export interface Collection {
  id: string;
  name: string;
  description: string | null;
  isPrivate: boolean;
  /** Migration 434 (Pinterest archive_board grammar, OBSERVED via REA) — the
   *  server's archive stamp. Absent/null = active. The default list excludes
   *  archived rows; `listCollections({ archived: true })` is the archive view. */
  archivedAt?: string | null;
  itemIds: string[];
  /** Persisted listing stills, independent of the currently loaded feed. */
  coverImages?: string[];
  createdAt: string;
  updatedAt: string;
}

interface CreateCollectionResponse {
  ok: true;
  collection: Collection;
}

interface ListCollectionsResponse {
  ok: true;
  collections: Collection[];
}

interface GetCollectionResponse {
  ok: true;
  collection: Collection;
}

export async function createCollection(
  name: string,
  description?: string,
  isPrivate?: boolean
): Promise<Collection> {
  const res = await fetchJson<CreateCollectionResponse>('/collections', {
    method: 'POST',
    body: JSON.stringify({ name, description, isPrivate: isPrivate ?? false }),
  });
  return res.collection;
}

export async function listCollections(
  options?: { archived?: boolean }
): Promise<Collection[]> {
  // Migration 434 — the default list is the active collections; the archive
  // view is an explicit query so the two never mix in one grid.
  const query = options?.archived ? '?archived=true' : '';
  const res = await fetchJson<ListCollectionsResponse>(`/collections${query}`);
  return res.collections;
}

export async function getCollection(collectionId: string): Promise<Collection> {
  const res = await fetchJson<GetCollectionResponse>(`/collections/${collectionId}`);
  return res.collection;
}

export async function addListingToCollection(collectionId: string, listingId: string): Promise<void> {
  await fetchJson<{ ok: true }>(`/collections/${collectionId}/items`, {
    method: 'POST',
    body: JSON.stringify({ listingId }),
  });
}

export async function removeListingFromCollection(collectionId: string, listingId: string): Promise<void> {
  await fetchJson<{ ok: true }>(`/collections/${collectionId}/items/${listingId}`, {
    method: 'DELETE',
  });
}

export async function reorderCollectionItems(collectionId: string, orderedListingIds: string[]): Promise<Collection> {
  await fetchJson<{ok:true}>(`/collections/${encodeURIComponent(collectionId)}/items/reorder`, {
    method:'POST', body:JSON.stringify({orderedListingIds}),
  });
  return getCollection(collectionId);
}

export async function updateCollection(
  collectionId: string,
  fields: { name?: string; description?: string | null; isPrivate?: boolean; archived?: boolean }
): Promise<{ ok: true; collectionId: string }> {
  return fetchJson<{ ok: true; collectionId: string }>(`/collections/${collectionId}`, {
    method: 'PATCH',
    body: JSON.stringify(fields),
  });
}

export async function deleteCollectionOnApi(collectionId: string): Promise<{ ok: true; collectionId: string }> {
  return fetchJson<{ ok: true; collectionId: string }>(`/collections/${collectionId}`, {
    method: 'DELETE',
  });
}
