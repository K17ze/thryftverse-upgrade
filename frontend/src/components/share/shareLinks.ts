/**
 * shareLinks — Canonical outbound share URLs for Thryftverse.
 *
 * Single source of truth for the share-link formats that ship in the app,
 * so every share surface renders and copies the same URL:
 *
 *   - Listing:   `https://thryftverse.com/item/{id}`       (ShareSheet, ItemDetail)
 *   - Shop:      `https://thryftverse.com/@{username}`     (SharePassportModal)
 *   - Moodboard: `https://thryftverse.com/moodboard/{id}`  (ShareSheet, board editor)
 *
 * These are the web-canonical forms (Depop parity: `depop.com/{user}`).
 * Do NOT introduce a new scheme here — the app-scheme/universal-link
 * prefixes live in `src/navigation/linking.ts` and resolve these same hosts.
 */

export const SHARE_WEB_BASE = 'https://thryftverse.com';
export const SHARE_WEB_HOST = 'thryftverse.com';

/** Canonical public URL for a listing. */
export function buildListingShareUrl(listingId: string): string {
  return `${SHARE_WEB_BASE}/item/${encodeURIComponent(listingId)}`;
}

/**
 * Canonical public URL for a moodboard — the web route
 * `web/src/app/moodboard/[id]`. Public boards only: the backend folds a
 * private board to 404 for anonymous reads, so a shared private link is a
 * dead link (the board editor offers share solely on public boards).
 */
export function buildMoodboardShareUrl(moodboardId: string): string {
  return `${SHARE_WEB_BASE}/moodboard/${encodeURIComponent(moodboardId)}`;
}

/** Canonical public URL for a shop/profile (`depop.com/{user}` parity). */
export function buildShopShareUrl(username: string): string {
  return `${SHARE_WEB_BASE}/@${encodeURIComponent(username)}`;
}

/**
 * Compact display form of a share URL — strips the protocol so a card or
 * sheet footer can render `thryftverse.com/@seller` instead of the full
 * `https://` prefix. Host-only when the path adds no identity value.
 */
export function displayShareUrl(url: string): string {
  return url.replace(/^https?:\/\//, '');
}
