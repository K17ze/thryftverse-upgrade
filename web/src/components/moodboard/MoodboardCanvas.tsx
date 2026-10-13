'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { canvasPositionFor, type MoodboardItemPosition, type MoodboardCanvasTheme } from '@/lib/data/fixtures-content';
import type { Listing } from '@/lib/contracts/domain';
import { getListingCoverUri } from '@/lib/utils/media';
import type { MoodboardCanvasObject } from './moodboardCanvasModel';
import { MoodboardMediaPreview, MoodboardMediaViewer } from './MoodboardMediaViewer';

const BASE_W = 0.24;
const clamp01 = (v: number) => Math.min(0.95, Math.max(0.05, v));
const clampScale = (v: number) => Math.min(1.9, Math.max(0.4, v));

interface CanvasItem {
  listing: Listing;
  position: MoodboardItemPosition;
}
interface PositionedObject {
  object: MoodboardCanvasObject;
  position: MoodboardItemPosition;
}

export interface MoodboardCanvasProps {
  boardId: string;
  /** Fixture listing ids, in back-to-front order. Live objects use board row ids. */
  itemIds: string[];
  items: Listing[];
  objects?: MoodboardCanvasObject[];
  theme: MoodboardCanvasTheme;
  positions?: Record<string, MoodboardItemPosition>;
  editing: boolean;
  disabled?: boolean;
  status?: string;
  selectedId?: string | null;
  onSelect?: (itemId: string | null) => void;
  onPosition?: (itemId: string, position: MoodboardItemPosition) => void;
  onLayer?: (itemId: string, layer: 'front' | 'back') => void;
  onRemove?: (itemId: string) => void;
  onComment?: (itemId: string) => void;
}

/** Retained for fixture consumers; persisted overlays precede authored layouts. */
export function resolveCanvasItems(
  boardId: string,
  itemIds: string[],
  items: Listing[],
  positions: Record<string, MoodboardItemPosition> | undefined,
): CanvasItem[] {
  const byId = new Map(items.map((listing) => [listing.id, listing]));
  return itemIds.flatMap((id, index) => {
    const listing = byId.get(id);
    return listing ? [{ listing, position: positions?.[id] ?? canvasPositionFor(boardId, id, index) }] : [];
  });
}

