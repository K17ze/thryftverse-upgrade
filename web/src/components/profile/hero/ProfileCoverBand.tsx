'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { Listing, User } from '@/lib/contracts/domain';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import {
  ClosetMediaMosaic,
  closetMosaicCells,
  CLOSET_MOSAIC_MIN,
} from '@/components/closet/ClosetMediaMosaic';

interface ProfileCoverBandProps {
  user: User;
  closetMedia?: Listing[];
  listingCount?: number;
  /** Owner only — the EditProfilePreview camera affordance deep-linking to
   *  /profile/edit?focus=cover. Rides over whichever band renders. */
  editable?: boolean;
}

export function ProfileCoverBand({
  user,
  closetMedia,
  listingCount,
  editable = false,
}: ProfileCoverBandProps) {
  const mosaicCells = useMemo(() => closetMosaicCells(closetMedia ?? []), [closetMedia]);
  const hasCoverMedia = Boolean(user.coverPhoto || user.coverVideo);
  const showMosaic = !hasCoverMedia && mosaicCells.length >= CLOSET_MOSAIC_MIN;

  // 44px invisible-chrome target, scrim glyph over media — anchored to the
  //  content gutter so it tracks the column on wide viewports too.
  const coverEdit = editable ? (
    <Link
      href="/profile/edit?focus=cover"
      aria-label="Edit cover photo"
      className="pressable absolute bottom-2 right-4 z-10 flex h-11 w-11 items-center justify-center rounded-full text-scrim-text-primary drop-scrim hover:bg-black/25 sm:right-6"
    >
      <Icon name="camera" size={20} />
    </Link>
  ) : null;

  if (hasCoverMedia) {
    return (
      <div className="relative left-1/2 h-36 w-screen -translate-x-1/2 overflow-hidden sm:h-48 lg:h-64 xl:h-72">
        {/* Contained-crop art direction: portrait covers keep the
            upper-third subject instead of a dead-centre slice. Scoped
            to lg+ so the mobile crop stays untouched. */}
        {user.coverPhoto ? (
          <AppImage
            src={user.coverPhoto}
            alt=""
            fill
            sizes="100vw"
            imgClassName="lg:object-[50%_35%]"
            className="h-full w-full"
            priority
          />
        ) : null}
        {/* Cover video — muted ambient loop layered over the photo,
            which stays mounted as poster + load-error fallback
            (mobile FlagshipProfileMedia coverVideoUri grammar). */}
        {user.coverVideo ? (
          <video
            src={user.coverVideo}
            poster={user.coverPhoto}
            autoPlay
            muted
            loop
            playsInline
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover lg:object-[50%_35%]"
          />
        ) : null}
        {/* Media scrims — top fade for floating-control contrast, bottom
            fade softens the avatar seam (mobile ProfileHeaderHero grammar). */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/30 to-transparent"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/10 to-transparent"
        />
        {coverEdit}
      </div>
    );
  }

  if (showMosaic) {
    return (
      <div className="relative">
        <ClosetMediaMosaic
          cells={mosaicCells}
          ownerId={user.id}
          username={user.username}
          itemCount={listingCount ?? user.listingCount}
        />
        {coverEdit}
      </div>
    );
  }

  // No band to ride — the owner's cover affordance still needs a target.
  // A zero-height anchor floats the same quiet camera over the hero's
  // top-right gutter (flat canvas → muted glyph, no scrim needed), so a
  // coverless profile still reaches /profile/edit?focus=cover without a
  // fabricated empty band.
  return editable ? (
    <div className="relative">
      <Link
        href="/profile/edit?focus=cover"
        aria-label="Add a cover photo"
        className="pressable absolute right-4 top-2 z-10 flex h-11 w-11 items-center justify-center rounded-full text-text-muted hover:bg-surface-alt sm:right-6"
      >
        <Icon name="camera" size={20} />
      </Link>
    </div>
  ) : null;
}
