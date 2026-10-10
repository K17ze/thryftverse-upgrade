'use client';

/**
 * AuctionTransactionRail — the adaptive sticky wrapper for the detail
 * aside's single transaction child. The panel earns lg:sticky top-20 only
 * while its measured height plus the 80px anchor and a 16px breathing
 * margin still fit the viewport; anything taller stays in ordinary
 * document flow so the whole composer remains reachable by the page's
 * own scroll. The ResizeObserver catches content growth (expanded rules,
 * the max-bid field, a fresh bid) and the viewport listener catches
 * resizes — never a scroll listener, never a scrollable clip: nested
 * scrollbars inside a buy-box are the failure this replaces.
 */

import { ViewportSticky } from '@/components/layout/ViewportSticky';

export function AuctionTransactionRail({ children }: { children: React.ReactNode }) {
  return <ViewportSticky top={80}>{children}</ViewportSticky>;
}
