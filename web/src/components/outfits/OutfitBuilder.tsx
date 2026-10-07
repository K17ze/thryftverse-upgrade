'use client';

/**
 * OutfitBuilder — the composer surface.
 * Slot-grid canvas on the left, saved-items tray on the right (stacked on
 * mobile), name field + gated save CTA under the canvas. Port of the mobile
 * OutfitBuilderScreen semantics: items are picked from saved/favourites into
 * fixed garment slots; save requires ≥2 filled slots and persists to the
 * outfits store. Header grammar matches mobile: back/close, undo+redo once
 * there's history to traverse, and a confirmed Clear (never a one-tap
 * wipe of a composed outfit).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Listing } from '@/lib/contracts/domain';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { INPUT_CLASS } from '@/components/sell/SellField';
import { useSignupWall } from '@/components/auth/SignupWall';
import { BackBar } from '@/components/profile/BackBar';
import { DATA_MODE } from '@/lib/api/client';
import { useListingIds } from '@/lib/hooks/listing-resolution';
import { useMoodboardEdits } from '@/lib/store/moodboards';
import { useStore, useHydrated } from '@/lib/store/useStore';
import {
  OUTFIT_SLOTS,
  MIN_OUTFIT_ITEMS,
  DEFAULT_OUTFIT_NAME,
  useOutfits,
  type OutfitSlot,
} from '@/lib/store/outfits';
import { OutfitCanvas, type OutfitCanvasItems } from './OutfitCanvas';
import { OutfitTray, type TrayFilter } from './OutfitTray';
import { OutfitSuggestionCard } from './OutfitSuggestionCard';
import { inferListingSlot, saveCtaLabel, toOutfitItems } from './outfitItems';
import { suggestCompletion } from './styleGraph';
import { LISTINGS } from '@/lib/data/fixtures';

const LIVE = DATA_MODE === 'live';

export function OutfitBuilder() {
  const router = useRouter();
  const { show } = useToast();
  const { requireAuth, wall } = useSignupWall();
  const hydrated = useHydrated();

  const wishlist = useStore((s) => s.wishlist);
  const saved = useStore((s) => s.saved);
  const saveOutfit = useOutfits((s) => s.saveOutfit);

  /** Board→outfit seed — "New outfit" on a moodboard queues the board's
   *  listing ids in the moodboards store; the builder drains the one-shot
   *  handoff once the persisted stores have hydrated. Seeded ids join the
   *  resolution pool below so board items don't need to be wishlisted
   *  first — the seed is the entry, not a filter. */
  const [seedIds, setSeedIds] = useState<string[] | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    const seed = useMoodboardEdits.getState().takeOutfitSeed();
    if (seed?.length) setSeedIds(seed);
  }, [hydrated]);

  /** Tray source — favourites ∪ saved ∪ seed, resolved through the shared
   *  id-listing hook (live: real /listings/:id reads; fixture: catalogue). */
  const sourceIds = useMemo(
    () => [...new Set([...wishlist, ...saved, ...(seedIds ?? [])])],
    [wishlist, saved, seedIds],
  );
  const { items: sourceItems, isLoading: sourcesLoading } = useListingIds(sourceIds);

  const [name, setName] = useState('');
  const [items, setItems] = useState<OutfitCanvasItems>({});
  const [trayFilter, setTrayFilter] = useState<TrayFilter>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  // Undo/redo — snapshot history of the slot map. Every mutation goes
  // through `apply` so the past trail and redo stack stay honest.
  const [past, setPast] = useState<OutfitCanvasItems[]>([]);
  const [future, setFuture] = useState<OutfitCanvasItems[]>([]);
  const canUndo = past.length > 0;
  const canRedo = future.length > 0;

  const apply = (next: OutfitCanvasItems) => {
    setPast((p) => [...p, items]);
    setFuture([]);
    setItems(next);
  };

  const undo = () => {
    if (!canUndo) return;
    const prev = past[past.length - 1];
    setPast(past.slice(0, -1));
    setFuture([items, ...future]);
    setItems(prev);
  };

  const redo = () => {
    if (!canRedo) return;
    const next = future[0];
    setFuture(future.slice(1));
    setPast([...past, items]);
    setItems(next);
  };

  const filled = OUTFIT_SLOTS.filter((s) => items[s]).length;
  const selectedIds = useMemo(
    () =>
      new Set(
        OUTFIT_SLOTS.map((s) => items[s]?.id).filter(
          (id): id is string => Boolean(id),
        ),
      ),
    [items],
  );

  /** Seed placement — resolved seed ids land first-come-first-slotted,
   *  one piece per garment slot (a board may carry two tops; the second
   *  simply waits in the tray like any saved duplicate). Placement skips
   *  the undo trail — it's the outfit's starting state, not an edit the
   *  member made on this screen. */
  const seedApplied = useRef(false);
  useEffect(() => {
    if (!seedIds || seedApplied.current || sourcesLoading) return;
    const resolved = seedIds
      .map((id) => sourceItems.find((l) => l.id === id))
      .filter((l): l is Listing => Boolean(l));
    seedApplied.current = true;
    if (resolved.length === 0) {
      show("Couldn't load the board's items", 'error');
      return;
    }
    const next: OutfitCanvasItems = {};
    for (const l of resolved) {
      const slot = inferListingSlot(l);
      if (!next[slot]) next[slot] = l;
    }
    setItems(next);
    show(
      `Started from your board — ${resolved.length} ${resolved.length === 1 ? 'piece' : 'pieces'} placed`,
      'info',
    );
  }, [seedIds, sourceItems, sourcesLoading, show]);

  const toggleItem = (listing: Listing) => {
    const slot = inferListingSlot(listing);
    apply({
      ...items,
      [slot]: items[slot]?.id === listing.id ? undefined : listing,
    });
  };

  const removeFromSlot = (slot: OutfitSlot) =>
    apply({ ...items, [slot]: undefined });

  /** Complete-the-look — StyleGraph heuristic over real listings. The
   *  candidate pool is the member's own rail (saved + favourites) first;
   *  fixture mode widens it with the authored catalogue. Live mode never
   *  fabricates candidates from a catalogue the member never saved. */
  const suggestion = useMemo(() => {
    const placed = new Set(
      Object.values(items)
        .map((l) => l?.id)
        .filter((x): x is string => Boolean(x)),
    );
    const pool = LIVE
      ? sourceItems
      : [
          ...sourceItems,
          ...LISTINGS.filter((l) => !sourceItems.some((s) => s.id === l.id)),
        ];
    return suggestCompletion(items, pool.filter((l) => !placed.has(l.id)));
  }, [items, sourceItems]);

  const clearAll = () => {
    apply({});
    setConfirmClear(false);
    show('Outfit cleared', 'info');
  };

  const handleSave = () => {
    // Save is account-bound — deep-linked guests get the soft wall.
    if (!requireAuth('save_item')) return;
    if (filled < MIN_OUTFIT_ITEMS) return;
    const outfit = saveOutfit(name || DEFAULT_OUTFIT_NAME, toOutfitItems(items));
    show(`Saved “${outfit.name}”`, 'success');
    router.push('/outfits');
  };

  if (!hydrated) {
    return (
      <div role="status"
        className="mx-auto max-w-content px-4 pb-16 pt-5 sm:px-6"
        aria-busy
        aria-label="Loading outfit builder"
      >
        <Skeleton className="h-7 w-32" />
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
          <Skeleton className="aspect-product w-full max-w-compact rounded-xl" />
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="aspect-product rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-content pb-16">
      <BackBar
        actions={
          <Button
            variant="quiet"
            size="sm"
            icon="trash"
            disabled={filled === 0}
            onClick={() => setConfirmClear(true)}
          >
            Clear
          </Button>
        }
      />

      <div className="flex items-center justify-between px-4 pt-1 sm:px-6">
        <h1 className="text-screen-title text-text-primary">
          New outfit
        </h1>
      </div>

      {/* Undo/redo — progressive disclosure: only visible once there's
          history to traverse (mobile OutfitBuilderUndoRedoBar). */}
      {canUndo || canRedo ? (
        <div className="mt-1 flex items-center gap-1 px-4 sm:px-6" role="toolbar" aria-label="Edit history">
          <Button
            variant="quiet"
            size="sm"
            disabled={!canUndo}
            onClick={undo}
          >
            Undo
          </Button>
          <Button
            variant="quiet"
            size="sm"
            disabled={!canRedo}
            onClick={redo}
          >
            Redo
          </Button>
        </div>
      ) : null}

      <div className="mt-5 grid grid-cols-1 gap-8 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
        {/* ── Composer: canvas + name + save ── */}
        <div>
          <div className="mx-auto w-full max-w-compact">
            <OutfitCanvas
              items={items}
              activeSlot={trayFilter === 'all' ? null : trayFilter}
              onSlotPress={(slot) => setTrayFilter(slot)}
              onRemoveItem={removeFromSlot}
            />

            {/* Sold-placed substitution — Depop's swap grammar: the piece
                stays in the composition (a sold item still reads in a
                collage) but the builder names the swap path once, quietly. */}
            {Object.values(items).some((l) => l?.isSold) ? (
              <p className="mt-3 text-meta text-text-muted">
                A placed piece has sold — it stays in the layout; swap it
                from your saved items below.
              </p>
            ) : null}

            {/* Complete the look — shown only while a suggestion exists
                (empty slots remain and a candidate scores). */}
            {suggestion && filled > 0 ? (
              <OutfitSuggestionCard
                suggestion={suggestion}
                onApply={() => {
                  apply({ ...items, [suggestion.slot]: suggestion.item });
                  show(`Added ${suggestion.item.title}`, 'success');
                }}
              />
            ) : null}
          </div>

          <div className="mt-5">
            <label
              htmlFor="outfit-name"
              className="text-caption font-medium text-text-secondary"
            >
              Outfit name
            </label>
            <input
              id="outfit-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={DEFAULT_OUTFIT_NAME}
              maxLength={60}
              autoComplete="off"
              className={`${INPUT_CLASS} mt-1.5`}
            />
          </div>

          <div className="mt-4 flex items-center gap-3">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={filled < MIN_OUTFIT_ITEMS}
              onClick={handleSave}
            >
              {saveCtaLabel(filled)}
            </Button>
          </div>
        </div>

        {/* ── Tray: saved/favourited items to pull from ── */}
        <div className="border-t border-border-subtle pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <OutfitTray
            items={sourceItems}
            filter={trayFilter}
            onFilterChange={setTrayFilter}
            selectedIds={selectedIds}
            onToggleItem={toggleItem}
          />
        </div>
      </div>

      {/* Clear confirmation — a composed outfit is real work; never wipe it
          on a stray tap (mobile ConfirmationSheet parity). */}
      <Sheet
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear outfit"
        maxWidth={400}
      >
        <div className="px-5 py-5">
          <p className="text-body text-text-secondary">
            Remove all {filled} {filled === 1 ? 'item' : 'items'} from this outfit?
          </p>
          <div className="mt-5 flex gap-3">
            <Button
              variant="secondary"
              fullWidth
              onClick={() => setConfirmClear(false)}
            >
              Cancel
            </Button>
            <Button variant="danger" fullWidth onClick={clearAll}>
              Clear
            </Button>
          </div>
        </div>
      </Sheet>
      {wall}
    </div>
  );
}
