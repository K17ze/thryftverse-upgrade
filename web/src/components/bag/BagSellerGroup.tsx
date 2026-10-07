'use client';

/**
 * BagSellerGroup — one seller's slice of the bag: an identity header,
 * hairline-separated line items, and a "Bundle discount" ledger line when
 * the group meets BUNDLE_RULE. Groups that fall short get a quiet "add N
 * more" nudge instead — the rule is visible, never fabricated.
 *
 * Destructive-ish moves (remove, move-to-saved) confirm inline inside the
 * row — a one-line question with labelled Keep/confirm actions, never a
 * window.confirm.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Listing } from '@/lib/contracts/domain';
import { focusAdjacentGroupControl } from '@/lib/a11y/focus';
import { DATA_MODE } from '@/lib/api/client';
import { BUNDLE_RULE, BUNDLE_RULE_LABEL, type SellerGroup } from '@/lib/data/fixtures';
import { BUNDLE_DISCOUNT_MIN_ITEMS } from '@/lib/commerce/bundlePricing';
import { bundleSuggestions } from '@/lib/data/fixtures-commerce';
import { DISPATCH_SLA_DAYS } from '@/lib/commerce/dispatch';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils/format';
import { getCategoryFocalPoint, getListingCoverUri } from '@/lib/utils/media';

const pctLabel = `${Math.round(BUNDLE_RULE.discountPct * 100)}%`;

/**
 * The group's dispatch promise — the listing's own SLA when the contract
 * carries one, else the marketplace default (DISPATCH_SLA_DAYS). Never a
 * hard-coded "24–48h": that invented figure contradicted the PDP and
 * checkout, which both read the SLA canon.
 */
