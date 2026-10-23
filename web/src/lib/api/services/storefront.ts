/**
 * Storefront service — port of the mobile storefrontApi
 * (frontend/src/services/storefrontApi.ts). Owner-scoped reads/writes on
 * /storefronts/me plus the public published projection; the seller-hub
 * editor and the /u/[username] shop rail share this contract.
 *
 * All routes verified against backend/api/src/routes/storefronts.ts.
 */

import { ApiRequestError, fetchJson, isRecord } from '../http';

// ── Contract types — mirror the backend response shapes exactly ───────

export type StorefrontStatus = 'draft' | 'published' | 'paused';

export type StorefrontSectionKind =
  | 'featured_listings'
  | 'collection'
  | 'new_arrivals'
  | 'editorial_media'
  | 'creator_work';

export interface StorefrontSectionInput {
  kind: StorefrontSectionKind;
  title: string;
  itemLimit?: number;
  collectionRef?: string;
  mediaAssetRef?: string;
  linkUrl?: string;
  linkLabel?: string;
  sortOrder: number;
}

export interface StorefrontSectionResponse {
  id: string;
  kind: StorefrontSectionKind;
  title: string;
  itemLimit: number | null;
  collectionRef: string | null;
  mediaAssetRef: string | null;
  linkUrl: string | null;
  linkLabel: string | null;
  sortOrder: number;
}

export interface StorefrontPolicies {
  shipping: string | null;
  returns: string | null;
  additional: string | null;
}

/** Immutable seller-authored text captured by the shipping-quote/order
 *  service — mirrors storefrontApi.ts SellerPolicySnapshot. Quote-time
 *  wording survives later storefront edits. */
export interface SellerPolicySnapshot {
  storefrontId: string;
  revision: number;
  capturedAt: string;
  policies: StorefrontPolicies;
}

