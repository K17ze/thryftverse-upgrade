/**
 * The row caps the DSAR export builders apply — and the single source of the
 * disclosure that states them.
 *
 * Art. 15(3) UK-GDPR gives a data subject a copy of their personal data. Both
 * export builders (the async worker and the synchronous GET /users/me/export
 * fallback) bound most categories with LIMIT clauses, so the copy is a
 * bounded slice of the person's history. A bounded slice that says nothing
 * about its bound reads as the whole picture — the export used to carry these
 * caps nowhere a person could see.
 *
 * The caps live HERE, not beside the SQL: both builders interpolate these
 * constants into their LIMIT clauses, so the queries and the disclosure
 * cannot drift apart. A category that grows a LIMIT grows an entry here; a
 * category removed from the export loses its entry. Categories absent from
 * this map are either uncapped (addresses, payment methods, sessions) or
 * single-row by primary key (the account row, the compliance profile, the
 * privacy-consent row, the notification and email preferences) — both are
 * complete by definition and need no disclosure.
 *
 * The payload section built from this map is `rowLimits`: a `note` explaining
 * the bound plus one entry per capped category, keyed by the payload's own
 * category names so the disclosure reads against the data beside it.
 */
export const EXPORT_ROW_LIMITS = {
  interactions: 1000,
  orders: 1000,
  auctionBids: 1000,
  coOwnOrders: 1000,
  coOwnHoldings: 1000,
  consents: 1000,
  kycCases: 500,
  amlAlerts: 500,
  aiUsageEvents: 1000,
  gdprHistory: 100,
  listings: 1000,
  chatMessages: 5000,
  walletLedger: 2000,
  walletOperations: 2000,
  payoutRequests: 1000,
  orderReviews: 1000,
  savedListings: 2000,
  savedSearches: 500,
  follows: 5000,
  blocks: 1000,
} as const;

export const EXPORT_ROW_LIMITS_NOTE =
  'Each category listed here includes at most this many of its most recent rows. '
  + 'Categories without an entry are included in full.';

/**
 * The `rowLimits` section embedded in an export payload: the note first, then
 * one entry per capped category. Spread, not aliased, so a caller cannot
 * mutate the shared constant through the payload.
 */
export function buildExportRowLimits(): Record<string, number | string> {
  return {
    note: EXPORT_ROW_LIMITS_NOTE,
    ...EXPORT_ROW_LIMITS,
  };
}
