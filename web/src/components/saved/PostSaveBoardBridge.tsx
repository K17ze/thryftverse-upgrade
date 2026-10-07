'use client';

/**
 * PostSaveBoardBridge — Depop's like→collection hand-off, restated for
 * ThryftVerse's toast grammar. A heart on a tile only lands the item in
 * the wishlist bucket; this bridge offers the one extra action that
 * files it where it'll actually be found — a collection or moodboard.
 *
 * How it works: mount once on a surface whose tiles heart into the
 * shared store (the moodboard items view is the first carrier). The
 * component subscribes to wishlist/saved additions directly — the heart
 * itself lives in TileQuickActions, out of this surface's scope, so the
 * bridge listens at the state boundary instead of patching the button.
 *
 * Sequencing honesty: the heart already toasts "Added to wishlist"
 * (AUTO_DISMISS_MS ≈ 3.2s). The bridge waits for that pill to clear
 * before asking, so the suggestion reads as a follow-up, not a second
 * banner arguing with the first. If the save is undone or rolled back
 * before the delay elapses, the pending bridge is cancelled — never
 * offering to file an item that didn't stay saved.
 *
 * Nothing renders while closed: no fake badge, no banner slot.
 */

import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { listingById } from '@/lib/data/fixtures';
import { useHydrated, useStore } from '@/lib/store/useStore';
import { SaveToBoardSheet } from './SaveToBoardSheet';

/** Just past the toast auto-dismiss window — the follow-up arrives as the
 *  confirmation pill exits rather than stacking under it. */
const BRIDGE_DELAY_MS = 3400;

export function PostSaveBoardBridge() {
  const hydrated = useHydrated();
  const { show } = useToast();
  const [filing, setFiling] = useState<{ id: string; label?: string } | null>(null);
  const filingRef = useRef(filing);
  filingRef.current = filing;

  useEffect(() => {
    if (!hydrated) return;
    let prev = new Set([
      ...useStore.getState().wishlist,
      ...useStore.getState().saved,
    ]);
    let pending: { id: string; timer: ReturnType<typeof setTimeout> } | null =
      null;
    const cancelPending = () => {
      if (pending) clearTimeout(pending.timer);
      pending = null;
    };
    const unsubscribe = useStore.subscribe((state) => {
      const current = new Set([...state.wishlist, ...state.saved]);
      const added = [...current].find((id) => !prev.has(id));
      // A removal cancels a scheduled bridge — undo/rollback means the
      // save never committed, so the suggestion must not fire.
      if (pending && !current.has(pending.id)) cancelPending();
      prev = current;
      if (!added || pending || filingRef.current) return;
      const timer = setTimeout(() => {
        pending = null;
        // Fixture label only — live ids don't resolve through the fixture
        // catalogue; the sheet works fine with an unnamed item.
        const label = listingById(added)?.title;
        show('File it to a board?', 'info', {
          label: 'Choose board',
          onPress: () => setFiling({ id: added, label }),
        });
      }, BRIDGE_DELAY_MS);
      pending = { id: added, timer };
    });
    return () => {
      cancelPending();
      unsubscribe();
    };
  }, [hydrated, show]);

  return (
    <SaveToBoardSheet
      open={filing != null}
      onClose={() => setFiling(null)}
      itemId={filing?.id ?? null}
      itemLabel={filing?.label}
    />
  );
}
