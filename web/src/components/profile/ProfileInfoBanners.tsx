import React from 'react';
import { Icon } from '@/components/ui/Icon';
import { ProfileShopLinks } from './ProfileShopLinks';
import { formatDate } from '@/lib/utils/format';
import type { User } from '@/lib/contracts/domain';
import type { PublicProfile } from '@/lib/api/services/users';

export function ProfileInfoBanners({
  user,
  aggregate,
  closetVisible,
  closetItemCount,
  forSaleCount,
  closetThumbs,
  showMosaic,
}: {
  user: User;
  aggregate?: PublicProfile | null;
  closetVisible: boolean;
  /** Real closet total (server stats / countable fixture closet) — the
   *  paged grid's loaded length is a window, never the claim. */
  closetItemCount: number;
  /** Active (for-sale) total from the same server stats — the bundle row
   *  only earns its place when the member can actually fill a parcel. */
  forSaleCount?: number;
  closetThumbs: string[];
  showMosaic: boolean;
}) {
  const away = aggregate?.away ?? null;
  const trader = aggregate?.trader ?? null;
  const storefront = aggregate?.storefront ?? null;

  return (
    <>
      {/* Away banner — the aggregate is the authoritative, privacy-aware
          away source (mobile UserProfileHeader grammar). Informational;
          buy/offer CTAs are gated at the listing level. */}
      {away?.holidayMode === true ? (
        <div className="mx-4 mt-4 flex items-start gap-2.5 border-y border-border-subtle py-3 sm:mx-6">
          <Icon name="pause" size={18} className="mt-0.5 shrink-0 text-text-muted" />
          <div className="min-w-0">
            <p className="text-body font-semibold text-text-primary">
              This shop is on holiday
            </p>
            <p className="mt-0.5 text-meta text-text-muted">
              {away.awayMessage?.trim() ||
                'The seller is away right now. Listings are paused and will return when they are back.'}
            </p>
            {away.holidayModeUntil ? (
              <p className="mt-0.5 text-meta text-text-muted">
                Back {formatDate(away.holidayModeUntil)}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Storefront announcement — the seller's shop greeting. Plain text
          with spacing, no decorative container (native grammar). */}
      {storefront?.announcement?.trim() ? (
        <p className="mx-4 mt-4 text-body text-text-primary sm:mx-6">
          {storefront.announcement.trim()}
        </p>
      ) : null}

      {/* DSA Art. 30 trader disclosure — legally required in EU/UK.
          Factual meta rows under a hairline; legal details only render
          for classified traders (mobile UserProfileHeader). */}
      {trader ? (
        <div className="mx-4 mt-3 border-t border-border-subtle pt-2.5 sm:mx-6">
          <p className="text-meta font-semibold text-text-primary">
            {trader.classification === 'trader' ? 'Business seller' : 'Private seller'}
          </p>
          {trader.classification === 'trader' ? (
            <>
              {trader.legalName ? (
                <p className="mt-0.5 text-meta text-text-muted">{trader.legalName}</p>
              ) : null}
              {trader.address ? (
                <p className="mt-0.5 text-meta text-text-muted">{trader.address}</p>
              ) : null}
              {trader.registrationNumber ? (
                <p className="mt-0.5 text-meta text-text-muted">
                  Reg: {trader.registrationNumber}
                </p>
              ) : null}
              {trader.vatNumber ? (
                <p className="mt-0.5 text-meta text-text-muted">VAT: {trader.vatNumber}</p>
              ) : null}
              {trader.contactEmail ? (
                <p className="mt-0.5 text-meta text-text-muted">{trader.contactEmail}</p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {/* The curated featured rail lives inside the For sale tab now —
          the shop-local search/sort controls must sit above it so hiding
          it while browsing never moves the focused input (native
          UserProfileHeader grammar). */}

      <div className="lg:hidden">
        <ProfileShopLinks user={user} closetVisible={closetVisible}
          closetItemCount={closetItemCount} forSaleCount={forSaleCount}
          closetThumbs={closetThumbs} showMosaic={showMosaic} />
      </div>
    </>
  );
}
