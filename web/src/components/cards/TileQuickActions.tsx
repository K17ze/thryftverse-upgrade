'use client';

import type { DiscoveryListingSummary } from '@/lib/contracts/domain';
import { Icon } from '@/components/ui/Icon';
import { FeedItemMenu } from '@/components/feed/FeedItemMenu';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';

interface TileQuickActionsProps {
  item: DiscoveryListingSummary;
}

/**
 * Quick actions — 44px hit areas, glyph scrim, no chrome circles.
 * The wishlist heart sits top-right with Vinted's reveal grammar: on
 * hover-capable devices it fades in on tile hover and stays visible
 * while the tile has focus-within or the item is already wishlisted;
 * on touch (hover:none) it is always visible — the same
 * `.quick-actions` capability gate as the bottom cluster. Share/save
 * keep the bottom-right cluster grammar (hover/focus reveal, hidden on
 * touch where the heart covers the save action). Sold tiles suppress
 * save/wishlist/share while preserving feed item tuning.
 */
export function TileQuickActions({ item }: TileQuickActionsProps) {
  const { show } = useToast();
  const { requireAuth } = useSignupWall();
  const hydrated = useHydrated();
  const wishlisted = useStore((s) => s.wishlist.includes(item.id));
  const toggleFav = useStore((s) => s.toggleWishlist);
  const savedItem = useStore((s) => s.saved.includes(item.id));
  const toggleSaved = useStore((s) => s.toggleSaved);

  const isFav = hydrated && wishlisted;
  const isSaved = hydrated && savedItem;

  const handleHeart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth('save_item')) return;
    const adding = !isFav;
    void toggleFav(item.id).then((ok) => {
      if (ok) {
        if (adding) show('Added to wishlist', 'success');
      } else {
        show('Couldn’t sync — your wishlist was restored', 'error');
      }
    });
  };

  const handleSave = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!requireAuth('save_item')) return;
    const removing = isSaved;
    void toggleSaved(item.id).then((ok) => {
      show(
        ok
          ? removing
            ? 'Removed from saved'
            : 'Added to saved'
          : 'Couldn’t sync — saved items restored',
        ok ? 'info' : 'error',
      );
    });
  };

  const shareListing = async () => {
    const url = `${window.location.origin}/item/${item.id}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: `${item.title} on ThryftVerse`, url });
        return;
      } catch {
        // Dismissed or unsupported — fall through to clipboard.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      show('Listing link copied', 'success');
    } catch {
      show('Could not copy link', 'error');
    }
  };

  const handleShare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    void shareListing();
  };

  return (
    <>
      {item.isSold ? null : (
        <button
          type="button"
          onClick={handleHeart}
          aria-label={isFav ? 'Remove from wishlist' : 'Add to wishlist'}
          aria-pressed={isFav}
          /* Vinted grammar — wishlisted tiles keep the heart permanently
             visible; unsaved tiles reveal it on hover/focus-within
             (`.quick-actions` gate, pointer-events-safe over the
             stretched link) and always show it on touch. */
          className={`pressable absolute right-0 top-0 z-elevated flex h-11 w-11 items-center justify-center ${
            isFav ? '' : 'quick-actions transition-opacity'
          }`}
        >
          <Icon
            name="heart"
            filled={isFav}
            size={22}
            className={isFav ? 'text-scrim-danger drop-scrim' : 'text-scrim-text-primary drop-scrim'}
          />
        </button>
      )}
      <div className="quick-actions absolute bottom-0 right-0 z-elevated flex items-center transition-opacity">
        {/* Feed controls — renders only inside a feed surface (FeedControlsProvider); null everywhere else. */}
        <FeedItemMenu item={item} />
        {item.isSold ? null : (
          <div className="flex items-center [@media(hover:none)]:hidden">
            <button
              type="button"
              onClick={handleShare}
              aria-label="Share listing"
              className="pressable flex h-11 w-11 items-center justify-center"
            >
              <Icon
                name="share"
                size={20}
                className="text-scrim-text-primary drop-scrim"
              />
            </button>
            <button
              type="button"
              onClick={handleSave}
              aria-label={isSaved ? 'Remove from saved' : 'Save item'}
              aria-pressed={isSaved}
              className="pressable flex h-11 w-11 items-center justify-center"
            >
              <Icon
                name="bookmark"
                filled={isSaved}
                size={20}
                className={
                  isSaved
                    ? 'text-scrim-warning drop-scrim'
                    : 'text-scrim-text-primary drop-scrim'
                }
              />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
