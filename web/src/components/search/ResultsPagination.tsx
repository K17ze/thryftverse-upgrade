'use client';

/**
 * ResultsPagination — the bookmarkable pager under result grids
 * (/search, /category/[slug], /browse).
 *
 * eBay SRP grammar: a labelled <nav> holding an <ol> of real links —
 * Previous, a numbered window around the current page with ellipses,
 * Next — so every result page is a deep link rather than a scroll
 * position. The current page carries aria-current="page"; bookends at
 * the ends stay focusable with aria-disabled (MIND: disabled controls
 * remain in the tab order).
 *
 * The infinite-scroll sentinel stays the primary forward motion — this
 * is the addressable layer underneath it: keyboard/AT users get real
 * links, and every page href survives a share or a reload.
 */

import { useId } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';

export interface ResultsPaginationProps {
  /** The page the reader is on — the run's highest loaded page, which is
   *  what `?page` in the URL reflects. */
  currentPage: number;
  /** Total pages when the catalogue count is known; null → the window
   *  ends at the current page and Next follows `hasNextPage`. */
  totalPages: number | null;
  /** The server reports a page beyond the loaded run. */
  hasNextPage: boolean;
  /** Deep-link builder — preserves q/facets/sort, strips `page` on 1. */
  hrefForPage: (page: number) => string;
}

/** eBay-style window: first page, neighbours of current, last page —
 *  ellipses fill the gaps. Unknown totals bound the window at the
 *  loaded run plus one more reachable page. */
function pageWindow(
  current: number,
  hasNextPage: boolean,
  total: number | null,
): (number | 'ellipsis')[] {
  const last = total ?? (hasNextPage ? current + 1 : current);
  // A known total is the hard ceiling — an out-of-range anchor (?page=99
  // on a 5-page set) must not mint links to pages that don't exist.
  const upper = total === null ? Math.max(last, current) : last;
  const wanted = new Set<number>();
  for (const p of [1, current - 1, current, current + 1, upper]) {
    if (p >= 1 && p <= upper) wanted.add(p);
  }
  const sorted = [...wanted].sort((a, b) => a - b);
  const out: (number | 'ellipsis')[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push('ellipsis');
    out.push(sorted[i]);
  }
  return out;
}

const itemClass =
  'inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-md px-3 text-body';

export function ResultsPagination({
  currentPage,
  totalPages,
  hasNextPage,
  hrefForPage,
}: ResultsPaginationProps) {
  const headingId = useId();
  const prevEnabled = currentPage > 1;
  const nextEnabled =
    totalPages === null ? hasNextPage : currentPage < totalPages;
  const pages = pageWindow(currentPage, hasNextPage, totalPages);
  // Bookend hrefs stay inside the real set: an out-of-range deep link
  // aims Previous at the last page that exists, and the disabled
  // bookend's href (kept truthful for a raw navigation) clamps to it too.
  const last = totalPages ?? currentPage;
  const prevPage = Math.min(currentPage - 1, last);
  const selfPage = Math.min(currentPage, last);

  return (
    <nav
      aria-labelledby={headingId}
      className="px-4 pb-6 pt-8 sm:px-6"
    >
      {/* MIND: offscreen heading names the landmark (aria-labelledby)
          and carries the current position into the quickview roster. */}
      <h2 id={headingId} className="sr-only">
        Results pagination — page {currentPage}
      </h2>
      <ol className="flex flex-wrap items-center justify-center gap-1">
        <li>
          {prevEnabled ? (
            <Link
              href={hrefForPage(prevPage)}
              aria-label="Previous page"
              className={`pressable ${itemClass} font-medium text-text-secondary hover:text-text-primary`}
            >
              <Icon name="back" size={16} />
              <span>Previous</span>
            </Link>
          ) : (
            // At the first page — stays in the tab order, announced as
            // disabled; the href points at the current page so a raw
            // navigation is still truthful.
            <a
              href={hrefForPage(selfPage)}
              aria-label="Previous page"
              aria-disabled="true"
              tabIndex={0}
              onClick={(e) => e.preventDefault()}
              className={`${itemClass} font-medium text-text-muted`}
            >
              <Icon name="back" size={16} />
              <span>Previous</span>
            </a>
          )}
        </li>

        {pages.map((entry, i) =>
          entry === 'ellipsis' ? (
            <li key={`gap-${i}`} aria-hidden="true">
              <span className={`${itemClass} text-text-muted`}>…</span>
            </li>
          ) : (
            <li key={entry}>
              <Link
                href={hrefForPage(entry)}
                aria-label={`Page ${entry}`}
                aria-current={entry === currentPage ? 'page' : undefined}
                className={`pressable ${itemClass} ${
                  entry === currentPage
                    ? 'tnum font-semibold text-text-primary underline underline-offset-4'
                    : 'tnum font-medium text-text-secondary hover:text-text-primary'
                }`}
              >
                {entry}
              </Link>
            </li>
          ),
        )}

        <li>
          {nextEnabled ? (
            <Link
              href={hrefForPage(currentPage + 1)}
              aria-label="Next page"
              className={`pressable ${itemClass} font-medium text-text-secondary hover:text-text-primary`}
            >
              <span>Next</span>
              <Icon name="forward" size={16} />
            </Link>
          ) : (
            <a
              href={hrefForPage(selfPage)}
              aria-label="Next page"
              aria-disabled="true"
              tabIndex={0}
              onClick={(e) => e.preventDefault()}
              className={`${itemClass} font-medium text-text-muted`}
            >
              <span>Next</span>
              <Icon name="forward" size={16} />
            </a>
          )}
        </li>
      </ol>
    </nav>
  );
}
