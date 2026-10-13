'use client';

/**
 * ShopRail — the "Featured" listing window under a profile's identity
 * stack (mobile shopRailItems grammar). Quiet shelf rows, no pills. Owner
 * mode carries an Edit affordance that opens the pin sheet. Renders
 * nothing when the member has no featured items.
 */

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { CheckMark } from '@/components/ui/CheckMark';
import { Rail } from '@/components/ui/Rail';
import { SoldOverlay } from '@/components/ui/SoldOverlay';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { formatPrice } from '@/lib/utils/format';
import type { Listing } from '@/lib/contracts/domain';
import { getListingCoverUri } from '@/lib/utils/media';
import { parseApiError } from '@/lib/api/http';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  MAX_FEATURED,
  useSetShopRailPins,
  useShopRail,
  type ShopRailItem,
} from './shopRailData';

interface ShopRailProps {
  ownerId: string;
  /** Owner mode shows the Edit affordance and applies the pin overlay. */
  isOwner?: boolean;
  /** Seller's listings — required for the owner pin sheet. */
  listings?: Listing[];
}

export function ShopRail({ ownerId, isOwner = false, listings = [] }: ShopRailProps) {
  const rail = useShopRail(ownerId, isOwner, listings);
  const { items, pinIds } = rail;
  const [pinOpen, setPinOpen] = useState(false);
  const setPins = useSetShopRailPins();
  const { show } = useToast();

  const [draft, setDraft] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<'unknown' | 'error' | null>(null);
  const owner = useRef(ownerId);
  owner.current = ownerId;
  const pendingSave = useRef(false);
  useEffect(() => {
    setPinOpen(false);
    setDraft([]);
    setSaving(false);
    setOutcome(null);
    pendingSave.current = false;
  }, [ownerId]);

  const pinnable = useMemo(() => listings.filter((l) => !l.isSold && l.status !== 'sold'), [listings]);

  if (rail.isSuccess && items.length === 0 && !isOwner) return null;

  return (
    <section aria-label="Featured items" className="mt-6 lg:mt-4">
      <div className="flex items-center justify-between px-4 sm:px-6">
        <h2 className="text-section-title text-text-primary">Featured</h2>
        {isOwner ? (
          <button
            type="button"
            onClick={() => {
              if (pinIds === null || rail.isError || rail.isFetching) return;
              setDraft(pinIds);
              setOutcome(null);
              setPinOpen(true);
            }}
            disabled={pinIds === null || rail.isError || rail.isFetching}
            className="pressable -mx-1.5 -my-2.5 rounded-sm px-1.5 py-2.5 text-body font-medium text-brand disabled:opacity-40"
          >
            Edit
          </button>
        ) : null}
      </div>

      {rail.isError ? (
        <div className="flex min-h-20 items-center justify-between gap-4 px-4 sm:px-6" role="status">
          <p className="text-caption text-text-muted">Featured items couldn’t be loaded.</p>
          <Button variant="outline" size="sm" disabled={rail.isFetching} onClick={() => void rail.refetch()}>
            {rail.isFetching ? 'Checking…' : 'Retry'}
          </Button>
        </div>
      ) : rail.isLoading ? (
        <div role="status" aria-label="Loading featured items" className="mt-3 flex gap-3 px-4 sm:px-6">
          {[0, 1].map((slot) => <div key={slot} className="w-33 shrink-0 lg:flex lg:w-64 lg:items-center lg:gap-3">
            <Skeleton className="aspect-portrait w-full lg:w-15 lg:shrink-0" />
            <div className="mt-2 space-y-2 lg:mt-0 lg:flex-1"><Skeleton className="h-4 w-3/4"/><Skeleton className="h-3 w-full"/><Skeleton className="h-4 w-12"/></div>
          </div>)}
        </div>
      ) : items.length === 0 ? (
        <p className="px-4 py-3 text-body text-text-muted sm:px-6">
          Pin up to {MAX_FEATURED} listings to lead your shop.
        </p>
      ) : (
        <Rail
          label="Featured items"
          count={items.length}
          scrollerClassName="-mx-1 mt-3 gap-3 px-4 pb-1 sm:px-6"
        >
          {items.map((item) => (
            /* display:contents keeps the card's own width/shrink classes
               as the flex item — the link root can't take role="listitem"
               without losing link semantics. */
            <div key={item.id} role="listitem" className="contents">
              <ShopRailCard item={item} />
            </div>
          ))}
        </Rail>
      )}

      <Sheet
        open={pinOpen}
        onClose={() => { if (!pendingSave.current) setPinOpen(false); }}
        title="Pin items"
        maxWidth={480}
      >
        <p className="px-5 pb-2 text-meta text-text-muted">
          Choose up to {MAX_FEATURED} listings to feature on your profile.
        </p>
        <div className="space-y-1 px-4">
          {pinnable.map((l) => {
            const pinned = draft.includes(l.id);
            return (
              <button
                key={l.id}
                type="button"
                disabled={saving || outcome === 'unknown'}
                onClick={() =>
                  setDraft((d) =>
                    pinned ? d.filter((id) => id !== l.id) : d.length < MAX_FEATURED ? [...d, l.id] : d,
                  )
                }
                aria-pressed={pinned}
                className="pressable flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-surface-alt"
              >
                <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-surface-alt">
                  <AppImage
                    src={getListingCoverUri(l.images)}
                    alt=""
                    fill
                    sizes="48px"
                    className="h-full w-full"
                    fallbackIcon="heart"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="clamp-1 block text-body text-text-primary">{l.title}</span>
                  <span className="tnum text-meta text-text-muted">{formatPrice(l.price)}</span>
                </span>
                <CheckMark checked={pinned} />
              </button>
            );
          })}
          {pinnable.length === 0 ? (
            <p className="py-4 text-center text-body text-text-muted">
              No active listings to pin yet.
            </p>
          ) : null}
        </div>
        {outcome ? <div role="status" className="px-5 pt-4">
          <p className={`text-caption ${outcome === 'unknown' ? 'text-warning-text' : 'text-danger-text'}`}>
            {outcome === 'unknown' ? 'The save result is unconfirmed. Check your featured items before making another change.' : 'Featured items could not be saved. Your selection is still here.'}
          </p>
          {outcome === 'unknown' ? <Button variant="outline" size="sm" className="mt-3" disabled={rail.isFetching} onClick={async () => {
            const currentOwner = ownerId;
            const result = await rail.refetch();
            if (owner.current !== currentOwner || !result.isSuccess || result.data.pinIds === null) return;
            setDraft(result.data.pinIds);
            setOutcome(null);
          }}>{rail.isFetching ? 'Checking…' : 'Check featured items'}</Button> : null}
        </div> : null}
        <div className="mt-4 flex gap-2 px-4 pb-5">
          <Button
            variant="outline"
            disabled={saving}
            className="flex-1"
            onClick={() => setPinOpen(false)}
          >
            Cancel
          </Button>
          <Button
            className="flex-1"
            disabled={saving || outcome === 'unknown' || rail.isFetching || rail.isError || pinIds === null}
            onClick={async () => {
              if (pendingSave.current || outcome === 'unknown') return;
              pendingSave.current = true;
              setSaving(true);
              setOutcome(null);
              const currentOwner = ownerId;
              try {
                const persisted = await setPins(currentOwner, draft);
                if (owner.current !== currentOwner) return;
                setPinOpen(false);
                show(persisted === 'server' ? 'Featured items updated' : persisted === 'device' ? 'Featured items saved on this device' : 'Featured items updated for this session', 'success');
              } catch (error) {
                if (owner.current !== currentOwner) return;
                const parsed = parseApiError(error);
                setOutcome(parsed.code === 'OFFLINE_WRITE_NOT_SUBMITTED' || (parsed.status !== undefined && parsed.status >= 400 && parsed.status < 500) ? 'error' : 'unknown');
              } finally {
                if (owner.current === currentOwner) { pendingSave.current = false; setSaving(false); }
              }
            }}
          >
            {saving ? 'Saving…' : `Save (${draft.length})`}
          </Button>
        </div>
      </Sheet>
    </section>
  );
}

