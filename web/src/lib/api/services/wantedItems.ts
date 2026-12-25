import { fetchJson } from '../http';
import { DATA_MODE } from '../client';

/**
 * "In Search Of" — Vinted-style demand capture (migration 421).
 *
 * The public browse is anonymous by design: a demand board, never a social
 * feed, so no buyer identity is ever projected. Writes are the caller's own.
 * The seller match (`matches-for-me`) pairs open requests against the caller's
 * active listings on STRUCTURED hints only (category/brand/size) — an exact,
 * explainable signal; a query-only request states no match rather than a fuzzy
 * guess. Reads fail closed to `null` so the surface can show an honest empty
 * state rather than fabricated demand.
 */
export interface WantedItem {
  id: string;
  query: string;
  category: string | null;
  size: string | null;
  brand: string | null;
  maxPriceGbp: number | null;
  status: 'open' | 'fulfilled' | 'withdrawn';
  createdAt: string;
  /** How many sellers have answered this request — present on the buyer's
   *  own-requests read only (the public board never projects it). */
  offerCount?: number;
}

export interface WantedMatch extends WantedItem {
  /** The caller's own active listings that satisfy the request's hints. */
  matchedListings: Array<{ listingId: string; title: string; brand: string | null }>;
  /** The caller already answered this request — drives the durable "Sent" state. */
  replied: boolean;
}

export interface WantedResponse {
  wantedItemId: string;
  query: string;
  /** Current status of the request being answered (open | fulfilled | withdrawn). */
  requestStatus: 'open' | 'fulfilled' | 'withdrawn';
  listingId: string;
  listingTitle: string | null;
  createdAt: string;
}

export interface WantedOffer {
  listingId: string;
  title: string;
  priceGbp: number;
  imageUrl: string | null;
  sellerUsername: string;
  createdAt: string;
}

export interface CreateWantedItemInput {
  query: string;
  category?: string;
  size?: string;
  brand?: string;
  maxPriceGbp?: number;
}

export async function fetchWantedItems(opts?: {
  cursor?: string | null;
  category?: string;
  limit?: number;
  signal?: AbortSignal;
}): Promise<{ items: WantedItem[]; nextCursor: string | null } | null> {
  if (DATA_MODE !== 'live') return null;
  try {
    const params = new URLSearchParams();
    if (opts?.cursor) params.set('cursor', opts.cursor);
    if (opts?.category) params.set('category', opts.category);
    if (opts?.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    const payload = await fetchJson<{
      ok: boolean;
      items: WantedItem[];
      nextCursor: string | null;
    }>(`/wanted-items${qs ? `?${qs}` : ''}`, undefined, { signal: opts?.signal });
    if (!payload?.ok) return null;
    return { items: payload.items ?? [], nextCursor: payload.nextCursor ?? null };
  } catch {
    return null;
  }
}

/** Throws on failure — the composer needs the error to show an honest inline
 *  message, and a post is a deliberate write the buyer must see the result of. */
export async function createWantedItem(input: CreateWantedItemInput): Promise<WantedItem> {
  const payload = await fetchJson<{
    ok: boolean;
    item?: WantedItem;
    error?: string;
  }>('/wanted-items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!payload?.ok || !payload.item) {
    throw new Error(payload?.error ?? 'Could not post your request. Try again.');
  }
  return payload.item;
}

export async function fetchMyWantedItems(signal?: AbortSignal): Promise<WantedItem[] | null> {
  if (DATA_MODE !== 'live') return null;
  try {
    const payload = await fetchJson<{ ok: boolean; items: WantedItem[] }>(
      '/wanted-items/mine',
      undefined,
      { signal },
    );
    if (!payload?.ok) return null;
    return payload.items ?? [];
  } catch {
    return null;
  }
}

export async function withdrawWantedItem(id: string): Promise<boolean> {
  const payload = await fetchJson<{ ok: boolean }>(
    `/wanted-items/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  return payload?.ok === true;
}

export async function fetchWantedMatches(signal?: AbortSignal): Promise<WantedMatch[] | null> {
  if (DATA_MODE !== 'live') return null;
  try {
    const payload = await fetchJson<{ ok: boolean; matches: WantedMatch[] }>(
      '/wanted-items/matches-for-me',
      undefined,
      { signal },
    );
    if (!payload?.ok) return null;
    return payload.matches ?? [];
  } catch {
    return null;
  }
}

/** A seller answers a request with one of their active listings. The buyer is
 *  notified (wanted_item_response). Throws on failure so the caller can show an
 *  honest inline error — a reply is a deliberate write the seller must see the
 *  result of. */
export async function replyToWantedItem(wantedItemId: string, listingId: string): Promise<void> {
  const payload = await fetchJson<{ ok: boolean; error?: string }>(
    `/wanted-items/${encodeURIComponent(wantedItemId)}/responses`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listingId }),
    },
  );
  if (!payload?.ok) {
    throw new Error(payload?.error ?? 'Could not send your reply. Try again.');
  }
}

/** The seller's durable "My replies" — every request they have answered, with
 *  the listing they offered. Backed by wanted_item_responses (migration 422). */
/** The buyer closes the loop: mark a request fulfilled (found it) or reopen
 *  it. Buyer-gated server-side; open <-> fulfilled only (withdrawn is
 *  terminal). False means the write did not land — shown honestly. */
export async function setWantedItemStatus(id: string, status: 'open' | 'fulfilled'): Promise<boolean> {
  const payload = await fetchJson<{ ok: boolean }>(
    `/wanted-items/${encodeURIComponent(id)}/status`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    },
  );
  return payload?.ok === true;
}

/** The buyer's offer inbox for ONE request — every answer, with the offered
 *  listing + the seller's username. Buyer-gated server-side (404 otherwise);
 *  null means unavailable, shown as an honest empty/error state. */
export async function fetchWantedOffers(wantedItemId: string, signal?: AbortSignal): Promise<WantedOffer[] | null> {
  if (DATA_MODE !== 'live') return null;
  try {
    const payload = await fetchJson<{ ok: boolean; offers: WantedOffer[] }>(
      `/wanted-items/${encodeURIComponent(wantedItemId)}/responses`,
      undefined,
      { signal },
    );
    if (!payload?.ok) return null;
    return payload.offers ?? [];
  } catch {
    return null;
  }
}

export async function fetchMyWantedResponses(signal?: AbortSignal): Promise<WantedResponse[] | null> {
  if (DATA_MODE !== 'live') return null;
  try {
    const payload = await fetchJson<{ ok: boolean; responses: WantedResponse[] }>(
      '/wanted-items/my-responses',
      undefined,
      { signal },
    );
    if (!payload?.ok) return null;
    return payload.responses ?? [];
  } catch {
    return null;
  }
}