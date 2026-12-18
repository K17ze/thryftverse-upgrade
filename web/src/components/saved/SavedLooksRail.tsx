'use client';

/**
 * SavedLooksRail — the read-back of the look save: one compact rail of the
 * looks this member saved, riding the Saved surface's chrome as the grid's
 * list header (the consolidation the native Closet's SAVED tab argues for —
 * saved looks are a secondary readout of the same bookmark gesture, not a
 * fourth curation system and not a tab of their own; the inventory below
 * stays the surface's dominant content).
 *
 * Honest in every state: skeleton while the first read is in flight, a
 * quiet retry when the read failed (the listings grid is a separate slice
 * and keeps working — never claim the saves are gone), and a plain
 * two-line absence when there are none. Guests render NOTHING rather than
 * a false empty claim — the save is an account-backed fact.
 *
 * Live reads GET /looks?saved=true — newest save first, one deliberate
 * page (the rail's depth is a product decision, not a feed's), through
 * the route's fail-closed visibility gate: a look downgraded after saving
 * stops rendering though the save row survives. Fixture mode resolves the
 * store's savedLooks ids against the fixture catalogue — the store IS the
 * fixture truth.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import type { LookWithCounts } from '@/lib/api/services/social';
import { useSession } from '@/lib/session/SessionProvider';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { LOOKS } from '@/lib/data/fixtures';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Rail } from '@/components/ui/Rail';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { resolveCoverAspectRatio } from '@/lib/utils/media';

/** One page of the saved rail — the native surface's deliberate depth. */
const SAVED_LOOKS_PAGE_SIZE = 24;

/** The saved-looks cache key — invalidated by look engagement writes so a
 *  save made anywhere lands here on the next read. */
export const savedLooksQueryKey = (userId: string) =>
  ['saved-looks', userId] as const;

interface SavedLookCardProps {
  look: LookWithCounts;
  /** Unsave in flight for this row. */
  pending: boolean;
  onUnsave: (lookId: string) => void;
}

/**
 * One saved-look card — media is the colour; the bookmark is the only
 * chrome, a transparent 44pt target over the media (the listing tiles'
 * established save grammar), filled because every row in this lane is
 * saved by contract. Tapping it unsaves.
 */
function SavedLookCard({ look, pending, onUnsave }: SavedLookCardProps) {
  const aspect =
    resolveCoverAspectRatio(look.coverAspectRatio, look.coverWidth, look.coverHeight) ?? 0.8;
  return (
    <div
      role="listitem"
      aria-roledescription="slide"
      className="relative w-33 shrink-0 snap-start"
    >
      <Link
        href={`/look/${look.id}`}
        aria-label={look.title ? `Look: ${look.title}` : 'Open saved look'}
        className="pressable group block"
      >
        <div className="overflow-hidden rounded-lg bg-surface-alt">
          <AppImage
            src={look.coverImageUri}
            alt={look.title ?? 'Saved look'}
            aspectRatio={aspect}
            naturalWidth={look.coverWidth}
            naturalHeight={look.coverHeight}
            sizes="132px"
            className="w-full media-zoom"
            fallbackIcon="images"
          />
        </div>
      </Link>
      {/* Separate hit area from the visible shape — the link owns the
          media; the unsave target is its own 44pt transparent square. */}
      <button
        type="button"
        onClick={() => onUnsave(look.id)}
        disabled={pending}
        aria-busy={pending}
        aria-label={`Remove ${look.title ?? 'look'} from saved`}
        className="pressable absolute right-0 top-0 z-elevated flex h-11 w-11 items-center justify-center text-scrim-text-primary"
      >
        <Icon
          name="bookmark"
          filled
          size={20}
          className="drop-scrim"
        />
      </button>
    </div>
  );
}

