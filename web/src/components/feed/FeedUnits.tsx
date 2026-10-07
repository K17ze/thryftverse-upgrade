'use client';

/**
 * Authored feed units — Look, Poster, Moodboard, Editorial tiles and the
 * recommendation break. Media is the label: identity rides as a quiet
 * meta line under the media (Vinted-bare grammar — the gradient scrim
 * caption was the assembled tell), kept at a fixed SOCIAL_META_PX height
 * so the masonry distributor's estimate stays exact. Only the editorial
 * hero keeps an on-media headline — that text IS the art direction.
 */

import Link from 'next/link';
import type { MouseEvent } from 'react';
import type {
  LookFeedUnit,
  PosterFeedUnit,
  MoodboardFeedUnit,
  EditorialFeedUnit,
  RecommendationBreakFeedUnit,
} from '@/lib/contracts/domain';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { ProductTile, PRODUCT_TILE_SIZES } from '@/components/cards/ProductTile';
import { isUsableUri } from '@/lib/utils/media';
import { unitRatio } from './masonry/MasonryTypes';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';

/** Unauthored editorial units default to this cinematic ratio — the
 *  tile render and the masonry distributor must share the same value or
 *  the column heights lie. */
export const DEFAULT_EDITORIAL_ASPECT_RATIO = 1.9;

/**
 * Content-type badge — the glanceable unit identifier (Instagram's
 * documented micro-badge fix). A bare glyph pinned top-right —
 * `drop-scrim` for legibility over media, no containing circle (the same
 * bare/scrim-only affordance grammar as the tile's save and dismiss
 * glyphs). At a scan, look ≠ poster ≠ board.
 */
function UnitTypeChip({ icon, label }: { icon: AppIconName; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="pointer-events-none absolute right-2 top-2 flex h-7 w-7 items-center justify-center text-scrim-text-primary"
    >
      <Icon name={icon} size={18} className="drop-scrim" />
    </span>
  );
}

export function LookTile({ unit, priority }: { unit: LookFeedUnit; priority?: boolean }) {
  const { show } = useToast();
  const { requireAuth } = useSignupWall();
  const hydrated = useHydrated();
  const savedLook = useStore((s) => s.savedLooks.includes(unit.lookId));
  const toggleSavedLook = useStore((s) => s.toggleSavedLook);
  const saved = hydrated && savedLook;

  const handleSave = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth('save_item')) return;
    const removing = saved;
    // Optimistic + revert lives in the store (writeThroughLook); the
    // boolean result decides between confirmation and rollback copy —
    // same honesty grammar as the listing tile's saved/wishlist buttons.
    void toggleSavedLook(unit.lookId).then((ok) => {
      show(
        ok
          ? removing
            ? 'Removed from saved'
            : 'Look saved'
          : 'Couldn’t sync — saved looks restored',
        ok ? 'info' : 'error',
      );
    });
  };

  return (
    // Stretched-link grammar (same as ProductTile): the media box plus
    // the fixed-height caption are the only in-flow nodes — the caption
    // is exactly SOCIAL_META_PX, which the masonry distributor reserves
    // verbatim, so this unit still needs no observer.
    <div className="group relative pressable">
      <div className="relative overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={unit.coverImageUri}
          alt="Look"
          // unitRatio is the shared resolver the masonry distributor uses —
          // render and span estimate must agree or the column heights lie.
          aspectRatio={unitRatio(unit)}
          naturalWidth={unit.coverWidth}
          naturalHeight={unit.coverHeight}
          sizes={PRODUCT_TILE_SIZES}
          priority={priority}
          className="media-zoom"
        />
        {/* Quick save — look saves are a real edge (savedLooks →
            /looks/:id/save), so the hover affordance writes honestly.
            Posters, boards and editorials have no save contract on this
            stack, so those units stay media-only rather than fake one.
            Sits left of the type chip at the same optical centre. */}
        <button
          type="button"
          onClick={handleSave}
          aria-label={saved ? 'Remove look from saved' : 'Save look'}
          aria-pressed={saved}
          className="quick-actions pressable absolute right-10 top-0 z-elevated flex h-11 w-11 items-center justify-center transition-opacity"
        >
          <Icon
            name="bookmark"
            filled={saved}
            size={20}
            className={saved ? 'text-scrim-warning drop-scrim' : 'text-scrim-text-primary drop-scrim'}
          />
        </button>
        <UnitTypeChip icon="layers" label="Look" />
      </div>
      {/* Identity — under-media meta line, never a scrim caption: the
          wall reads media-first like the listing tiles around it. The
          h-8 box is SOCIAL_META_PX exactly (masonry reserves it); a
          missing handle falls back to the unit's own name. */}
      <div className="flex h-8 items-center gap-1.5 px-0.5">
        {isUsableUri(unit.creatorAvatarUri) ? (
          <Avatar src={unit.creatorAvatarUri} name={unit.creatorUsername} size={16} />
        ) : null}
        <span className="min-w-0 truncate text-meta text-text-muted">
          {unit.creatorUsername ? `@${unit.creatorUsername}` : 'Look'}
          {unit.itemCount
            ? ` · ${unit.itemCount} ${unit.itemCount === 1 ? 'item' : 'items'}`
            : ''}
        </span>
      </div>
      <Link
        href={`/look/${unit.lookId}`}
        className="absolute inset-0 z-[1] rounded-xl"
        aria-label={`Open look${unit.creatorUsername ? ` by @${unit.creatorUsername}` : ''}`}
      />
    </div>
  );
}

