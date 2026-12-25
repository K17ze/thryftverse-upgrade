'use client';

/**
 * EvergreenEntries — the home's evergreen entry blocks: "Popular
 * categories" and "Top brands", aggregated over the WHOLE catalogue by
 * GET /feed/evergreen (Vinted's "Most popular categories" / "Best selling
 * brands" grammar). This is the honest version of what the home's
 * client-side brand tally used to approximate from the loaded feed page —
 * real counts, real covers, real destinations.
 *
 * Honesty rules (EntryBand's, extended):
 *  - every tile's count is the server's catalogue aggregate — a sampled
 *    scan ('sampled' coverage) still shows the count, because it IS the
 *    scan's truth; the alternative (hiding counts) already failed live
 *    mode and taught nobody anything;
 *  - a cover only renders when the scan carried one — no grey scaffold;
 *  - an empty block drops out entirely — an entry never links to a dead
 *    end; destinations are the real /category and /browse facet routes
 *    whose resolved set mirrors each tile;
 *  - the whole band is absent in fixture mode and on a failed read —
 *    the home never fabricates aggregates from the feed sample.
 */

import Link from 'next/link';
import { useEvergreenEntries } from '@/lib/hooks/feed-queries';
import { AppImage } from '@/components/ui/AppImage';
import { ModuleSection, type ModuleCompositionProps } from './ModuleSection';
import { Rail } from '@/components/ui/Rail';

interface EvergreenEntriesProps extends ModuleCompositionProps {
  /** 'categories' renders the department band; 'brands' the brand band.
   *  The home interleaves the two at different feed positions. */
  variant: 'categories' | 'brands';
}

export function EvergreenEntries({ variant, renderSection, enabled = true }: EvergreenEntriesProps) {
  const { data: evergreen } = useEvergreenEntries();

  const isCategories = variant === 'categories';
  const title = isCategories ? 'Popular categories' : 'Top brands';
  const tiles = isCategories
    ? (evergreen?.categories ?? []).map((category) => ({
        key: category.id,
        label: category.name,
        count: category.count,
        cover: category.cover,
        href: `/category/${encodeURIComponent(category.id)}`,
      }))
    : (evergreen?.brands ?? []).map((brand) => ({
        key: brand.name.toLowerCase(),
        label: brand.name,
        count: brand.count,
        cover: brand.cover,
        href: `/browse?${new URLSearchParams({ brand: brand.name }).toString()}`,
      }));

  // An empty block drops out — no band, no dead end.
  const available = enabled && tiles.length > 0;

  return (
    <ModuleSection
      available={available}
      renderSection={renderSection}
      title={title}
      href={isCategories ? '/categories' : '/browse'}
      moduleId={isCategories ? 'evergreen-categories' : 'evergreen-brands'}
    >
      <Rail label={title} scrollerClassName="snap-x snap-mandatory scroll-px-4 gap-3 px-4 sm:scroll-px-6 sm:px-6">
        {tiles.map((tile) => (
          /* listitem wraps the link — the role on the anchor itself would
             strip its implicit link role (EntryBand's lesson). */
          <div key={tile.key} role="listitem" className="flex shrink-0 snap-start">
            <Link
              href={tile.href}
              className="pressable group flex w-[7.5rem] flex-col gap-1.5 sm:w-[8.5rem]"
            >
              <span className="relative block aspect-[4/5] w-full overflow-hidden rounded-lg bg-surface-alt">
                {tile.cover ? (
                  <AppImage
                    src={tile.cover}
                    alt=""
                    aspectRatio={4 / 5}
                    className="h-full w-full object-cover transition-transform duration-short-3 group-hover:scale-[1.02]"
                  />
                ) : (
                  // No cover in the scan — a quiet surface, never a grey
                  // scaffold pretending to be media.
                  <span className="block h-full w-full bg-surface-alt" aria-hidden />
                )}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-body font-medium text-text-primary">
                  {tile.label}
                </span>
                <span className="tnum block text-meta text-text-muted">
                  {tile.count.toLocaleString('en-GB')} listings
                </span>
              </span>
            </Link>
          </div>
        ))}
      </Rail>
    </ModuleSection>
  );
}