'use client';

/**
 * LooksRail — "Looks to shop" module band. Port of the mobile
 * HomeLookBreak interruption: a quiet shelf of tall look tiles injected
 * between feed chunks so the grid doesn't read as a flat catalogue.
 * Tiles deep-link to /look/[id]; the media carries the identity
 * (creator + tagged count over a legibility scrim), same grammar as
 * the LookTile feed unit.
 */

import Link from 'next/link';
import { DATA_MODE } from '@/lib/api/client';
import { LOOKS, userById } from '@/lib/data/fixtures';
import { useLooksRail } from '@/lib/hooks/home-modules';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { ModuleSection, type ModuleCompositionProps } from './ModuleSection';
import { Rail } from '@/components/ui/Rail';

const LIVE = DATA_MODE === 'live';

interface LookRailRow {
  id: string;
  title?: string | null;
  coverImageUri: string;
  username: string | null;
  avatar: string | null;
  taggedCount: number;
}

export function LooksRail({ renderSection, enabled = true }: ModuleCompositionProps = {}) {
  const live = useLooksRail(12, enabled);
  // Live rows carry the creator object; fixtures resolve the id.
  const looks: LookRailRow[] = LIVE
    ? live.looks.map((look) => ({
        id: look.id,
        title: look.title,
        coverImageUri: look.coverImageUri,
        username: look.creator?.username ?? null,
        avatar: look.creator?.avatar ?? null,
        taggedCount: look.itemIds.length,
      }))
    : LOOKS.map((look) => {
        const creator = userById(look.creatorId);
        return {
          id: look.id,
          title: look.title,
          coverImageUri: look.coverImageUri,
          username: creator?.username ?? null,
          avatar: creator?.avatar ?? null,
          taggedCount: look.itemIds.length,
        };
      });
  // Live mode: no published looks (or still loading) → the band omits.
  return (
    <ModuleSection available={enabled && looks.length > 0} renderSection={renderSection} title="Looks to shop" moduleId="looks">
      <Rail label="Looks to shop">
        {looks.map((look) => {
          const { username, avatar, taggedCount } = look;
          return (
            /* listitem wraps the link — the role on the anchor itself
               would strip its implicit link role (see EntryBand). */
            <div key={look.id} role="listitem" className="w-32 shrink-0 snap-start sm:w-40">
            <Link
              href={`/look/${look.id}`}
              aria-label={`Open look${look.title ? ` ${look.title}` : ''} by @${username ?? 'member'}, ${taggedCount} tagged items`}
              className="pressable group block"
            >
              <div className="relative aspect-portrait overflow-hidden rounded-xl bg-surface-alt">
                <AppImage
                  src={look.coverImageUri}
                  alt={look.title ?? 'Look'}
                  fill
                  sizes="160px"
                  className="h-full w-full media-zoom"
                />
              </div>
              {/* Bare media + label below — the identity line lives on
                  the canvas, not on a scrim. */}
              <div className="mt-1.5 flex items-center gap-1.5 px-0.5">
                {avatar ? (
                  <Avatar src={avatar} name={username ?? 'member'} size={18} />
                ) : null}
                <span className="clamp-1 text-caption font-medium text-text-primary">
                  {username ? `@${username}` : 'Look'}
                </span>
                {taggedCount > 0 ? (
                  <span className="tnum ml-auto flex items-center gap-1 text-meta text-text-muted">
                    <Icon name="pricetag" size={12} />
                    {taggedCount}
                  </span>
                ) : null}
              </div>
            </Link>
            </div>
          );
        })}
      </Rail>
    </ModuleSection>
  );
}
