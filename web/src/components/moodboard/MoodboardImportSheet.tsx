'use client';

/**
 * MoodboardImportSheet — the add-to-board picker, web port of the mobile
 * import grammar: a sheet of things you can pin to the board. Picked
 * listing tiles carry the brand ring + check; the footer button reports
 * the real count. Honest empty state when there's nothing to add.
 *
 * With `onAddLook` (the board can hold looks — live mode), the sheet
 * gains a Looks source behind a quiet Items / Looks switcher, curating
 * from two lanes (native MoodboardSourcePicker's Yours / Saved
 * sub-switcher): "Yours" is the curator's own published catalogue,
 * "Saved" the looks they saved from other creators — GET /looks?saved=true,
 * the same lane the saved-looks surface reads. A curator can file anyone's
 * visible look to their board from here; the server re-runs the look
 * family's visibility policy on the add. Look tiles add on tap (one add
 * per tap, pending state per tile) — the listing grid stays the
 * multi-pick grammar with its counted footer.
 */

import { Fragment, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DiscoveryListingSummary } from '@/lib/contracts/domain';
import * as socialService from '@/lib/api/services/social';
import type { LookWithCounts } from '@/lib/api/services/social';
import { useSession } from '@/lib/session/SessionProvider';
import { AppImage } from '@/components/ui/AppImage';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri, resolveCoverAspectRatio } from '@/lib/utils/media';

/** The picker's per-lane look window — the native picker's depth. */
const LOOKS_PAGE_SIZE = 30;

type SourceTab = 'items' | 'looks';
type LooksLane = 'yours' | 'saved';

interface MoodboardImportSheetProps {
  open: boolean;
  onClose: () => void;
  /** Importable listings — saved + favourites, deduped, minus on-board ids. */
  candidates: DiscoveryListingSummary[];
  onAdd: (ids: string[]) => void;
  /** Look-curation source — present when the board can hold looks (live
   *  mode; the fixture board model is listing-keyed and has no look
   *  render path, so the sheet keeps its listing-only grammar there).
   *  Resolves on a confirmed add; the caller owns success/failure
   *  feedback. */
  onAddLook?: (lookId: string) => Promise<void> | void;
}

function PickerTile({
  item,
  picked,
  onToggle,
}: {
  item: DiscoveryListingSummary;
  picked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={picked}
      aria-label={`${picked ? 'Unpick' : 'Pick'} ${item.title}`}
      className="pressable group relative text-left"
    >
      <div
        className={`relative overflow-hidden rounded-xl bg-surface-alt ${
          picked ? 'ring-2 ring-brand' : ''
        }`}
      >
        <AppImage
          src={getListingCoverUri(item.images)}
          alt={item.title}
          className="aspect-square"
          sizes="(max-width: 640px) 33vw, 150px"
        />
        <span
          aria-hidden
          className={[
            'pointer-events-none absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border',
            picked
              ? 'border-transparent bg-brand text-text-inverse'
              : 'border-scrim-text-primary/70 bg-overlay text-transparent',
          ].join(' ')}
        >
          <Icon name="check" size={14} />
        </span>
      </div>
      <span className="clamp-1 tnum mt-1 block px-0.5 text-meta text-text-secondary">
        {item.price != null ? `${formatPrice(item.price)} · ` : ''}
        {item.title}
      </span>
    </button>
  );
}

/** One look tile — media is the label. Tap files it to the board. */
function LookPickerTile({
  look,
  pending,
  onAdd,
}: {
  look: LookWithCounts;
  pending: boolean;
  onAdd: (lookId: string) => void;
}) {
  const aspect =
    resolveCoverAspectRatio(look.coverAspectRatio, look.coverWidth, look.coverHeight) ?? 0.8;
  return (
    <button
      type="button"
      onClick={() => onAdd(look.id)}
      disabled={pending}
      aria-busy={pending}
      aria-label={`Add look${look.title ? `: ${look.title}` : ''} to moodboard`}
      className={`pressable group relative text-left ${pending ? 'opacity-60' : ''}`}
    >
      <div className="overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={look.coverImageUri}
          alt={look.title ?? 'Look'}
          aspectRatio={aspect}
          naturalWidth={look.coverWidth}
          naturalHeight={look.coverHeight}
          sizes="(max-width: 640px) 33vw, 150px"
          className="w-full media-zoom"
          fallbackIcon="images"
        />
      </div>
      <span className="clamp-1 mt-1 block px-0.5 text-meta text-text-secondary">
        {look.title ?? 'Look'}
      </span>
    </button>
  );
}

