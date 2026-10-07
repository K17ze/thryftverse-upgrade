'use client';

/**
 * CollectionHeader — collection presentation header.
 * Either a bare 4-item hero mosaic strip or no media at all (seller
 * closets) — the title, owner link, counts and privacy tags always live
 * in the same flat typography block below, never over a scrim.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';

interface CollectionHeaderProps {
  showHero: boolean;
  heroThumbs: string[];
  title: string;
  isPrivate?: boolean;
  archived?: boolean;
  owner?: {
    username: string;
    avatar?: string;
    isVerified?: boolean;
  } | null;
  itemCount: number;
  meta?: string;
  description?: string | null;
}

export function CollectionHeader({
  showHero,
  heroThumbs,
  title,
  isPrivate,
  archived,
  owner,
  itemCount,
  meta,
  description,
}: CollectionHeaderProps) {
  return (
    <div>
      {/* Cover hero — a bare media strip; the title/meta live in the flat
          header block below (one header grammar whether or not the
          collection has covers). Media is the colour, text stays off it. */}
      {showHero ? (
        <div className="mx-4 mt-1 grid h-44 grid-cols-4 gap-0.5 overflow-hidden rounded-xl sm:mx-6 sm:h-56 lg:h-64">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="relative overflow-hidden">
              {heroThumbs[i] ? (
                <AppImage
                  src={heroThumbs[i]}
                  alt=""
                  fill
                  sizes="25vw"
                  className="h-full w-full"
                  priority={i === 0}
                />
              ) : (
                <div className="h-full w-full bg-surface-alt" />
              )}
            </div>
          ))}
        </div>
      ) : null}

      <div className={`px-4 pb-4 sm:px-6 ${showHero ? 'pt-3' : 'pt-2'}`}>
        <div className="flex items-center gap-2">
          <h1 className="text-screen-title text-text-primary">{title}</h1>
          {isPrivate ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-surface-alt px-2 py-1 text-meta font-semibold text-text-secondary">
              <Icon name="lock" size={12} />
              Private
            </span>
          ) : null}
          {archived ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-surface-alt px-2 py-1 text-meta font-semibold text-text-secondary">
              Archived
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-text-muted">
          {owner ? (
            <>
              <Link
                href={`/u/${owner.username}`}
                className="flex items-center gap-1.5 hover:opacity-80"
              >
                <Avatar src={owner.avatar} name={owner.username} size={20} />
                <span className="font-semibold text-text-secondary">
                  @{owner.username}
                </span>
              </Link>
              <span aria-hidden>·</span>
            </>
          ) : null}
          <span className="tnum">
            {itemCount} {itemCount === 1 ? 'item' : 'items'}
          </span>
          {meta ? (
            <>
              <span aria-hidden>·</span>
              <span>{meta}</span>
            </>
          ) : null}
        </div>
        {description ? (
          <p className="clamp-3 mt-2 max-w-compact text-body text-text-secondary">
            {description}
          </p>
        ) : null}
      </div>
    </div>
  );
}
