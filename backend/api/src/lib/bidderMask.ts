/**
 * Bidder handles on the wire, masked at the source.
 *
 * The auction payloads used to ship `bidderUsername` verbatim to every viewer and
 * rely on the *client* to mask it. That is not a privacy boundary: the full handle
 * is in the response, so anyone with a proxy sees it. eBay keeps bidder identity
 * out of the public payload (private listings hide it entirely; public ones show a
 * masked alias), and this app's own bid-history copy already promises the same.
 *
 * The viewer's own row is returned unmasked so the app can say "You"; everyone
 * else sees first character, three dots, last character `j***n`, the eBay shape.
 */
export function maskBidderHandle(
  username: string | null | undefined,
  options: { isViewer: boolean } = { isViewer: false },
): string {
  const handle = typeof username === 'string' ? username.trim() : '';
  if (options.isViewer) return handle.length > 0 ? handle : 'You';
  if (handle.length === 0) return 'unknown';
  if (handle.length <= 2) return `${handle[0]}**`;
  return `${handle[0]}***${handle[handle.length - 1]}`;
}