type LaneState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: LookWithCounts[] };

function LooksLanePane({
  lane,
  state,
  onRetry,
  pendingLookId,
  onAddLook,
}: {
  lane: LooksLane;
  state: LaneState;
  onRetry: () => void;
  pendingLookId: string | null;
  onAddLook: (lookId: string) => void;
}) {
  if (state.status === 'error') {
    return (
      <div className="flex flex-col items-center gap-2 px-5 py-8">
        <p className="text-caption text-text-muted">
          {lane === 'saved'
            ? "Couldn't load your saved looks"
            : "Couldn't load your looks"}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="pressable -my-2 px-2 py-2 text-caption font-semibold text-brand"
        >
          Retry
        </button>
      </div>
    );
  }
  if (state.status === 'loading') {
    return (
      <div
        className="grid grid-cols-3 content-start gap-2 px-5 pb-4 sm:grid-cols-4"
        aria-busy
        aria-label="Loading looks"
      >
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i}>
            <Skeleton className="aspect-product w-full rounded-xl" />
            <Skeleton className="mx-0.5 mt-1.5 h-3 w-2/3" />
          </div>
        ))}
      </div>
    );
  }
  if (state.items.length === 0) {
    // Quiet two-line absence — no illustration for a routine emptiness.
    return (
      <div className="px-5 py-8">
        <p className="text-body font-semibold text-text-primary">
          {lane === 'saved' ? 'No saved looks' : 'No published looks'}
        </p>
        <p className="mt-0.5 text-caption text-text-muted">
          {lane === 'saved'
            ? 'Looks you save from a creator will appear here.'
            : 'Publish a look and it will appear here.'}
        </p>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 content-start gap-2 px-5 pb-4 sm:grid-cols-4">
      {state.items.map((look) => (
        <LookPickerTile
          key={look.id}
          look={look}
          pending={pendingLookId === look.id}
          onAdd={onAddLook}
        />
      ))}
    </div>
  );
}