export interface StorefrontResponse {
  /** Null when the seller has no storefront row yet — GET /storefronts/me
   *  returns a default draft shell instead of 404. */
  id: string | null;
  sellerId: string;
  status: StorefrontStatus;
  revision: number;
  announcement: string | null;
  policies: StorefrontPolicies;
  coverAssetId: string | null;
  logoAssetId: string | null;
  sections: StorefrontSectionResponse[];
  publishedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface StorefrontOwnerResponse extends StorefrontResponse {
  /** Owner-only persisted order, including draft and paused storefronts. */
  featuredListingIds: string[];
}

export interface StorefrontFeaturedListing {
  id: string;
  title: string;
  priceGbpMinor: number;
  imageUrl: string | null;
  status: string;
}

export interface StorefrontUpdateInput {
  announcement?: string | null;
  /** Replaces the whole policies bag — send all keys, null clears a field. */
  policies?: StorefrontPolicies;
  coverAssetId?: string | null;
  logoAssetId?: string | null;
  sections?: StorefrontSectionInput[];
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// ── API functions ─────────────────────────────────────────────────────

/** GET /storefronts/me — the owner's own storefront, any status. */
export async function fetchMyStorefront(
  signal?: AbortSignal,
): Promise<StorefrontOwnerResponse> {
  const res = await fetchJson<{ ok: true; storefront: StorefrontResponse; featuredListingIds: unknown }>(
    '/storefronts/me',
    undefined,
    { signal },
  );
  if (!Array.isArray(res.featuredListingIds) ||
    !res.featuredListingIds.every((id) => typeof id === 'string' && id.trim()) ||
    new Set(res.featuredListingIds).size !== res.featuredListingIds.length) {
    throw new Error('Saved featured items could not be read. Refresh after the storefront API is updated.');
  }
  return { ...res.storefront, featuredListingIds: res.featuredListingIds };
}

/** GET /storefronts/:sellerId — the published storefront (404s on
 *  draft/paused — owner reads go through fetchMyStorefront). */
export async function fetchPublicStorefront(
  sellerId: string,
  signal?: AbortSignal,
): Promise<{ storefront: StorefrontResponse; featuredListings: StorefrontFeaturedListing[] }> {
  const res = await fetchJson<{
    ok: true;
    storefront: StorefrontResponse;
    featuredListings: unknown;
  }>(`/storefronts/${encodeURIComponent(sellerId)}`, undefined, { signal });
  if (!Array.isArray(res.featuredListings)) {
    throw new Error('The shop returned an invalid featured-items response. Try again.');
  }
  return {
    storefront: res.storefront,
    featuredListings: res.featuredListings.map((row) => {
      if (!isRecord(row) || typeof row.id !== 'string' || !row.id.trim() ||
        typeof row.title !== 'string' || !row.title.trim() ||
        typeof row.priceGbpMinor !== 'number' || !Number.isSafeInteger(row.priceGbpMinor) || row.priceGbpMinor < 0 ||
        typeof row.status !== 'string' || !row.status.trim() ||
        !(row.imageUrl === null || typeof row.imageUrl === 'string')) {
        throw new Error('A featured item returned incomplete details. Try again.');
      }
      return { id: row.id, title: row.title, priceGbpMinor: row.priceGbpMinor,
        imageUrl: row.imageUrl, status: row.status };
    }),
  };
}

/** PUT /storefronts/me — update the draft storefront (owner only).
 *  Pass If-Match for optimistic locking; a stale revision 409s with
 *  STALE_REVISION so the editor can reload rather than clobber. */
export async function updateMyStorefront(
  input: StorefrontUpdateInput,
  options?: { ifMatchRevision?: number },
): Promise<StorefrontResponse> {
  const headers: Record<string, string> = { ...JSON_HEADERS };
  if (options?.ifMatchRevision !== undefined) {
    headers['If-Match'] = String(options.ifMatchRevision);
  }
  const res = await fetchJson<{ ok: true; storefront: StorefrontResponse }>(
    '/storefronts/me',
    { method: 'PUT', headers, body: JSON.stringify(input) },
  );
  return res.storefront;
}

/** POST /storefronts/me/publish — publish the draft. Requires If-Match;
 *  the backend rejects an empty storefront (422 EMPTY_STOREFRONT — at
 *  least one section or featured listing is required). */
export async function publishMyStorefront(
  ifMatchRevision: number,
): Promise<StorefrontResponse> {
  const res = await fetchJson<{ ok: true; storefront: StorefrontResponse }>(
    '/storefronts/me/publish',
    { method: 'POST', headers: { 'If-Match': String(ifMatchRevision) } },
  );
  return res.storefront;
}

/** POST /storefronts/me/pause — pause a published storefront (409
 *  NOT_PUBLISHED when it isn't live). */
export async function pauseMyStorefront(): Promise<StorefrontResponse> {
  const res = await fetchJson<{ ok: true; storefront: StorefrontResponse }>(
    '/storefronts/me/pause',
    { method: 'POST' },
  );
  return res.storefront;
}

/** POST /storefronts/me/rollback — take a published storefront back to
 *  draft so it can be re-edited (409 NOT_PUBLISHED otherwise). */
export async function rollbackMyStorefront(
  toRevision?: number,
): Promise<StorefrontResponse> {
  const res = await fetchJson<{ ok: true; storefront: StorefrontResponse }>(
    '/storefronts/me/rollback',
    {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(toRevision !== undefined ? { toRevision } : {}),
    },
  );
  return res.storefront;
}

/** PUT /storefronts/me/featured-listings — replace the pinned rail order.
 *  Validates ownership; rejects removed listings; caps at 8 (422
 *  TOO_MANY_FEATURED / LISTING_NOT_OWNED / LISTING_REMOVED). */
export async function setFeaturedListings(
  listingIds: string[],
): Promise<{ featuredListingIds: string[] }> {
  const res = await fetchJson<{ ok: true; featuredListingIds: string[] }>(
    '/storefronts/me/featured-listings',
    {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ listingIds }),
    },
  );
  const expected = [...new Set(listingIds)];
  if (!Array.isArray(res.featuredListingIds) ||
    res.featuredListingIds.length !== expected.length ||
    res.featuredListingIds.some((id, index) => id !== expected[index])) {
    throw new ApiRequestError('The featured-items save result could not be confirmed. Check the saved result before retrying.',
      undefined, { code: 'WRITE_RESULT_UNKNOWN' });
  }
  return { featuredListingIds: res.featuredListingIds };
}
