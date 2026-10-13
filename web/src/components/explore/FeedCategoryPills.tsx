'use client';

/**
 * FeedCategoryPills — department filters for the "More to explore"
 * masonry (UnifiedDiscoveryScreen parity: pills filter the feed, they
 * don't navigate). One Chip grammar — selection is a stronger
 * stroke, never a fill — aria-pressed on the active department, Rail
 * edge fades while the row clips.
 *
 * Roving-tabindex grammar (APG composite widget): the row is a single
 * tab stop — the active department, or "All" when nothing matches — and
 * Arrow/Home/End walk the chips; selection still commits on press.
 * Each chip sits in a listitem wrapper: Rail renders role="list".
 *
 * Counts come from useCategoryDirectory — fixture truth in fixture mode,
 * real server counts in live mode. A department with zero active
 * listings shows the name alone rather than a fabricated number.
 */

import { Chip } from '@/components/ui/Chip';
import { Rail } from '@/components/ui/Rail';
import {
  onRovingKeyDown,
  rovingTabIndex,
} from '@/components/ui/rovingTabindex';
import { useCategoryDirectory } from '@/components/search/useCategoryDirectory';

interface FeedCategoryPillsProps {
  /** 'all' or a department slug from the directory. */
  active: string;
  onChange: (slug: string) => void;
}

export function FeedCategoryPills({ active, onChange }: FeedCategoryPillsProps) {
  const { categories } = useCategoryDirectory();
  // Index 0 is "All"; the active department keeps the rail's one tab
  // stop (a non-matching selection falls back to "All").
  const focusIndex = Math.max(
    1 + categories.findIndex((c) => c.slug === active),
    0,
  );
  return (
    <div onKeyDown={onRovingKeyDown}>
      <Rail label="Filter by department" className="pb-1">
        <div role="listitem" className="flex shrink-0 snap-start">
          <Chip
            selected={active === 'all'}
            data-roving-item
            tabIndex={rovingTabIndex(0, focusIndex)}
            onClick={() => onChange('all')}
            aria-label="All departments — show the full feed"
          >
            All
          </Chip>
        </div>
        {categories.map((cat, i) => {
          const selected = active === cat.slug;
          const count = cat.count > 0 ? cat.count : null;
          return (
            <div key={cat.slug} role="listitem" className="flex shrink-0 snap-start">
              {/* The label must contain the visible text verbatim —
                  "Women — 9 items" failed label-content-name-mismatch
                  because the em-dash joins what the rendered text
                  doesn't. The real space keeps "Women 9" inside
                  "Women 9 items". */}
              <Chip
                selected={selected}
                data-roving-item
                tabIndex={rovingTabIndex(i + 1, focusIndex)}
                onClick={() => onChange(cat.slug)}
                aria-label={
                  count !== null
                    ? `${cat.name} ${count} item${count === 1 ? '' : 's'}`
                    : cat.name
                }
              >
                {cat.name}
                {count !== null ? ' ' : null}
                {count !== null ? (
                  <span aria-hidden className="tnum text-meta text-text-muted">
                    {count}
                  </span>
                ) : null}
              </Chip>
            </div>
          );
        })}
      </Rail>
    </div>
  );
}
