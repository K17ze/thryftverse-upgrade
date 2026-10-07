'use client';

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Rail } from '@/components/ui/Rail';
import { DATA_MODE } from '@/lib/api/client';
import { BUNDLE_RULE_LABEL } from '@/lib/data/fixtures';
import { formatPrice } from '@/lib/utils/format';
import { getCategoryFocalPoint, getListingCoverUri } from '@/lib/utils/media';
import type { Listing } from '@/lib/contracts/domain';

export interface BundleSuggestionGroup {
  sellerId: string;
  username: string | null;
  suggestions: Listing[];
}

interface BagBundleSuggestionsProps {
  bundleGroups: BundleSuggestionGroup[];
  onAddToBag: (listingId: string) => void;
}

/**
 * Bundle recommendations for sellers already present in the bag:
 * Shows same-seller catalogue items that share combined shipping or bundle tier discounts.
 */
export function BagBundleSuggestions({
  bundleGroups,
  onAddToBag,
}: BagBundleSuggestionsProps) {
  if (bundleGroups.length === 0) return null;

  return (
    <>
      {bundleGroups.map((group) => (
        <section
          key={group.sellerId}
          className="mt-8 border-t border-border-subtle pt-8"
          aria-labelledby={`bundle-sugg-${group.sellerId}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id={`bundle-sugg-${group.sellerId}`}
              className="text-body-emphasis font-semibold text-text-primary"
            >
              {group.username ? (
                <Link
                  href={`/u/${group.username}/bundle`}
                  className="pressable flex items-center gap-1.5 hover:underline"
                >
                  <Icon name="pricetag" size={16} className="text-brand" />
                  {DATA_MODE === 'live'
                    ? `More pieces from @${group.username}`
                    : `More pieces from @${group.username} — save ${BUNDLE_RULE_LABEL}`}
                </Link>
              ) : (
                <span className="flex items-center gap-1.5">
                  <Icon name="pricetag" size={16} className="text-brand" />
                  {DATA_MODE === 'live'
                    ? 'Add another item from this seller'
                    : `Add another item — ${BUNDLE_RULE_LABEL}`}
                </span>
              )}
            </h2>
            {/* "Combined shipping" is fixture copy — live bills postage
                per item, never one merged parcel charge (W27-D). */}
            {DATA_MODE !== 'live' ? (
              <span className="text-caption text-text-muted">Combined shipping</span>
            ) : null}
          </div>
          <Rail
            label={
              group.username
                ? `Bundle suggestions from @${group.username}`
                : 'Bundle suggestions'
            }
            count={group.suggestions.length}
            className="mt-4 pb-1"
            /* The bag column already carries the gutter — this rail
               keeps its own flush geometry (no snap, no px). */
            scrollerClassName="gap-3"
          >
            {group.suggestions.map((s) => (
              <div
                key={s.id}
                role="listitem"
                aria-roledescription="slide"
                className="group relative w-35 shrink-0"
              >
                <Link
                  href={`/item/${s.id}`}
                  className="block overflow-hidden rounded-xl"
                >
                  <AppImage
                    src={getListingCoverUri(s.images)}
                    alt={s.title}
                    focalPoint={getCategoryFocalPoint(s.category)}
                    sizes="140px"
                    className="aspect-product w-full media-zoom"
                  />
                </Link>
                <div className="mt-2 min-w-0">
                  <p className="clamp-1 text-caption font-medium text-text-primary">
                    {s.title}
                  </p>
                  <div className="mt-0.5 flex items-center justify-between">
                    <p className="tnum text-caption font-semibold text-text-primary">
                      {formatPrice(s.price)}
                    </p>
                    {s.size ? (
                      <span className="text-meta text-text-muted">
                        Sz {s.size}
                      </span>
                    ) : null}
                  </div>
                  {/* Quick-add is a merchandising secondary — the page's
                      primary stays Checkout, so the rail takes outline
                      grammar rather than a column of filled buttons. */}
                  <button
                    type="button"
                    onClick={() => onAddToBag(s.id)}
                    className="pressable mt-2 flex w-full items-center justify-center gap-1 rounded-md border border-border py-1.5 text-meta font-semibold text-text-primary hover:border-text-muted"
                  >
                    <Icon name="plus" size={14} />
                    Add to bag
                  </button>
                </div>
              </div>
            ))}
          </Rail>
        </section>
      ))}
    </>
  );
}