export function MoodboardCanvas({
  boardId,
  itemIds,
  items,
  objects,
  theme,
  positions,
  editing,
  disabled = false,
  status,
  selectedId,
  onSelect,
  onPosition,
  onLayer,
  onRemove,
  onComment,
}: MoodboardCanvasProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    itemId: string;
    pointerId: number;
    startX: number;
    startY: number;
    start: MoodboardItemPosition;
    pos: MoodboardItemPosition;
    moved: boolean;
  } | null>(null);
  const [livePos, setLivePos] = useState<{ id: string; pos: MoodboardItemPosition } | null>(null);
  const [viewing, setViewing] = useState<MoodboardCanvasObject | null>(null);
  const canvasItems = useMemo<PositionedObject[]>(() => {
    if (objects !== undefined)
      return objects.map((object, index) => ({
        object,
        position: positions?.[object.id] ?? object.position ?? canvasPositionFor(boardId, object.id, index),
      }));
    return resolveCanvasItems(boardId, itemIds, items, positions).map(({ listing, position }) => ({
      position,
      object: {
        id: listing.id,
        listingId: listing.id,
        kind: 'listing',
        title: listing.title,
        imageUri: getListingCoverUri(listing.images) ?? '',
        href: `/item/${listing.id}`,
        aspectRatio: listing.mediaAspectRatio ?? 0.8,
      },
    }));
  }, [boardId, itemIds, items, objects, positions]);
  const selected = canvasItems.find(({ object }) => object.id === selectedId) ?? null;

  const transform = useCallback(
    (patch: Partial<MoodboardItemPosition>) => {
      if (!selected || !onPosition || disabled) return;
      onPosition(selected.object.id, {
        ...selected.position,
        ...patch,
        scale: clampScale(patch.scale ?? selected.position.scale),
      });
    },
    [selected, onPosition, disabled],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>, itemId: string) => {
    if (!editing || disabled || e.button !== 0 || !e.isPrimary) return;
    onSelect?.(itemId);
    const start = canvasItems.find(({ object }) => object.id === itemId)?.position;
    if (!start || !onPosition) return;
    drag.current = {
      itemId,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      start,
      pos: start,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!d || !rect || !rect.width || !rect.height || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    d.moved = true;
    d.pos = { ...d.start, x: clamp01(d.start.x + dx / rect.width), y: clamp01(d.start.y + dy / rect.height) };
    setLivePos({ id: d.itemId, pos: d.pos });
  };
  const endDrag = (e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    drag.current = null;
    setLivePos(null);
    if (!cancelled && !disabled && d.moved) onPosition?.(d.itemId, d.pos);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onItemKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, itemId: string) => {
    if (!editing || disabled) return;
    if (e.key === 'Escape') {
      onSelect?.(null);
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && onPosition) {
      e.preventDefault();
      onSelect?.(itemId);
      const pos = canvasItems.find(({ object }) => object.id === itemId)?.position;
      if (!pos) return;
      const step = e.shiftKey ? 0.05 : 0.015;
      onPosition(itemId, {
        ...pos,
        x: clamp01(pos.x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0)),
        y: clamp01(pos.y + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0)),
      });
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && onRemove) {
      e.preventDefault();
      onRemove(itemId);
    }
  };

  return (
    <div>
      {editing ? (
        <div
          className="mb-2 flex min-h-11 flex-wrap items-center gap-1 border-b border-border-subtle pb-2"
          role="group"
          aria-label="Canvas editing controls"
        >
          <span className="mr-2 max-w-50 truncate text-meta text-text-secondary">
            {selected?.object.title ?? 'Select a piece to arrange it'}
          </span>
          {selected ? (
            <>
              <ToolButton
                icon="chevronUp"
                label="Bring to front"
                disabled={disabled || !onLayer}
                onClick={() => onLayer?.(selected.object.id, 'front')}
              />
              <ToolButton
                icon="chevronDown"
                label="Send to back"
                disabled={disabled || !onLayer}
                onClick={() => onLayer?.(selected.object.id, 'back')}
              />
              <ToolButton
                icon="refresh"
                label="Rotate 15°"
                disabled={disabled || !onPosition}
                onClick={() => transform({ rotation: selected.position.rotation + 15 })}
              />
              <ToolButton
                icon="plus"
                label="Scale up"
                disabled={disabled || !onPosition || selected.position.scale >= 1.9}
                onClick={() => transform({ scale: selected.position.scale * 1.15 })}
              />
              <ToolButton
                icon="remove"
                label="Scale down"
                disabled={disabled || !onPosition || selected.position.scale <= 0.4}
                onClick={() => transform({ scale: selected.position.scale / 1.15 })}
              />
              {selected.object.href ? (
                <Link
                  href={selected.object.href}
                  className="pressable flex min-h-11 items-center px-2 text-meta text-text-secondary"
                >
                  Open {selected.object.kind === 'look' ? 'Look' : 'listing'}
                </Link>
              ) : !selected.object.unavailable ? (
                <ToolButton icon="eye" label="View media" onClick={() => setViewing(selected.object)} />
              ) : null}
              {onComment ? (
                <ToolButton
                  icon="comment"
                  label="Comment on piece"
                  disabled={disabled}
                  onClick={() => onComment(selected.object.id)}
                />
              ) : null}
              {onRemove ? (
                <ToolButton
                  icon="trash"
                  label="Remove from board"
                  danger
                  disabled={disabled}
                  onClick={() => onRemove(selected.object.id)}
                />
              ) : null}
            </>
          ) : null}
          <span className="ml-auto hidden text-meta text-text-muted sm:block">Arrows move · Shift moves further</span>
        </div>
      ) : null}
      {status ? (
        <p className="mb-2 text-meta text-text-secondary" role="status">
          {status}
        </p>
      ) : null}
      <div
        ref={canvasRef}
        aria-label={
          editing ? 'Moodboard canvas — select pieces, then drag or use arrow keys to arrange' : 'Moodboard canvas'
        }
        className="relative aspect-landscape w-full select-none overflow-hidden rounded-xl"
        style={{ backgroundColor: theme.backgroundColor }}
        onPointerDown={(e) => {
          if (editing && !disabled && e.target === e.currentTarget) onSelect?.(null);
        }}
      >
        {canvasItems.map(({ object, position }, index) => {
          const pos = livePos?.id === object.id ? livePos.pos : position;
          const isSelected = editing && selectedId === object.id;
          const body = (
            <MoodboardMediaPreview object={object} priority={index === 0} sizes="(max-width: 640px) 40vw, 300px" />
          );
          const shape =
            'block w-full overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
          return (
            <div
              key={object.id}
              className="absolute"
              style={{
                left: `${pos.x * 100}%`,
                top: `${pos.y * 100}%`,
                width: `${pos.scale * BASE_W * 100}%`,
                transform: `translate(-50%, -50%) rotate(${pos.rotation}deg)`,
                touchAction: editing ? 'none' : 'auto',
              }}
            >
              {editing ? (
                <button
                  type="button"
                  aria-label={`Select and arrange ${object.title}`}
                  aria-pressed={isSelected}
                  disabled={disabled}
                  className={`${shape} min-h-11 min-w-11 cursor-grab active:cursor-grabbing disabled:cursor-default ${isSelected ? 'ring-2' : ''}`}
                  style={{ ['--tw-ring-color' as string]: theme.accentColor }}
                  onClick={() => onSelect?.(object.id)}
                  onFocus={() => onSelect?.(object.id)}
                  onPointerDown={(e) => onPointerDown(e, object.id)}
                  onPointerMove={onPointerMove}
                  onPointerUp={(e) => endDrag(e, false)}
                  onPointerCancel={(e) => endDrag(e, true)}
                  onLostPointerCapture={(e) => endDrag(e, true)}
                  onKeyDown={(e) => onItemKeyDown(e, object.id)}
                >
                  {body}
                </button>
              ) : object.href && !object.unavailable ? (
                <Link href={object.href} aria-label={object.title} className={`pressable ${shape} min-h-11 min-w-11`}>
                  {body}
                </Link>
              ) : object.unavailable ? (
                <div className={shape}>{body}</div>
              ) : (
                <button
                  type="button"
                  aria-label={`View ${object.title}`}
                  className={`pressable ${shape} min-h-11 min-w-11`}
                  onClick={() => setViewing(object)}
                >
                  {body}
                </button>
              )}
            </div>
          );
        })}
        {canvasItems.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center px-4">
            <p className="text-body" style={{ color: theme.fontColor }}>
              Add pieces to start your canvas.
            </p>
          </div>
        ) : null}
      </div>
      <MoodboardMediaViewer object={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

function ToolButton({
  icon,
  label,
  onClick,
  danger,
  disabled,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      disabled={disabled}
      className={`pressable flex h-11 w-11 items-center justify-center disabled:opacity-40 ${danger ? 'text-danger-text' : 'text-text-secondary hover:text-text-primary'}`}
    >
      <Icon name={icon} size={20} />
    </button>
  );
}