function groupDispatchLabel(items: Listing[]): string {
  const slaDays = items.find((l) => typeof l.dispatchSlaDays === 'number' && l.dispatchSlaDays > 0)
    ?.dispatchSlaDays;
  const days = Math.round(slaDays ?? DISPATCH_SLA_DAYS);
  return `Dispatches within ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** The quiet text-action grammar shared by the idle and confirming states. */
function TextAction({
  onClick,
  tone = 'default',
  ref,
  children,
}: {
  onClick: () => void;
  tone?: 'default' | 'danger';
  ref?: React.Ref<HTMLButtonElement>;
  children: React.ReactNode;
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={`pressable -my-1.5 rounded-sm py-2 text-caption font-medium ${
        tone === 'danger' ? 'text-danger-text hover:text-danger-text' : 'text-text-muted hover:text-text-primary'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * One line item — thumb, 2-line title, brand · size · condition meta, and
 * quiet text actions. Remove / move-to-saved swap the action row for an
 * inline confirm strip; nothing here opens a browser dialog.
 */
function BagLineItem({
  listing,
  onRemove,
  onSaveForLater,
}: {
  listing: Listing;
  onRemove: () => void;
  onSaveForLater: () => void;
}) {
  const [confirming, setConfirming] = useState<'remove' | 'save' | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef<'remove' | 'save' | null>(null);

  // The action row and the confirm strip swap on press — whichever side
  // held focus unmounts, so each transition moves focus explicitly:
  // into the strip's confirm button on open, back to the originating
  // action on Keep. A confirmed move/remove unmounts the whole row;
  // that path parks focus before the write runs (below).
  useEffect(() => {
    if (confirming !== null) {
      confirmRef.current?.focus();
    } else if (wasConfirming.current !== null) {
      (wasConfirming.current === 'save' ? saveRef : removeRef).current?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming]);

  /** A confirmed move/remove unmounts this row while the strip's button
   *  may still hold focus — park on the adjacent row's item link first,
   *  falling back to the main landmark when no sibling row exists (the
   *  notifications dismiss-row grammar). */
  const parkFocusBeforeUnmount = () => {
    if (
      focusAdjacentGroupControl(
        confirmRef.current,
        '[data-bag-row]',
        'a[href^="/item/"]',
      )
    )
      return;
    document.getElementById('main-content')?.focus({ preventScroll: true });
  };

  return (
    <li data-bag-row className="flex items-start gap-3.5 py-3.5">
      <Link
        href={`/item/${listing.id}`}
        className="group pressable relative w-20 shrink-0 overflow-hidden rounded-md bg-surface-alt"
        aria-label={listing.title}
      >
        <AppImage
          src={getListingCoverUri(listing.images)}
          alt={listing.title}
          focalPoint={getCategoryFocalPoint(listing.category)}
          sizes="80px"
          className="aspect-product w-full media-zoom"
        />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Link href={`/item/${listing.id}`} className="clamp-2 text-body font-medium text-text-primary hover:underline">
            {listing.title}
          </Link>
          <span className="tnum shrink-0 pt-0.5 text-body-emphasis font-bold text-text-primary">
            {formatPrice(listing.price)}
          </span>
        </div>
        <p className="clamp-1 mt-1 text-caption text-text-secondary">
          {[listing.brand, listing.size ? `Size ${listing.size}` : null, listing.condition]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {/* Secondary facts ride as quiet text — the filled tags were
            decorative chrome, and "Auth included" inferred a promise from
            price alone. The verified mark now repeats the contract's real
            authenticity.status, the same source the PDP reads. */}
        {(listing.likes ?? 0) > 15 ||
        listing.authenticity?.status === 'verified' ? (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 text-meta text-text-muted">
            {/* Purchase-intent social proof — only once the figure is
                plural and non-trivial; a lone save reads as noise. */}
            {(listing.likes ?? 0) > 15 ? (
              <span className="inline-flex items-center gap-1">
                <Icon name="heart" size={11} aria-hidden />
                {listing.likes} saves
              </span>
            ) : null}
            {listing.authenticity?.status === 'verified' ? (
              <span className="inline-flex items-center gap-1 text-commerce-trust">
                <Icon name="verified" size={11} aria-hidden />
                Verified authentic
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="mt-2.5 flex min-h-7 items-center gap-4">
          {confirming === null ? (
            <>
              <TextAction ref={saveRef} onClick={() => setConfirming('save')}>
                Save for later
              </TextAction>
              <span className="text-text-muted/40">·</span>
              <TextAction ref={removeRef} onClick={() => setConfirming('remove')}>
                Remove
              </TextAction>
            </>
          ) : confirming === 'save' ? (
            <>
              <span className="text-caption text-text-secondary">Move to Saved items?</span>
              <TextAction
                ref={confirmRef}
                onClick={() => {
                  parkFocusBeforeUnmount();
                  onSaveForLater();
                }}
              >
                Move
              </TextAction>
              <TextAction onClick={() => setConfirming(null)}>Keep in bag</TextAction>
            </>
          ) : (
            <>
              <span className="text-caption text-text-secondary">Remove from bag?</span>
              <TextAction
                ref={confirmRef}
                tone="danger"
                onClick={() => {
                  parkFocusBeforeUnmount();
                  onRemove();
                }}
              >
                Remove
              </TextAction>
              <TextAction onClick={() => setConfirming(null)}>Keep</TextAction>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

export function BagSellerGroup({
  group,
  onRemove,
  onSaveForLater,
  liveBundlePct = 0,
  liveBundleSaving = 0,
  liveHasMoreStock = false,
}: {
  group: SellerGroup;
  onRemove: (listingId: string) => void;
  onSaveForLater: (listingId: string) => void;
  /** W26-B live mode: the seller's server-published bundle pct (0 = no
   *  offer). The group must still reach BUNDLE_DISCOUNT_MIN_ITEMS. */
  liveBundlePct?: number;
  /** The server-priced saving for this group — from liveBundlePlan. */
  liveBundleSaving?: number;
  /** Live hint gate — the seller has more buyable stock to add. */
  liveHasMoreStock?: boolean;
}) {
  const username = group.seller?.username ?? null;
  const isLive = DATA_MODE === 'live';
  const missing = Math.max(0, BUNDLE_RULE.minItems - group.items.length);
  const progressPct = Math.min(100, Math.round((group.items.length / BUNDLE_RULE.minItems) * 100));

  const hasMoreStock =
    missing > 0 &&
    bundleSuggestions(
      group.sellerId,
      new Set(group.items.map((i) => i.id)),
      missing,
    ).length >= missing;
  const hintHref = username
    ? `/u/${username}/bundle`
    : `/item/${group.items[0]?.id ?? ''}#bundle`;

  // Live bundle offer — the seller's real pct (server-publishsed) against
  // the shared 2-item minimum. A pct of 0 means no chrome at all.
  const livePct = isLive && liveBundlePct > 0 ? liveBundlePct : 0;
  const liveMissing = Math.max(0, BUNDLE_DISCOUNT_MIN_ITEMS - group.items.length);
  const liveQualifies = livePct > 0 && group.items.length >= BUNDLE_DISCOUNT_MIN_ITEMS;
  const livePctLabel = `${livePct}%`;

  return (
    <section aria-label={username ? `Items from @${username}` : 'Seller items'} className="py-7 first:pt-0 last:pb-0">
      {/* Seller Identity & Location */}
      <header className="flex flex-wrap items-center justify-between gap-3 pb-3">
        <div className="flex items-center gap-2.5">
          {username ? (
            <Link href={`/u/${username}`} className="pressable shrink-0" aria-label={`@${username}`}>
              <Avatar src={group.seller?.avatar} name={username} size={32} />
            </Link>
          ) : null}
          <div>
            <h2 className="text-body-emphasis font-bold text-text-primary">
              {username ? `@${username}` : 'Seller'}{' '}
              <span className="tnum text-caption font-normal text-text-muted">
                · {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                {/* "post together" is fixture-only — live orders bill
                    postage per item, so the copy would imply a combined
                    charge the server never makes (W27-D). */}
                {!isLive && group.items.length > 1 ? ' · post together' : ''}
              </span>
            </h2>
            <p className="text-meta text-text-muted">
              {group.seller?.location ?? 'United Kingdom'} · {groupDispatchLabel(group.items)}
            </p>
          </div>
        </div>

        {/* Bundle-discount chrome: fixture renders the demo BUNDLE_RULE;
            live renders only the seller's real pct — a positive
            bundleDiscountPct the server published and will price. */}
        {!isLive && group.qualifies ? (
          <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-success-subtle px-3 py-1 text-caption font-semibold text-success-text">
            <Icon name="check" size={14} />
            {pctLabel} bundle discount applied
          </span>
        ) : !isLive && hasMoreStock ? (
          <Link
            href={hintHref}
            className="pressable relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-border px-4 text-body font-medium text-text-primary hover:border-text-muted"
          >
            Add {missing} more for {pctLabel} off
            <Icon name="forward" size={12} />
          </Link>
        ) : isLive && liveQualifies ? (
          <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-success-subtle px-3 py-1 text-caption font-semibold text-success-text">
            <Icon name="check" size={14} />
            {livePctLabel} bundle discount applied
          </span>
        ) : isLive && livePct > 0 && liveMissing > 0 && liveHasMoreStock ? (
          <Link
            href={hintHref}
            className="pressable relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-border px-4 text-body font-medium text-text-primary hover:border-text-muted"
          >
            Add {liveMissing} more for {livePctLabel} off
            <Icon name="forward" size={12} />
          </Link>
        ) : null}
      </header>

      {/* Bundle progress — one line + a thin bar on canvas. Fixture sells
          the demo rule; live renders the same strip only while the seller
          actually offers a pct (a real rate the server prices). */}
      {!isLive ? (
      <div className="pb-4 pt-1">
        <div className="flex items-center justify-between gap-2 text-caption font-medium">
          <span className="flex items-center gap-1.5 text-text-secondary">
            <Icon name="pricetag" size={14} className={group.qualifies ? 'text-success-text' : 'text-brand'} />
            {group.qualifies
              ? `Bundle discount unlocked (${BUNDLE_RULE_LABEL})`
              : `Add ${missing} more ${missing === 1 ? 'item' : 'items'} from this seller to get ${pctLabel} off`}
          </span>
          <span className="tnum shrink-0 text-text-muted">
            {group.items.length} / {BUNDLE_RULE.minItems} items
          </span>
        </div>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-border-subtle">
          <div
            className={`h-full origin-left transition-[transform,background-color] duration-300 ${
              group.qualifies ? 'bg-success-text' : 'bg-brand'
            }`}
            style={{ transform: `scaleX(${progressPct / 100})` }}
          />
        </div>
      </div>
      ) : livePct > 0 ? (
      <div className="pb-4 pt-1">
        <div className="flex items-center justify-between gap-2 text-caption font-medium">
          <span className="flex items-center gap-1.5 text-text-secondary">
            <Icon name="pricetag" size={14} className={liveQualifies ? 'text-success-text' : 'text-brand'} />
            {liveQualifies
              ? `Bundle discount unlocked (${livePctLabel} off)`
              : `Add ${liveMissing} more ${liveMissing === 1 ? 'item' : 'items'} from this seller to get ${livePctLabel} off`}
          </span>
          <span className="tnum shrink-0 text-text-muted">
            {group.items.length} / {BUNDLE_DISCOUNT_MIN_ITEMS} items
          </span>
        </div>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-border-subtle">
          <div
            className={`h-full origin-left transition-[transform,background-color] duration-300 ${
              liveQualifies ? 'bg-success-text' : 'bg-brand'
            }`}
            style={{
              transform: `scaleX(${Math.min(100, Math.round((group.items.length / BUNDLE_DISCOUNT_MIN_ITEMS) * 100)) / 100})`,
            }}
          />
        </div>
      </div>
      ) : null}

      <ul className="divide-y divide-border-subtle border-y border-border-subtle">
        {group.items.map((item) => (
          <BagLineItem
            key={item.id}
            listing={item}
            onRemove={() => onRemove(item.id)}
            onSaveForLater={() => onSaveForLater(item.id)}
          />
        ))}
      </ul>

      {!isLive && group.qualifies ? (
        <div className="flex justify-between pt-3 text-caption">
          <span className="flex items-center gap-1.5 font-medium text-text-secondary">
            <Icon name="pricetag" size={14} className="text-success-text" />
            Bundle savings ({BUNDLE_RULE_LABEL})
          </span>
          <span className="tnum font-bold text-success-text">−{formatPrice(group.discount)}</span>
        </div>
      ) : null}

      {/* Live: the group-level saving — the same figure the server quotes
          per order (integer pence, per-item half-up). */}
      {isLive && liveQualifies && liveBundleSaving > 0 ? (
        <div className="flex justify-between pt-3 text-caption">
          <span className="flex items-center gap-1.5 font-medium text-text-secondary">
            <Icon name="pricetag" size={14} className="text-success-text" />
            Bundle saving ({livePctLabel} off)
          </span>
          <span className="tnum font-bold text-success-text">−{formatPrice(liveBundleSaving)}</span>
        </div>
      ) : null}
    </section>
  );
}
