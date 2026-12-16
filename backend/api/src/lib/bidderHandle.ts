/**
 * Bidder handles on the wire, masked at the source — ONE canonical grammar,
 * two exports. (Consolidates the former lib/bidderMask.ts, which exported a
 * second `maskBidderHandle` with a divergent grammar; importing the wrong one
 * silently either un-masked the viewer's own handle or masked it when the UI
 * expects "You". That module is gone — this file is the only grammar.)
 *
 * The auction payloads used to ship `bidderUsername` verbatim to every viewer
 * and rely on the *client* to mask it. That is not a privacy boundary: the
 * full handle is in the response, so anyone with a proxy sees it. eBay keeps
 * bidder identity out of the public payload (private listings hide it entirely;
 * public ones show a masked alias), and this app's own bid-history copy already
 * promises the same.
 *
 * Canonical grammar (the wire grammar the live-bid surfaces always used):
 *
 *   empty / null / blank  →  'u***'   the mask is always a mask — never a
 *                                     passthrough of the user id (a leaked id
 *                                     is what this exists to prevent)
 *   1–2 characters        →  `a***`   short handles reveal ONLY the first
 *                                     character. `x***y` on a 2-char handle
 *                                     would be the whole handle — a leak — so
 *                                     short names never get the tail char.
 *   3+ characters         →  `a***y`  first character + `***` + last
 *                                     character, the eBay shape.
 *
 * Usage split (behavior class decides the export, not taste):
 *
 *   maskBidderHandle            wire-safe-by-default. Public feeds, broadcasts
 *                               and third-party reads — the live bid wire
 *                               (`live.bid.placed`), the current-lot aggregate,
 *                               chat rows and the per-lot bid-history route
 *                               all mask identically.
 *   maskBidderHandleForViewer   viewer-aware. ONLY where the unmask is
 *                               intended: the auction detail / bid-ledger
 *                               reads return the viewer's own row whole so the
 *                               app can say "You"; every other viewer falls
 *                               through to the canonical grammar above.
 */
export function maskBidderHandle(
  username: string | null | undefined,
): string {
  const trimmed = (username ?? '').trim();
  if (trimmed.length === 0) return 'u***';
  if (trimmed.length <= 2) return `${trimmed[0]}***`;
  return `${trimmed[0]}***${trimmed[trimmed.length - 1]}`;
}

/**
 * Viewer-aware projection: the viewer's own handle passes through unmasked so
 * the app can say "You" (and 'You' stands in when their row has no handle);
 * every other viewer gets the canonical wire mask — never a second grammar.
 */
export function maskBidderHandleForViewer(
  username: string | null | undefined,
  isViewer: boolean,
): string {
  if (isViewer) {
    const handle = typeof username === 'string' ? username.trim() : '';
    return handle.length > 0 ? handle : 'You';
  }
  return maskBidderHandle(username);
}
