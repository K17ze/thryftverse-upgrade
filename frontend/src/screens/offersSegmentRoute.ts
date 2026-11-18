export type OffersSegment = 'received' | 'sent';

export interface OffersRouteIntent {
  listingId?: string;
  segment?: OffersSegment;
}

/** Only a changed route intent may replace the user's selected segment. */
export function resolveOffersSegmentForRouteChange(
  currentSelection: OffersSegment,
  previousIntent: OffersRouteIntent,
  nextIntent: OffersRouteIntent,
): { selection: OffersSegment; changed: boolean } {
  const changed = !(
    previousIntent.listingId === nextIntent.listingId
    && previousIntent.segment === nextIntent.segment
  );
  return {
    changed,
    selection: changed ? (nextIntent.segment ?? 'received') : currentSelection,
  };
}
