'use client';

/**
 * BundleUpsellRow — PDP bundle builder, rendered under the buy panel.
 * Mirrors the mobile product/BundleUpsellRow: a flat hairline-separated
 * section with a rail of the seller's other active listings, selectable
 * thumbs and a bulk "Add all to bag" action. Where mobile leans on
 * combined shipping, the fixture build applies the demo BUNDLE_RULE tier
 * (see lib/data/fixtures.ts); live reads the seller's real published pct
 * (GET /sellers/:id bundleDiscountPct — the same figure order pricing
 * applies) and projects the saving through liveBundlePlan. A seller with
 * no offer renders "posts together" chrome only — never a claimed saving.
 *
 * Unlike Vinted's bundle flow the rail is filterable — size and category
 * chips derive from the seller's own rail items, so a facet with nothing
 * to offer never renders. Same-seller items already in the bag count
 * toward the tier whether or not they're staged here; progress reads
 * through bundleProgressFor so the numbers match the bag exactly.
 *
 * Self-omits when a bundle can't be formed — fewer than (minItems − 1)
 * other active listings from the seller, a sold listing, or your own
 * listing. Sold-out seller stock is excluded from the rail with a quiet
 * note. Persisted bag reads are gated behind useHydrated.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { Listing } from '@/lib/contracts/domain';
import { AppImage } from '@/components/ui/AppImage';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Icon } from '@/components/ui/Icon';
import { Rail } from '@/components/ui/Rail';
import {
  onRovingKeyDown,
  rovingTabIndex,
} from '@/components/ui/rovingTabindex';
import { useToast } from '@/components/ui/Toast';
import { useSellerListings } from '@/lib/hooks/queries';
import { useSession } from '@/lib/session/SessionProvider';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { DATA_MODE } from '@/lib/api/client';
import { BUNDLE_RULE, BUNDLE_RULE_LABEL } from '@/lib/data/fixtures';
import { useResolvedListings } from '@/lib/hooks/home-modules';
import { useSellerTrustSummary } from '@/lib/hooks/pdp-queries';
import {
  BUNDLE_DISCOUNT_MIN_ITEMS,
  bundleRuleLabel,
  liveBundlePlan,
} from '@/lib/commerce/bundlePricing';
import { bundleProgressFor } from '@/lib/data/fixtures-commerce';
import {
  extractClosetFacets,
  facetHasChoice,
} from '@/components/closet/closetFilters';
import { formatPrice } from '@/lib/utils/format';
import { getCategoryFocalPoint, getListingCoverUri } from '@/lib/utils/media';

const RAIL_COUNT = 12;
const pctLabel = `${Math.round(BUNDLE_RULE.discountPct * 100)}%`;
const LIVE = DATA_MODE === 'live';

export function BundleUpsellRow({ listing }: { listing: Listing }) {
  const { show } = useToast();
  const { user } = useSession();
  const hydrated = useHydrated();
  const bag = useStore((s) => s.bag);
  const addManyToBag = useStore((s) => s.addManyToBag);
  const removeFromBag = useStore((s) => s.removeFromBag);

  const { data: sellerListings } = useSellerListings(listing.sellerId);
  // W26-B: the seller's authoritative bundle offer — GET /sellers/:id
  // publishes the same pct order pricing applies. 0/absent = no saving
  // to advertise; the rail still sells "posts together".
  const { data: sellerTrust } = useSellerTrustSummary(listing.sellerId);
  const livePct = LIVE ? (sellerTrust?.bundleDiscountPct ?? 0) : 0;
  const liveMinItems = sellerTrust?.bundleDiscountMinItems ?? BUNDLE_DISCOUNT_MIN_ITEMS;
  const liveRuleLabel = bundleRuleLabel(livePct, liveMinItems);

  const others = useMemo(
    () => (sellerListings ?? []).filter((l) => l.id !== listing.id),
    [sellerListings, listing.id],
  );
  const railItems = useMemo(
    () => others.filter((l) => !l.isSold).slice(0, RAIL_COUNT),
    [others],
  );
  const soldOutCount = useMemo(() => others.filter((l) => l.isSold).length, [others]);

  // Filter facets derive from the whole rail pool, not the filtered
  // result — a zero-item option can't render, and picking one filter
  // can't make the other options vanish.
  const facets = useMemo(() => extractClosetFacets(railItems), [railItems]);
  const [sizeFilter, setSizeFilter] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const showFilterChips =
    facetHasChoice(facets.sizes) || facetHasChoice(facets.categories);
  const filtersActive = sizeFilter !== null || categoryFilter !== null;
  const visibleItems = useMemo(
    () =>
      railItems.filter(
        (l) =>
          (sizeFilter === null || l.size === sizeFilter) &&
          (categoryFilter === null || l.category === categoryFilter),
      ),
    [railItems, sizeFilter, categoryFilter],
  );

  // Staged picks; items already in the bag count as selected — they are
  // part of the bundle either way and the chip removes them.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const baggedIds = useMemo(
    () => new Set(hydrated ? bag.map((b) => b.listingId) : []),
    [hydrated, bag],
  );
  const selectedIds = useMemo(() => {
    const ids = new Set(picked);
    for (const item of railItems) if (baggedIds.has(item.id)) ids.add(item.id);
    return ids;
  }, [picked, railItems, baggedIds]);

  // Same-seller items already in the bag count toward the tier whether or
  // not they're staged in this rail — the progress line reads from these.
  // Bag ids resolve through the shared id resolver (live ids fetch, miss
  // drops) so the progress stays honest instead of undercounting.
  const bagIds = useMemo(
    () => (hydrated ? bag.map((b) => b.listingId) : []),
    [hydrated, bag],
  );
  const { items: bagListings } = useResolvedListings(bagIds);
  const sellerBagListings = useMemo(
    () =>
      bagListings.filter(
        (l) => l.sellerId === listing.sellerId && !l.isSold,
      ),
    [bagListings, listing.sellerId],
  );
  const sellerBagCount = sellerBagListings.length;
  const sellerMissing = Math.max(
    0,
    (LIVE ? liveMinItems : BUNDLE_RULE.minItems) - sellerBagCount,
  );

  const isSold = listing.isSold === true || listing.status === 'sold';
  const isOwner = !!user?.id && user.id === listing.sellerId;

  // The bundle as it stands — this listing + the seller's bagged items +
  // staged picks, deduped so count and discount stay honest.
  const bundleListings = useMemo(() => {
    const byId = new Map<string, Listing>();
    byId.set(listing.id, listing);
    for (const l of sellerBagListings) byId.set(l.id, l);
    for (const l of railItems) if (picked.has(l.id)) byId.set(l.id, l);
    return [...byId.values()];
  }, [listing, sellerBagListings, railItems, picked]);
  const {
    count: bundleCount,
    qualifies,
    missing,
    discount,
  } = useMemo(() => bundleProgressFor(bundleListings), [bundleListings]);

  // Live: the staged set priced through the same integer-pence projector
  // checkout runs — the saving shown here is the figure the order write
  // will charge. No pct → no saving claim at all.
  const livePlan = useMemo(
    () =>
      LIVE
        ? liveBundlePlan(
            bundleListings,
            new Map([[listing.sellerId, livePct]]),
            liveMinItems,
          )
        : null,
    [bundleListings, listing.sellerId, livePct, liveMinItems],
  );
  const liveQualifies = livePlan?.bySeller.has(listing.sellerId) ?? false;
  const liveDiscount = livePlan?.discountGbp ?? 0;
  const liveMissing = Math.max(0, liveMinItems - bundleCount);

  // Bundle unreachable → hide the row entirely (PDP stays honest).
  if (isSold || isOwner) return null;
  if (
    !sellerListings ||
    railItems.length < (LIVE ? liveMinItems : BUNDLE_RULE.minItems) - 1
  )
    return null;

  const sellerUsername = listing.seller?.username;

  // Filter chip row — one roving order across both facets: size chips
  // (0…s-1), category chips (s…s+c-1), then Clear. The single tab stop
  // is the first active filter, else the first chip.
  const sizeChips = facetHasChoice(facets.sizes) ? facets.sizes : [];
  const catChips = facetHasChoice(facets.categories) ? facets.categories : [];
  const clearIndex = sizeChips.length + catChips.length;
  const chipFocusIndex =
    sizeFilter !== null
      ? Math.max(
          sizeChips.findIndex((f) => f.value === sizeFilter),
          0,
        )
      : categoryFilter !== null
        ? sizeChips.length +
          Math.max(
            catChips.findIndex((f) => f.value === categoryFilter),
            0,
          )
        : 0;

  const clearFilters = () => {
    setSizeFilter(null);
    setCategoryFilter(null);
  };

  const toggleItem = (item: Listing) => {
    if (baggedIds.has(item.id)) {
      removeFromBag(item.id);
      show('Removed from bag', 'info');
      return;
    }
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  const handleAddAll = () => {
    const ids = [listing.id, ...selectedIds];
    addManyToBag(ids);
    const freshCount = ids.filter((id) => !baggedIds.has(id)).length;
    show(
      LIVE
        ? liveQualifies
          ? `Bundle of ${bundleCount} added — you save ${formatPrice(liveDiscount)}`
          : livePct > 0 && liveMissing > 0
            ? `Added ${freshCount} ${freshCount === 1 ? 'item' : 'items'} — ${liveMissing} more from this seller for ${livePct}% off`
            : `Added ${freshCount} ${freshCount === 1 ? 'item' : 'items'} — posts together`
        : qualifies
          ? `Bundle of ${bundleCount} added — you save ${formatPrice(discount)}`
          : `Added ${freshCount} ${freshCount === 1 ? 'item' : 'items'} — ${missing} more from this seller for ${pctLabel} off`,
      'success',
    );
  };

  return (
    <section
      id="bundle"
      className="scroll-mt-24 border-t border-border-subtle pt-4"
      aria-labelledby="bundle-upsell-title"
    >
      <div className="flex items-center gap-2">
        <Icon name="layers" size={16} className="shrink-0 text-text-secondary" />
        <h2 id="bundle-upsell-title" className="text-body-emphasis font-semibold text-text-primary">
          {LIVE && livePct <= 0 ? 'Bundle together' : 'Bundle and save'}
        </h2>
        {/* The tier chip only exists where the discount is real — fixture
            reads the demo rule; live reads the seller's server-published
            pct (0 = no chip, no claim). */}
        {LIVE && livePct <= 0 ? null : (
          <span className="ml-auto rounded-md bg-brand-subtle px-2.5 py-0.5 text-meta text-text-primary">
            {LIVE ? liveRuleLabel : BUNDLE_RULE_LABEL}
          </span>
        )}
      </div>
      <p className="mt-1 text-caption text-text-secondary">
        {sellerUsername
          ? `Buy together from @${sellerUsername} — one parcel${
              LIVE
                ? livePct > 0
                  ? `, ${liveRuleLabel}`
                  : ''
                : `, ${BUNDLE_RULE_LABEL}`
            }.`
          : `Buy together from this seller — one parcel${
              LIVE
                ? livePct > 0
                  ? `, ${liveRuleLabel}`
                  : ''
                : `, ${BUNDLE_RULE_LABEL}`
            }.`}
      </p>

      {/* In-bag progress — only when the bag already holds this seller's
          stock; count and shortfall come straight from the store. */}
      {hydrated && sellerBagCount > 0 ? (
        <p className="mt-1 text-caption text-text-secondary">
          <span className="tnum text-text-primary">{sellerBagCount}</span>
          {LIVE
            ? livePct > 0
              ? sellerMissing > 0
                ? ` already in your bag — add ${sellerMissing} more from this seller for ${livePct}% off.`
                : ` already in your bag — ${livePct}% off applies.`
              : ' already in your bag — posts together.'
            : sellerMissing > 0
              ? ` already in your bag — add ${sellerMissing} more from this seller for ${pctLabel} off.`
              : ` already in your bag — ${pctLabel} off applies.`}
        </p>
      ) : null}

      {/* Rail filters — size + category chips derived from the rail pool.
          A facet only renders when it offers a real choice (≥2 options),
          and every chip has at least one item behind it. A labelled
          toggle group (these filter, they don't navigate) with the
          roving-tabindex grammar: one tab stop — the first active
          filter, else the first chip — arrows/Home/End walk the row. */}
      {showFilterChips ? (
        <div
          role="group"
          className="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto"
          aria-label="Filter this seller's items"
          onKeyDown={onRovingKeyDown}
        >
          {sizeChips.map((f, i) => (
            <Chip
              key={f.value}
              selected={sizeFilter === f.value}
              data-roving-item
              tabIndex={rovingTabIndex(i, chipFocusIndex)}
              // WCAG 2.5.3 — the accessible name leads with the exact
              // visible text ("Size M 3"), so the {' '} separator below
              // is load-bearing: JSX eats the newline, and without it the
              // rendered text reads "Size M3", which no name can match.
              aria-label={`Size ${f.label} ${f.count} items — filter by size`}
              onClick={() =>
                setSizeFilter((v) => (v === f.value ? null : f.value))
              }
            >
              Size {f.label}
              {' '}
              <span className="tnum text-meta opacity-60">{f.count}</span>
            </Chip>
          ))}
          {catChips.map((f, i) => (
            <Chip
              key={f.value}
              selected={categoryFilter === f.value}
              data-roving-item
              tabIndex={rovingTabIndex(
                sizeChips.length + i,
                chipFocusIndex,
              )}
              aria-label={`${f.label} ${f.count} items — filter by category`}
              onClick={() =>
                setCategoryFilter((v) => (v === f.value ? null : f.value))
              }
            >
              {f.label}
              {' '}
              <span className="tnum text-meta opacity-60">{f.count}</span>
            </Chip>
          ))}
          {filtersActive ? (
            <button
              type="button"
              onClick={clearFilters}
              data-roving-item
              tabIndex={rovingTabIndex(clearIndex, chipFocusIndex)}
              className="pressable shrink-0 px-1.5 text-caption font-medium text-text-secondary hover:text-text-primary"
            >
              Clear
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Rail — other active listings; tap toggles the bundle pick. The
          -m-1/p-1 bleed keeps the selected ring from clipping at the
          scroll edges. */}
      {visibleItems.length > 0 ? (
        /* APG carousel + desktop edge affordances come from the shared
           Rail; the -m-1/p-1 bleed keeps the selected ring from clipping
           at the scroll edges. */
        <Rail
          label={
            sellerUsername
              ? `More items from @${sellerUsername}`
              : 'More items from this seller'
          }
          count={visibleItems.length}
          scrollerClassName="-m-1 mt-3 gap-2 p-1"
        >
            {visibleItems.map((item) => {
            const selected = selectedIds.has(item.id);
            return (
              <div key={item.id} role="listitem" aria-roledescription="slide" className="w-19 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleItem(item)}
                  aria-pressed={selected}
                  aria-label={`${selected ? 'Remove' : 'Add'} ${item.title} ${selected ? 'from' : 'to'} bundle`}
                  className="pressable relative block w-full overflow-hidden rounded-md"
                >
                  <span
                    className={[
                      'block overflow-hidden rounded-md',
                      selected ? 'ring-2 ring-brand ring-offset-2 ring-offset-surface' : '',
                    ].join(' ')}
                  >
                    <AppImage
                      src={getListingCoverUri(item.images)}
                      alt={item.title}
                      focalPoint={getCategoryFocalPoint(item.category)}
                      sizes="76px"
                      className="aspect-product w-full"
                    />
                  </span>
                  <span
                    className={[
                      'absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full',
                      selected
                        ? 'bg-brand text-text-inverse'
                        : 'bg-overlay text-scrim-text-primary',
                    ].join(' ')}
                  >
                    <Icon name={selected ? 'check' : 'plus'} filled={selected} size={14} />
                  </span>
                </button>
                <Link
                  href={`/item/${item.id}`}
                  className="clamp-1 tnum mt-1.5 block text-meta text-text-secondary hover:text-text-primary"
                >
                  {formatPrice(item.price)}
                </Link>
              </div>
            );
          })}
        </Rail>
      ) : (
        <p className="mt-3 text-caption text-text-muted">
          Nothing in the rail matches those filters —{' '}
          <button
            type="button"
            onClick={clearFilters}
            className="pressable font-medium text-text-secondary hover:text-text-primary"
          >
            clear them
          </button>
          .
        </p>
      )}

      {soldOutCount > 0 ? (
        <p className="mt-2 text-meta text-text-muted">
          {soldOutCount} {soldOutCount === 1 ? 'item' : 'items'} already sold — excluded.
        </p>
      ) : null}

      {/* Deep link into the dedicated builder — the full closet, not just
          the rail window; ?item= pre-stages the piece they came from. */}
      {sellerUsername ? (
        <Link
          href={`/u/${sellerUsername}/bundle?item=${listing.id}`}
          className="pressable mt-3 inline-flex items-center gap-1 text-caption font-medium text-text-secondary hover:text-text-primary"
        >
          Build a bundle
          <Icon name="forward" size={14} />
        </Link>
      ) : null}

      {/* Bundle ledger + bulk action — appears once a pick is staged */}
      {selectedIds.size > 0 ? (
        <div className="mt-3 border-t border-border-subtle pt-3">
          <p className="flex items-baseline justify-between text-caption">
            <span className="text-text-secondary">
              Bundle {bundleCount} {bundleCount === 1 ? 'item' : 'items'}
            </span>
            {LIVE ? (
              liveQualifies ? (
                <span className="tnum font-semibold text-success-text">
                  Save {livePct}% · −{formatPrice(liveDiscount)}
                </span>
              ) : livePct > 0 ? (
                <span className="text-text-muted">
                  Add {liveMissing} more to save {livePct}%
                </span>
              ) : (
                <span className="text-text-muted">Posts together</span>
              )
            ) : qualifies ? (
              <span className="tnum font-semibold text-success-text">
                Save {pctLabel} · −{formatPrice(discount)}
              </span>
            ) : (
              <span className="text-text-muted">
                Add {missing} more to save {pctLabel}
              </span>
            )}
          </p>
          <Button
            variant="secondary"
            size="md"
            fullWidth
            icon="bag"
            className="mt-2.5"
            onClick={handleAddAll}
          >
            Add all to bag
          </Button>
        </div>
      ) : null}
    </section>
  );
}