export function PosterTile({ unit, priority }: { unit: PosterFeedUnit; priority?: boolean }) {
  return (
    <Link
      href={`/poster/${unit.storyId}`}
      className="pressable group block"
      aria-label={`Open poster story${unit.authorUsername ? ` by @${unit.authorUsername}` : ''}`}
    >
      <div className="relative overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={unit.coverUri}
          alt="Poster"
          aspectRatio={unitRatio(unit)}
          naturalWidth={unit.coverWidth}
          naturalHeight={unit.coverHeight}
          sizes={PRODUCT_TILE_SIZES}
          priority={priority}
          className="media-zoom"
        />
        <UnitTypeChip icon="play" label="Poster story" />
      </div>
      {/* Author — same under-media meta line as the look/board units;
          the h-8 box renders even with no author so the distributor's
          SOCIAL_META_PX reservation never lies. */}
      <div className="flex h-8 items-center gap-1.5 px-0.5">
        {isUsableUri(unit.authorAvatarUri) ? (
          <Avatar src={unit.authorAvatarUri} name={unit.authorUsername} size={16} />
        ) : null}
        {unit.authorUsername ? (
          <span className="min-w-0 truncate text-meta text-text-muted">
            @{unit.authorUsername}
          </span>
        ) : null}
      </div>
    </Link>
  );
}

export function MoodboardTile({ unit, priority }: { unit: MoodboardFeedUnit; priority?: boolean }) {
  return (
    <Link href={`/moodboard/${unit.moodboardId}`} className="pressable group block" aria-label={`Open moodboard ${unit.title ?? ''}`}>
      <div className="relative overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={unit.coverUri}
          alt={unit.title ?? 'Moodboard'}
          aspectRatio={unitRatio(unit)}
          naturalWidth={unit.coverWidth}
          naturalHeight={unit.coverHeight}
          sizes={PRODUCT_TILE_SIZES}
          priority={priority}
          className="media-zoom"
        />
        <UnitTypeChip icon="images" label="Moodboard" />
      </div>
      {/* Board title — the unit's name, so it gets object-weight text
          (not muted attribution); still the fixed SOCIAL_META_PX line. */}
      <div className="flex h-8 items-center px-0.5">
        <span className="min-w-0 truncate text-caption font-medium text-text-primary">
          {unit.title ?? 'Moodboard'}
        </span>
      </div>
    </Link>
  );
}

export function EditorialTile({ unit, priority }: { unit: EditorialFeedUnit; priority?: boolean }) {
  const inner = (
    <div className="relative overflow-hidden rounded-xl bg-surface-alt">
      <AppImage
        src={unit.mediaUri}
        alt={unit.headline ?? 'Editorial'}
        aspectRatio={unitRatio(unit)}
        naturalWidth={unit.mediaWidth}
        naturalHeight={unit.mediaHeight}
        sizes="(max-width: 640px) 100vw, 90vw"
        priority={priority}
        className="media-zoom"
      />
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-media-overlay-scrim to-transparent px-5 pb-4 pt-12">
        {unit.kicker ? (
          <span className="text-label text-scrim-text-secondary">
            {unit.kicker}
          </span>
        ) : null}
        {unit.headline ? (
          <p className="clamp-2 mt-1 text-editorial-title text-scrim-text-primary">
            {unit.headline}
          </p>
        ) : null}
      </div>
    </div>
  );
  return unit.href ? (
    <Link href={unit.href} className="pressable group block">
      {inner}
    </Link>
  ) : (
    inner
  );
}

/**
 * RecommendationBreak — a quiet "more like this" strip, always rendered
 * full-bleed (MasonryGrid force-spans it). Flat-canvas grammar: hairline
 * top, section title, media-only tiles — the same band chrome as the
 * home modules, not a card.
 */
export function RecommendationBreak({ unit }: { unit: RecommendationBreakFeedUnit }) {
  if (unit.listings.length === 0) return null;
  return (
    <section
      aria-label={unit.headline}
      className="border-t border-border-subtle px-2.5 py-5 sm:px-4 sm:py-6"
    >
      <p className="mb-3 text-section-title font-semibold text-text-primary">
        {unit.headline}
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(132px,1fr))] gap-2">
        {unit.listings.slice(0, 6).map((l) => (
          <ProductTile
            key={l.id}
            item={l}
            visualOnly
            sizes="(max-width: 640px) 45vw, 160px"
          />
        ))}
      </div>
    </section>
  );
}