function ShopRailCard({ item }: { item: ShopRailItem }) {
  // Name from content. The card already prints brand, title and price in the
  // order a buyer reads them; the aria-label this link used to carry said
  // "{title}, {price}" and dropped the brand line the card shows, which is
  // WCAG 2.4.4 / 2.5.6 (axe `label-content-name-mismatch`): every word on the
  // tile has to appear in its own name.
  return (
    <Link
      href={`/item/${item.id}`}
      className="pressable group block w-33 shrink-0 lg:flex lg:w-64 lg:items-center lg:gap-3"
    >
      <div className="relative block aspect-portrait overflow-hidden rounded-xl bg-surface-alt lg:w-15 lg:shrink-0 lg:rounded-md">
        <AppImage
          src={item.imageUri}
          alt=""
          fill
          sizes="(min-width: 1024px) 60px, 132px"
          className="h-full w-full media-zoom"
          fallbackIcon="heart"
        />
        {/* Sold — the shared overlay grammar, identical to closet tiles. */}
        {item.isSold ? <SoldOverlay size="sm" /> : null}
      </div>
      <span className="min-w-0 lg:flex-1">
      <span className="clamp-1 mt-1.5 block text-body font-medium text-text-primary lg:mt-0">
        {item.brand ?? item.title}
      </span>
      <span className="clamp-1 block text-meta text-text-muted">
        {item.brand ? item.title : ''}
      </span>
      <span className="tnum block text-body font-semibold text-text-primary">
        {formatPrice(item.price)}
      </span>
      </span>
    </Link>
  );
}
