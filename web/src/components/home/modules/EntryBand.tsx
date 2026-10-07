'use client';

/**
 * EntryBand — authored entry points into the catalogue, the band that
 * gives the home feed a reading order (Vinted's "curated selections"
 * answer to the unfiltered stream; Depop's taste-led "shop by style").
 *
 * Every tile is derived from listing truth, not marketing copy: the
 * label is a facet that exists in the data, the media is a cover lifted
 * from the matching result set, and the count is exactly what the
 * destination resolves. A facet with no matches drops out entirely —
 * no entry ever links to a dead end. Destinations are real /search and
 * /category routes whose resolved set mirrors each `match` predicate
 * (verified: /category/{vintage,designer,streetwear} hold no listings,
 * so those routes are never used).
 */

import Link from 'next/link';
import { useMemo } from 'react';
import type { Listing } from '@/lib/contracts/domain';
import { DATA_MODE } from '@/lib/api/client';
import { LISTINGS } from '@/lib/data/fixtures';
import { useListings } from '@/lib/hooks/queries';
import { getListingCoverUri } from '@/lib/utils/media';
import { AppImage } from '@/components/ui/AppImage';
import { ModuleSection } from './ModuleSection';
import { Rail } from '@/components/ui/Rail';

const LIVE = DATA_MODE === 'live';

interface EntrySpec {
  key: string;
  label: string;
  /** Route whose resolved set must mirror `match`. */
  href: string;
  match: (l: Listing) => boolean;
}

/** The identity fields the search matcher reads — keeps facets honest. */
const identity = (l: Listing) =>
  [l.title, l.brand ?? '', l.category, l.subcategory ?? ''].join(' ');

const ENTRY_SPECS: EntrySpec[] = [
  {
    key: 'new-with-tags',
    label: 'New with tags',
    // Label, destination and predicate must agree — "New with tags"
    // never lands a browser on "New without tags" stock.
    href: `/search?${new URLSearchParams({
      condition: 'New with tags',
    }).toString()}`,
    match: (l) => l.condition === 'New with tags',
  },
  {
    key: 'under-150',
    label: 'Under £150',
    href: '/search?max=150',
    match: (l) => l.price <= 150,
  },
  {
    key: 'vintage',
    label: 'Vintage',
    href: '/search?q=vintage',
    match: (l) => /\bvintage\b/i.test(identity(l)),
  },
  {
    key: 'denim',
    label: 'Denim',
    href: '/search?q=denim',
    match: (l) => /\bdenim\b/i.test(identity(l)),
  },
  {
    key: 'knitwear',
    label: 'Knitwear',
    href: '/search?q=knitwear',
    match: (l) => /\bknitwear\b/i.test(identity(l)),
  },
  {
    key: 'jackets',
    label: 'Jackets',
    href: '/search?q=jacket',
    match: (l) => /\bjackets?\b/i.test(identity(l)),
  },
  {
    key: 'sneakers',
    label: 'Sneakers',
    // Search destinations, not fixture-only /category slugs — 'sneakers'
    // and 'bags' are not live departments, so those routes would resolve
    // to empty sets in live mode. The query hits title/category tokens
    // either way.
    href: '/search?q=sneakers',
    match: (l) => /\bsneakers?\b/i.test(identity(l)),
  },
  {
    key: 'bags',
    label: 'Bags',
    href: '/search?q=bags',
    match: (l) => /\bbags?\b/i.test(identity(l)),
  },
  {
    key: 'the-row',
    label: 'The Row',
    href: `/search?${new URLSearchParams({ brand: 'The Row' }).toString()}`,
    match: (l) => (l.brand ?? '').toLowerCase().includes('the row'),
  },
];

// Resolve each spec against the catalogue: in fixture mode the count is
// the fixture destination's result count; the cover is the most-liked
// match — deterministic, and the imagery is always a real item the entry
// leads to. A facet with no matches drops out entirely.
function resolveEntries(listings: Listing[]) {
  return ENTRY_SPECS.map((spec) => {
    const matches = listings.filter(spec.match);
    const lead = matches.reduce<Listing | null>(
      (best, l) => (best === null || l.likes > best.likes ? l : best),
      null,
    );
    return {
      ...spec,
      // In live mode the page-length count would misstate the catalogue —
      // there is no totals endpoint, so the count is fixture-only.
      count: LIVE ? null : matches.length,
      imageUri: lead ? getListingCoverUri(lead.images) : null,
    };
  }).filter((e) => e.imageUri !== null);
}

const FIXTURE_ENTRIES = resolveEntries(LISTINGS);

export function EntryBand() {
  // Catalogue read, not the trending feed — entry covers must come from
  // every listing the facet can resolve to, and /feed/trending's 30-day
  // recency + engagement window can be honestly empty on a fresh or
  // quiet catalogue (which would hide the band entirely).
  const live = useListings(undefined, undefined, { limit: 60, sort: 'newest', enabled: LIVE });
  const liveItems = live.data?.items ?? [];
  const entries = useMemo(
    () => (LIVE ? resolveEntries(liveItems) : FIXTURE_ENTRIES),
    [liveItems],
  );
  if (entries.length === 0) return null;
  return (
    <ModuleSection title="Start here" bordered={false} moduleId="entry-band">
      <Rail label="Ways into the catalogue">
        {entries.map((entry) => (
          /* listitem wraps the link — putting the role on the anchor
             itself would strip its implicit link role (keyboard +
             SR lose "this navigates"). */
          <div key={entry.key} role="listitem" className="shrink-0 snap-start">
          {/* No aria-label here: the scrim below already carries the entry
              name and its count, so the link names itself from its content.
              Overriding it with "{label} — {n} items" broke SC 2.4.4 for
              every tile in the band (axe label-content-name-mismatch: the
              visible text must be part of the accessible name) and the em
              dash made the visible text a non-substring. The cover is
              decorative for the same reason — the text next to it says the
              label, so repeating it as alt is noise, not information. */}
          <Link
            href={entry.href}
            className="pressable group relative block h-24 w-40 overflow-hidden rounded-lg sm:h-28 sm:w-48"
          >
            <AppImage
              src={entry.imageUri}
              alt=""
              fill
              sizes="(max-width: 640px) 160px, 192px"
              className="h-full w-full media-zoom"
            />
            {/* Label scrim — the mid-stop carries real depth (60%) so the
                label stays legible on near-white media; a 40% haze left
                pale garments washing the text out. */}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-media-overlay-scrim via-media-overlay-scrim/60 to-transparent px-2.5 pb-2 pt-12">
              <span className="clamp-1 block text-body-emphasis font-semibold leading-tight text-scrim-text-primary">
                {entry.label}
              </span>
              {entry.count !== null ? (
                <span className="tnum text-meta text-scrim-text-secondary">
                  {entry.count} item{entry.count === 1 ? '' : 's'}
                </span>
              ) : null}
            </div>
          </Link>
          </div>
        ))}
      </Rail>
    </ModuleSection>
  );
}