export function MoodboardImportSheet({
  open,
  onClose,
  candidates,
  onAdd,
  onAddLook,
}: MoodboardImportSheetProps) {
  const { user } = useSession();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [source, setSource] = useState<SourceTab>('items');
  const [lane, setLane] = useState<LooksLane>('yours');
  const [pendingLookId, setPendingLookId] = useState<string | null>(null);

  // Fresh picks each time the sheet opens; the source choice resets too —
  // a reopened sheet is a new curation intent, not a resumed one. (Deps
  // stay [open]: onAddLook's identity changes every render and must not
  // wipe in-flight picks.)
  useEffect(() => {
    if (open) {
      setPicked(new Set());
      setSource('items');
      setLane('yours');
    }
  }, [open]);

  // Both lanes fetch lazily — each on first visit to its rail, so opening
  // the Looks source never pays for the Saved lane (and vice versa).
  const looksActive = open && source === 'looks' && Boolean(onAddLook);
  const yoursQuery = useQuery({
    queryKey: ['moodboard-import', 'looks', 'yours', user?.id ?? ''],
    enabled: looksActive && lane === 'yours' && Boolean(user?.id),
    queryFn: ({ signal }) =>
      socialService.fetchLooksPage(
        { creatorId: user?.id, status: 'published', sort: 'recent', limit: LOOKS_PAGE_SIZE },
        signal,
      ),
  });
  const savedQuery = useQuery({
    queryKey: ['moodboard-import', 'looks', 'saved', user?.id ?? ''],
    enabled: looksActive && lane === 'saved' && Boolean(user?.id),
    queryFn: ({ signal }) =>
      socialService.fetchLooksPage(
        { saved: true, limit: LOOKS_PAGE_SIZE },
        signal,
      ),
  });

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleAddLook = (lookId: string) => {
    if (pendingLookId || !onAddLook) return;
    setPendingLookId(lookId);
    // The caller owns success/failure feedback (toast); a rejection here
    // still clears the pending state so the tile never stays stuck.
    void Promise.resolve(onAddLook(lookId))
      .catch(() => {
        /* failure feedback is the caller's */
      })
      .finally(() => setPendingLookId(null));
  };

  const laneState: LaneState = (() => {
    const q = lane === 'saved' ? savedQuery : yoursQuery;
    if (q.isError) return { status: 'error' };
    if (!q.data) return { status: 'loading' };
    return { status: 'ready', items: q.data.items ?? [] };
  })();

  const showLooks = Boolean(onAddLook);

  return (
    <Sheet open={open} onClose={onClose} title="Add to board" maxWidth={640}>
      {showLooks ? (
        /* Source switcher — Items vs Looks, flat text toggles (the same
           selection grammar the offer filters use: weight + colour, never
           colour alone). */
        <div
          className="flex items-center gap-2.5 border-b border-border-subtle px-5 py-2"
          role="group"
          aria-label="Board sources"
        >
          {(
            [
              { key: 'items' as const, label: 'Items' },
              { key: 'looks' as const, label: 'Looks' },
            ]
          ).map((tab, index) => {
            const active = source === tab.key;
            return (
              <Fragment key={tab.key}>
                {index > 0 ? (
                  <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
                ) : null}
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSource(tab.key)}
                  className={`pressable relative py-1 text-body after:absolute after:-inset-y-1 after:content-[""] ${
                    active
                      ? 'font-semibold text-text-primary'
                      : 'font-medium text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {tab.label}
                </button>
              </Fragment>
            );
          })}
        </div>
      ) : null}

      {source === 'items' || !showLooks ? (
        candidates.length === 0 ? (
          <EmptyState
            compact
            icon="bookmark"
            title="Nothing to add"
            subtitle="Saved and wishlist items will appear here, ready to pin to this board."
          />
        ) : (
          <div className="flex min-h-full flex-col">
            <p className="px-5 pb-3 pt-4 text-meta text-text-muted">
              From your saved items and wishlist
            </p>
            <div className="grid flex-1 grid-cols-3 content-start gap-2 px-5 pb-4 sm:grid-cols-4">
              {candidates.map((item) => (
                <PickerTile
                  key={item.id}
                  item={item}
                  picked={picked.has(item.id)}
                  onToggle={() => toggle(item.id)}
                />
              ))}
            </div>
            <div className="sticky bottom-0 border-t border-border-subtle bg-surface px-5 py-3">
              <Button
                fullWidth
                disabled={picked.size === 0}
                onClick={() => onAdd([...picked])}
              >
                {picked.size === 0
                  ? 'Pick items to add'
                  : `Add ${picked.size} ${picked.size === 1 ? 'item' : 'items'}`}
              </Button>
            </div>
          </div>
        )
      ) : (
        <div className="flex min-h-full flex-col">
          {/* Lane sub-switcher — the tab grammar at body scale: Yours (the
              curator's own catalogue) vs Saved (looks saved from other
              creators). Each lane keeps its own states, so a failure in
              one never masquerades as the other's content. */}
          <div
            className="flex items-center gap-2.5 px-5 pb-1 pt-4"
            role="group"
            aria-label="Look lanes"
          >
            {(
              [
                { key: 'yours' as const, label: 'Yours' },
                { key: 'saved' as const, label: 'Saved' },
              ]
            ).map((laneOption, index) => {
              const active = lane === laneOption.key;
              return (
                <Fragment key={laneOption.key}>
                  {index > 0 ? (
                    <span aria-hidden className="h-3 w-px bg-border-subtle" />
                  ) : null}
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLane(laneOption.key)}
                    className={`pressable relative py-0.5 text-caption after:absolute after:-inset-y-1 after:content-[""] ${
                      active
                        ? 'font-semibold text-text-primary'
                        : 'font-medium text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {laneOption.label}
                  </button>
                </Fragment>
              );
            })}
          </div>
          <p className="px-5 pb-3 pt-1 text-meta text-text-muted">
            {lane === 'saved'
              ? 'Looks you have saved from creators'
              : 'Your published looks'}
          </p>
          <div className="flex-1">
            <LooksLanePane
              lane={lane}
              state={laneState}
              onRetry={() => {
                void (lane === 'saved' ? savedQuery : yoursQuery).refetch();
              }}
              pendingLookId={pendingLookId}
              onAddLook={handleAddLook}
            />
          </div>
        </div>
      )}
    </Sheet>
  );
}