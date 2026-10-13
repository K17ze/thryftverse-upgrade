'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { SoldOverlay } from '@/components/ui/SoldOverlay';
import { ProductTile } from '@/components/cards/ProductTile';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';
import { formatPrice } from '@/lib/utils/format';
import {
  clampFeedMediaAspectRatio,
  DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
  resolveListingMediaAspectRatio,
} from '@/lib/utils/media';
import type { MoodboardCanvasObject } from './moodboardCanvasModel';
import { MoodboardMediaPreview, MoodboardMediaViewer } from './MoodboardMediaViewer';

export interface MoodboardMediaGridProps {
  objects: MoodboardCanvasObject[];
  editing: boolean;
  columns?: number;
  disabled?: boolean;
  selectMode?: boolean;
  selectedIds?: ReadonlySet<string>;
  onToggleSelect?: (id: string) => void;
  onRemove?: (id: string) => void;
  onComment?: (id: string) => void;
}

export function MoodboardMediaGrid({
  objects,
  editing,
  columns = 4,
  disabled = false,
  selectMode = false,
  selectedIds,
  onToggleSelect,
  onRemove,
  onComment,
}: MoodboardMediaGridProps) {
  const [viewing, setViewing] = useState<MoodboardCanvasObject | null>(null);
  const columnCount = Math.max(1, Math.min(8, Math.floor(columns)));
  const summaries = useMemo(
    () =>
      new Map(
        objects.flatMap((object) =>
          object.kind === 'listing' && object.listing && !object.unavailable
            ? [[object.id, mapListingToDiscoverySummary(object.listing)] as const]
            : [],
        ),
      ),
    [objects],
  );
  const cols = useMemo(() => {
    const heights = new Array<number>(columnCount).fill(0);
    const output: MoodboardCanvasObject[][] = Array.from({ length: columnCount }, () => []);
    for (const object of objects) {
      const summary = summaries.get(object.id);
      const ratio =
        !editing && summary
          ? clampFeedMediaAspectRatio(resolveListingMediaAspectRatio(summary) ?? DEFAULT_LISTING_MEDIA_ASPECT_RATIO)
          : Number.isFinite(object.aspectRatio) && object.aspectRatio > 0
            ? object.aspectRatio
            : 0.8;
      const target = heights.indexOf(Math.min(...heights));
      output[target].push(object);
      heights[target] += 1 / ratio + 0.25;
    }
    return output;
  }, [objects, columnCount, summaries, editing]);

  return (
    <>
      <div
        className="grid items-start gap-3 px-4 sm:gap-4 sm:px-6"
        style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0,1fr))` }}
      >
        {cols.map((col, index) => (
          <div key={index} className="flex flex-col gap-5">
            {col.map((object) => {
              const summary = summaries.get(object.id);
              if (!editing && summary) return <ProductTile key={object.id} item={summary} moduleOrigin="moodboard" />;
              const unavailable = object.unavailable || (object.kind === 'listing' && !object.listing);
              const media = (
                <div className="relative">
                  <MoodboardMediaPreview
                    object={unavailable ? { ...object, unavailable: true } : object}
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                  />
                  {summary?.isSold ? <SoldOverlay /> : null}
                </div>
              );
              const selected = selectedIds?.has(object.id) ?? false;
              const shape =
                'relative block min-h-11 w-full overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
              return (
                <article key={object.id}>
                  {editing && selectMode ? (
                    <button
                      type="button"
                      disabled={disabled || !onToggleSelect}
                      className={`pressable ${shape} ${selected ? 'ring-2 ring-brand' : ''}`}
                      onClick={() => onToggleSelect?.(object.id)}
                      aria-label={`${selected ? 'Deselect' : 'Select'} ${object.title}`}
                      aria-pressed={selected}
                    >
                      {media}
                      <span
                        aria-hidden
                        className="pointer-events-none absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-surface text-text-primary"
                      >
                        <Icon name={selected ? 'check' : 'plus'} size={18} />
                      </span>
                    </button>
                  ) : object.href && !unavailable ? (
                    <Link href={object.href} className={`pressable ${shape}`} aria-label={object.title}>
                      {media}
                    </Link>
                  ) : unavailable ? (
                    <div className={shape}>{media}</div>
                  ) : (
                    <button
                      type="button"
                      className={`pressable ${shape}`}
                      onClick={() => setViewing(object)}
                      aria-label={`View ${object.title}`}
                    >
                      {media}
                    </button>
                  )}
                  <div className="flex items-start justify-between gap-1 pt-2">
                    <div className="min-w-0">
                      {summary?.brand ? (
                        <p className="clamp-1 text-label text-text-secondary">{summary.brand}</p>
                      ) : null}
                      <h3 className="clamp-2 text-body text-text-primary">{object.title}</h3>
                      {summary && summary.price != null ? (
                        <p className="tnum text-body font-bold text-text-primary">{formatPrice(summary.price)}</p>
                      ) : null}
                      {object.kind === 'look' ? <p className="text-meta text-text-secondary">Look</p> : null}
                    </div>
                    {editing && !selectMode && (onComment || onRemove) ? (
                      <div className="-mr-2 -mt-1 flex shrink-0">
                        {onComment ? (
                          <button
                            type="button"
                            onClick={() => onComment(object.id)}
                            disabled={disabled}
                            aria-label={`Comment on ${object.title}`}
                            className="pressable flex h-11 w-11 items-center justify-center text-text-secondary disabled:opacity-40"
                          >
                            <Icon name="comment" size={20} />
                          </button>
                        ) : null}
                        {onRemove ? (
                          <button
                            type="button"
                            onClick={() => onRemove(object.id)}
                            disabled={disabled}
                            aria-label={`Remove ${object.title} from board`}
                            className="pressable flex h-11 w-11 items-center justify-center text-danger-text disabled:opacity-40"
                          >
                            <Icon name="trash" size={20} />
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        ))}
      </div>
      <MoodboardMediaViewer object={viewing} onClose={() => setViewing(null)} />
    </>
  );
}