export function SavedLooksRail() {
  const { user, isGuest } = useSession();
  const queryClient = useQueryClient();
  const { show } = useToast();
  const hydrated = useHydrated();
  const savedLookIds = useStore((s) => s.savedLooks);
  const toggleSavedLook = useStore((s) => s.toggleSavedLook);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const live = DATA_MODE === 'live' && !isGuest && Boolean(user?.id);
  const looksQuery = useQuery({
    queryKey: savedLooksQueryKey(user?.id ?? ''),
    enabled: live,
    queryFn: ({ signal }) =>
      socialService.fetchLooksPage(
        { saved: true, limit: SAVED_LOOKS_PAGE_SIZE },
        signal,
      ),
  });

  // Guest — the save is account-backed; a guest has no saves to claim,
  // and an empty-state claim would be a false absence.
  if (isGuest || !user) return null;

  const looks: LookWithCounts[] = live
    ? (looksQuery.data?.items ?? [])
    : hydrated
      ? savedLookIds
          .map((id) => LOOKS.find((l) => l.id === id))
          .filter((l): l is LookWithCounts => Boolean(l))
      : [];

  const isLoading = live && looksQuery.isPending && looks.length === 0;
  const hasError = live && looksQuery.isError && looks.length === 0;

  const handleUnsave = async (lookId: string) => {
    if (pendingId) return;
    setPendingId(lookId);
    try {
      if (live) {
        await socialService.setLookSaved(lookId, false);
        // Confirmed unsave — the row leaves the rail immediately and the
        // store's local mirror drops with it. The server is the truth.
        queryClient.setQueryData(
          savedLooksQueryKey(user.id),
          (prev: { items: LookWithCounts[]; nextCursor: string | null } | undefined) =>
            prev
              ? { ...prev, items: prev.items.filter((l) => l.id !== lookId) }
              : prev,
        );
        useStore.setState((s) => ({
          savedLooks: s.savedLooks.filter((x) => x !== lookId),
        }));
        show('Removed from saved', 'info');
      } else {
        // Fixture mode — the store IS the truth; the flip re-renders the
        // rail from savedLookIds.
        await toggleSavedLook(lookId);
        show('Removed from saved', 'info');
      }
    } catch {
      show("Couldn't update the save — try again", 'error');
    } finally {
      setPendingId(null);
    }
  };

  if (isLoading) {
    // Skeleton reserving the rail's final geometry — label line plus one
    // row of tile-shaped placeholders, so data landing never shifts the
    // grid below.
    return (
      <section className="pb-2 pt-1" aria-busy aria-label="Loading saved looks">
        <Skeleton className="mx-4 h-3 w-24 sm:mx-6" />
        <div className="mt-2 flex gap-3 overflow-hidden px-4 sm:px-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="aspect-product w-33 shrink-0 rounded-lg" />
          ))}
        </div>
      </section>
    );
  }

  if (hasError) {
    // The saved looks could not be read — the listings below are a
    // separate slice and keep working. Never claim the saves are gone.
    return (
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-1 sm:px-6">
        <p className="text-meta text-text-muted" aria-live="polite">
          Saved looks couldn&apos;t load.
        </p>
        <button
          type="button"
          onClick={() => void looksQuery.refetch()}
          className="pressable -my-2 px-2 py-2 text-meta font-semibold text-brand"
        >
          Retry
        </button>
      </div>
    );
  }

  if (looks.length === 0) {
    // Quiet two-line absence — the save affordance is taught where it
    // lives (the look surfaces), not by an illustrated wall above the
    // grid.
    return (
      <div className="px-4 pb-3 pt-1 sm:px-6">
        <p className="text-body font-semibold text-text-primary">No saved looks yet</p>
        <p className="mt-0.5 text-meta text-text-muted">
          Looks you save from a creator will appear here.
        </p>
      </div>
    );
  }

  return (
    <section className="pb-3 pt-1" aria-labelledby="saved-looks-rail">
      <h2 id="saved-looks-rail" className="px-4 text-meta text-text-secondary sm:px-6">
        Saved looks
      </h2>
      <div className="mt-2">
        <Rail label="Saved looks" count={looks.length}>
          {looks.map((look) => (
            <SavedLookCard
              key={look.id}
              look={look}
              pending={pendingId === look.id}
              onUnsave={(id) => void handleUnsave(id)}
            />
          ))}
        </Rail>
      </div>
    </section>
  );
}