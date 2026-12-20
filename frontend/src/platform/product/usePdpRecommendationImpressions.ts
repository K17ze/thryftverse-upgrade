/**
 * Product-detail recommendation impressions.
 *
 * Product detail shows recommendations in several independent surfaces — the
 * generic rails, the similar/brand grid, the seller bundle row, the Looks rail,
 * and Continue Exploring. Every one of them is filled by the same serve: the
 * `/listings/:id/recommendations` response. The backend wrote an impression row
 * for each item in that response at `status='served'`; nothing on this screen
 * ever moved one forward.
 *
 * That gap has a user-visible consequence, not just an analytics one. Hiding or
 * giving feedback on a recommendation is an attributed interaction, and the
 * backend rejects it (422) when the requestId carries no confirmed impression row
 * for that listing. So on this screen "Not for me" could only ever land as an
 * unattributed write — the exclusion applied, but the pipeline could not learn
 * which recommendation was rejected. Confirming impressions here is what makes
 * the hide controls mean what their labels say.
 *
 * Attribution is deliberately singular: one serve per listing. A listing reached
 * through a later Continue Exploring page resolves to the serve that actually
 * emitted it, exactly as Home does across paginated feeds.
 */

import React from 'react';
import type { ViewToken } from 'react-native';
import { useRecommendationImpressions } from '../../hooks/useRecommendationImpressions';
import { confirmRecommendationImpressions } from './recommendationImpressions';
import { reportRapidSkip } from './engagementSignals';
import type { RecommendationSectionKey } from './recommendationTypes';

export interface PdpRecommendationServe {
  /** The serve identity for the current recommendation response, or null when the
   *  response carried none. Null is honest: impressions stay unconfirmed rather
   *  than being attributed to a serve that did not produce them. */
  requestId: string | null;
  /** Which serve emitted each recommended listing. */
  serveByListing: ReadonlyMap<string, string>;
}

interface ViewableItemsChangedInfo {
  changed: ViewToken[];
  viewableItems: ViewToken[];
}

export interface UsePdpRecommendationImpressionsResult {
  /** Wire to every virtualized list on the screen that renders recommended items. */
  onViewableItemsChanged: (info: ViewableItemsChangedInfo) => void;
  /** Report a bounded, non-virtualized grid's rendered listings at the `rendered`
   *  rung. Used by "More like this", which draws a fixed set inside the page and
   *  therefore has no viewability signal to contribute. */
  markRendered: (listingIds: readonly string[]) => void;
  /** Drop buffered state when a new serve arrives, so confirmations never attach
   *  to a stale response. */
  reset: () => void;
}

/**
 * Build the per-listing serve map from a recommendation response. Sections are
 * keyed by their own identity, so a listing appearing in two sections resolves to
 * the same serve either way — there is no ambiguity to arbitrate.
 */
export function buildPdpRecommendationServe(
  decision: { requestId?: string } | undefined,
  sections: ReadonlyArray<{ key: RecommendationSectionKey; items: ReadonlyArray<{ id: string }> }>,
): PdpRecommendationServe {
  const requestId = typeof decision?.requestId === 'string' && decision.requestId.trim().length > 0
    ? decision.requestId.trim()
    : null;
  const serveByListing = new Map<string, string>();
  if (!requestId) return { requestId: null, serveByListing };
  for (const section of sections) {
    for (const item of section.items) {
      if (typeof item.id === 'string' && item.id.length > 0 && !serveByListing.has(item.id)) {
        serveByListing.set(item.id, requestId);
      }
    }
  }
  return { requestId, serveByListing };
}

export function usePdpRecommendationImpressions(
  serve: PdpRecommendationServe,
): UsePdpRecommendationImpressionsResult {
  const serveRef = React.useRef(serve);
  React.useEffect(() => {
    serveRef.current = serve;
  }, [serve]);

  const flush = React.useCallback(
    (entries: Parameters<typeof confirmRecommendationImpressions>[0]) => {
      void confirmRecommendationImpressions(
        entries,
        (listingId) => {
          const requestId = serveRef.current.serveByListing.get(listingId);
          return requestId ? { requestId } : null;
        },
        // A tile can leave the section data before its viewability confirmation
        // lands. The screen's own serve is then the correct attribution, because
        // every rail on this surface is filled by it.
        { fallbackRequestId: serveRef.current.requestId },
      );
    },
    [],
  );

  const { onViewableItemsChanged, markRendered, reset } = useRecommendationImpressions(
    flush,
    // A rail tile scrolled through without attention is a negative signal for
    // the serve that produced it — same attribution grammar as the flush
    // above, including the screen-serve fallback for a tile that left its
    // section data before the verdict landed.
    React.useCallback((listingId: string, dwellMs: number) => {
      void reportRapidSkip(
        listingId,
        {
          surface: 'pdp',
          resolveRequestId: (id) =>
            serveRef.current.serveByListing.get(id) ?? serveRef.current.requestId,
        },
        dwellMs,
      );
    }, []),
  );

  return { onViewableItemsChanged, markRendered, reset };
}
