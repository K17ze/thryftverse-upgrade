/**
 * Masked bidder handle — the wire-safe identity live-bid surfaces render
 * instead of a raw user id or full username.
 *
 * eBay grammar: first letter + `***` + last letter (`m***e`). A missing or
 * blank username degrades to `u***` — the mask is always a mask, never a
 * passthrough of the user id (a leaked id is what this exists to prevent).
 *
 * Used by the live bid wire (`live.bid.placed`), the current-lot aggregate
 * and the per-lot bid-history route so every read path masks identically.
 */
export function maskBidderHandle(
  username: string | null | undefined,
): string {
  const trimmed = (username ?? '').trim();
  if (trimmed.length === 0) return 'u***';
  if (trimmed.length === 1) return `${trimmed[0]}***`;
  return `${trimmed[0]}***${trimmed[trimmed.length - 1]}`;
}
