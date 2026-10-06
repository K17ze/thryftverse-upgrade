'use client';

/**
 * useResultPage — the `?page=N` plumbing shared by the search, category
 * and browse result surfaces.
 *
 * `?page` is the run's ANCHOR: the page index the first fetch lands on.
 * A bare URL means page 1; a deep link like `?page=4` requests that
 * page's slice directly — both live contracts are page-capable
 * (/search/listings is page-numbered; /listings reads `page` as an
 * OFFSET), so an anchor is a real request, never a simulated
 * "load more × N".
 *
 * After the anchor, infinite scroll keeps working untouched: each
 * appended page advances the run's tail, and the hook echoes that tail
 * back into `?page` via history.replaceState — the address bar always
 * reflects the highest loaded page (a truthful, shareable deep link)
 * without minting history entries for scroll depth. Pager links and
 * hand-navigations push real entries and re-anchor the run.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/** Server-side `page` cap shared by /search/listings and /listings —
 *  anchors are clamped to it so a hand-edited URL never 400s. */
const MAX_PAGE = 100;

/** `/listings` pages at the server's default 100; /search/listings at
 *  the caller's 24. Hosts pass this as `limit` so the wire page size and
 *  the footer's page-count math agree on one number. */
export const BROWSE_PAGE_SIZE = 100;

export function parsePageParam(raw: string | null): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  return n >= 1 && n <= MAX_PAGE ? n : null;
}

export interface ResultPageNav {
  /** Page index the run starts on — feed to `useListings`' anchorPage. */
  anchorPage: number;
  /** Highest loaded page — the value `?page` currently reflects. */
  currentPage: number;
  /** Deep link to a page, preserving q/facets/sort; page 1 is the bare URL. */
  hrefForPage: (page: number) => string;
  /** Feed the number of pages the surfaced query currently holds
   *  (0 while a new keyed set is fetching). */
  syncLoadedPageCount: (count: number) => void;
}

export function useResultPage(): ResultPageNav {
  const params = useSearchParams();
  const pathname = usePathname();
  const rawPage = parsePageParam(params.get('page'));
  const [anchorPage, setAnchorPage] = useState(rawPage ?? 1);
  const [loadedPages, setLoadedPages] = useState(0);
  // The last `?page` value this hook wrote itself. When the router syncs
  // replaceState back into useSearchParams, the echo is indistinguishable
  // from a navigation without it.
  const echoRef = useRef<number | null>(null);
  const currentPage = anchorPage + Math.max(0, loadedPages - 1);

  const syncLoadedPageCount = useCallback((count: number) => {
    setLoadedPages(Math.max(0, count));
  }, []);

  // Navigation → anchor. An echoed `?page` equals echoRef (or, mid-write,
  // the still-live tail) and is ignored; anything else is a real page
  // navigation — a pager link, back/forward, a hand-edited URL, or a
  // param-free address resetting the run to page 1.
  useEffect(() => {
    const next = rawPage ?? 1;
    if (next === anchorPage) return;
    if (rawPage !== null && (rawPage === echoRef.current || rawPage === currentPage)) return;
    setAnchorPage(next);
    // The new run's held count is zero until the query lands — carrying
    // the old run's length would briefly inflate the tail.
    setLoadedPages(0);
  }, [rawPage, anchorPage, currentPage]);

  // Tail → URL. Reflecting the highest loaded page keeps the address a
  // truthful deep link to where the reader is. replaceState — scroll
  // depth is not a history entry; Back still undoes the last real nav.
  useEffect(() => {
    // A navigation the anchor effect hasn't absorbed yet wins — the echo
    // must never overwrite an in-flight `?page` change with the old tail.
    if (rawPage !== null && rawPage !== echoRef.current && rawPage !== currentPage) {
      return;
    }
    const target = currentPage > 1 ? currentPage : null;
    if (echoRef.current === target) return;
    const url = new URL(window.location.href);
    if (target === null) url.searchParams.delete('page');
    else url.searchParams.set('page', String(target));
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    echoRef.current = target;
    if (
      nextUrl !==
      `${window.location.pathname}${window.location.search}${window.location.hash}`
    ) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [rawPage, currentPage]);

  const hrefForPage = useCallback(
    (page: number) => {
      // window.location wins over the React params snapshot — the echo
      // write above can lag it by a render.
      const sp = new URLSearchParams(
        typeof window !== 'undefined' ? window.location.search : params.toString(),
      );
      const target = Math.min(MAX_PAGE, Math.max(1, Math.floor(page) || 1));
      if (target <= 1) sp.delete('page');
      else sp.set('page', String(target));
      const qs = sp.toString();
      return qs ? `${pathname}?${qs}` : pathname;
    },
    [params, pathname],
  );

  return { anchorPage, currentPage, hrefForPage, syncLoadedPageCount };
}
