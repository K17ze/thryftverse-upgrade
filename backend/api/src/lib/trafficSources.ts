/**
 * Traffic-source vocabulary for listing-view attribution (migration 407).
 *
 * The allow-list is shared by the write path (POST /listings/:listingId/view
 * sanitises the client-declared value) and the read path
 * (GET /sellers/:sellerId/analytics groups per-source totals by it), so a
 * value can never be accepted on one side and unreadable on the other.
 *
 * Sanitisation is deliberately lenient at the edge: an unrecognised value
 * resolves to NULL — the honest "origin unknown" — never a rejected write.
 * An analytics column must not fail the viewing flow, and NULL is the state
 * historical rows (and clients predating capture) keep.
 */
export const TRAFFIC_SOURCES = [
  'search',
  'browse',
  'recommendations',
  'promotion',
  'direct',
  'deep_link',
] as const;

export type TrafficSource = (typeof TRAFFIC_SOURCES)[number];

const TRAFFIC_SOURCE_SET: ReadonlySet<string> = new Set(TRAFFIC_SOURCES);

/** True when `value` is a member of the allow-list. */
export function isTrafficSource(value: unknown): value is TrafficSource {
  return typeof value === 'string' && TRAFFIC_SOURCE_SET.has(value);
}

/**
 * Resolve a client-supplied source to an allow-list member, or NULL when it
 * is absent or unrecognised. Never throws, never rejects the write.
 */
export function sanitizeTrafficSource(value: unknown): TrafficSource | null {
  return isTrafficSource(value) ? value : null;
}
