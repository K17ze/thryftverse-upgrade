'use client';

/**
 * VisualSearchRegionPicker — honest region-of-interest on the uploaded
 * photo, extended for W26-G multi-object selection. Drag draws a frame;
 * a tap lands a focus box centred on the tap. Each commit ADDS an object
 * region (up to MAX_REGIONS — the backend's own cap); committed frames
 * are numbered to match the `regions[]` wire order and each carries a
 * remove affordance. "Whole image" clears back to the full frame.
 *
 * The overlay covers the rendered <img> exactly (width-constrained natural
 * aspect — no letterbox), so pointer fractions map 1:1 to image fractions.
 */

import { useCallback, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import {
  MAX_REGIONS,
  MIN_REGION_FRACTION,
  TAP_FOCUS_FRACTION,
  type VisualSearchRegion,
} from './visualSearchTypes';

interface VisualSearchRegionPickerProps {
  imageUrl: string;
  regions: VisualSearchRegion[];
  onChange: (regions: VisualSearchRegion[]) => void;
}

interface Point {
  x: number;
  y: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Arrow-key travel per press, as a fraction of the frame. */
const NUDGE_STEP = 0.025;

function rectFromPoints(a: Point, b: Point): VisualSearchRegion {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

function focusBoxAt(p: Point): VisualSearchRegion {
  const s = TAP_FOCUS_FRACTION;
  return {
    x: Math.min(Math.max(0, p.x - s / 2), 1 - s),
    y: Math.min(Math.max(0, p.y - s / 2), 1 - s),
    width: s,
    height: s,
  };
}

export function VisualSearchRegionPicker({
  imageUrl,
  regions,
  onChange,
}: VisualSearchRegionPickerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<Point | null>(null);
  const [draft, setDraft] = useState<VisualSearchRegion | null>(null);
  // Set briefly when a commit is refused at the cap — the status line
  // explains why the new frame didn't stick instead of silently dropping.
  const [capHit, setCapHit] = useState(false);

  const toFraction = useCallback((e: React.PointerEvent): Point => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: clamp01((e.clientX - rect.left) / rect.width),
      y: clamp01((e.clientY - rect.top) / rect.height),
    };
  }, []);

  const atCap = regions.length >= MAX_REGIONS;
  // The in-progress frame renders like a committed one once it's
  // underway; committed regions below keep their numbered badges.
  const draftShown = draft;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    startRef.current = toFraction(e);
    setDraft(null);
    setCapHit(false);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const start = startRef.current;
    if (!start) return;
    setDraft(rectFromPoints(start, toFraction(e)));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const start = startRef.current;
    startRef.current = null;
    if (!start) return;
    const end = toFraction(e);
    const drawn = rectFromPoints(start, end);
    // A tap (sub-minimum drag) lands a focus box centred on the point;
    // a real drag commits the drawn frame once it's above the floor.
    const next =
      drawn.width < MIN_REGION_FRACTION && drawn.height < MIN_REGION_FRACTION
        ? focusBoxAt(end)
        : drawn;
    setDraft(null);
    if (atCap) {
      // The cap is the backend's regions limit — refuse honestly rather
      // than silently replace a frame the member committed.
      setCapHit(true);
      return;
    }
    onChange([...regions, next]);
  };

  const removeRegion = (index: number) => {
    onChange(regions.filter((_, i) => i !== index));
  };

  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

  /**
   * Keyboard path — the stage is a real named, focusable widget. The
   * first arrow press lands the tap-size focus box at centre; further
   * arrows nudge the most recently added frame inside the image bounds.
   * Pointer users keep drag/tap; "Whole image" remains the no-region
   * escape for both.
   */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const dir =
      e.key === 'ArrowLeft'
        ? { x: -1, y: 0 }
        : e.key === 'ArrowRight'
          ? { x: 1, y: 0 }
          : e.key === 'ArrowUp'
            ? { x: 0, y: -1 }
            : e.key === 'ArrowDown'
              ? { x: 0, y: 1 }
              : null;
    if (!dir) return;
    e.preventDefault();
    if (regions.length === 0) {
      if (atCap) return;
      onChange([focusBoxAt({ x: 0.5, y: 0.5 })]);
      return;
    }
    const base = regions[regions.length - 1];
    onChange([
      ...regions.slice(0, -1),
      {
        ...base,
        x: Math.min(Math.max(0, base.x + dir.x * NUDGE_STEP), 1 - base.width),
        y: Math.min(Math.max(0, base.y + dir.y * NUDGE_STEP), 1 - base.height),
      },
    ]);
  };

  // Single-frame focus treatment keeps the 4-panel scrim (the dimmed
  // surround is the whole point when one object is framed); with several
  // objects the frames + number badges carry the grouping instead — a
  // shared scrim would imply the unframed area is excluded from matching,
  // which multi-object search doesn't do. The same applies while drafting
  // a second-or-later region: the draft must not dim the committed frames
  // (nor render its dashed rect twice below).
  const singleFocus =
    regions.length === 0
      ? draftShown
      : draftShown === null && regions.length === 1
        ? regions[0]
        : null;

  return (
    <div>
      <div
        ref={stageRef}
        role="group"
        tabIndex={0}
        aria-label="Frame objects in your photo. Drag to add a region for each object, tap to focus around a point, or use arrow keys to move the latest frame."
        className="relative w-full touch-none select-none overflow-hidden rounded-lg bg-surface-alt"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          startRef.current = null;
          setDraft(null);
        }}
      >
        {/* Stays a plain img by design, not just because blob previews
            bypass next/image: the frame's height is the image's own
            natural aspect (h-auto w-full — a fixed box would letterbox),
            and the scrim/frame overlay is positioned as fractions of the
            rendered element's rect, so pointer coordinates map 1:1 onto
            image pixels. AppImage's reserved-ratio wrapper can't express
            "size to whatever this upload is". */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt="Your photo — drag to frame each object"
          className="block h-auto w-full"
          draggable={false}
        />

        {/* Committed object frames — numbered in wire order, each with
            its own remove affordance. */}
        {regions.map((region, i) => (
          <div key={i}>
            <div
              className="pointer-events-none absolute border-2 border-scrim-text-primary"
              style={{
                left: pct(region.x),
                top: pct(region.y),
                width: pct(region.width),
                height: pct(region.height),
              }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute flex h-5 w-5 items-center justify-center rounded-full bg-overlay text-[11px] font-semibold text-scrim-text-primary"
              style={{
                left: pct(region.x),
                top: pct(region.y),
                transform: 'translate(-50%, -50%)',
              }}
            >
              {i + 1}
            </span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => removeRegion(i)}
              aria-label={`Remove framed object ${i + 1}`}
              className="pressable absolute flex h-7 w-7 items-center justify-center rounded-full bg-overlay text-scrim-text-primary"
              style={{
                left: pct(region.x + region.width),
                top: pct(region.y),
                transform: 'translate(-50%, -50%)',
              }}
            >
              <Icon name="close" size={12} />
            </button>
          </div>
        ))}

        {singleFocus ? (
          <>
            {/* Scrim outside the single frame — four panels, hairline rect. */}
            <div className="pointer-events-none absolute inset-x-0 top-0 bg-overlay" style={{ height: pct(singleFocus.y) }} />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 bg-overlay"
              style={{ top: pct(singleFocus.y + singleFocus.height) }}
            />
            <div
              className="pointer-events-none absolute top-0 bg-overlay"
              style={{ left: 0, width: pct(singleFocus.x), top: pct(singleFocus.y), height: pct(singleFocus.height) }}
            />
            <div
              className="pointer-events-none absolute bg-overlay"
              style={{
                left: pct(singleFocus.x + singleFocus.width),
                right: 0,
                top: pct(singleFocus.y),
                height: pct(singleFocus.height),
              }}
            />
            {draftShown ? (
              <div
                className="pointer-events-none absolute border-2 border-dashed border-scrim-text-primary"
                style={{
                  left: pct(draftShown.x),
                  top: pct(draftShown.y),
                  width: pct(draftShown.width),
                  height: pct(draftShown.height),
                }}
              />
            ) : null}
          </>
        ) : null}

        {/* Draft frame while dragging over ≥1 committed region — the
            singleFocus branch above renders the dashed frame only for
            the zero-region (first-frame) case. */}
        {draft && regions.length > 0 ? (
          <div
            className="pointer-events-none absolute border-2 border-dashed border-scrim-text-primary"
            style={{
              left: pct(draft.x),
              top: pct(draft.y),
              width: pct(draft.width),
              height: pct(draft.height),
            }}
          />
        ) : null}
      </div>

      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="tnum text-caption text-text-muted" aria-live="polite">
          {capHit
            ? `${MAX_REGIONS} areas max — remove one to reframe`
            : regions.length > 0
              ? `${regions.length} of ${MAX_REGIONS} objects framed — drag to add another`
              : 'Drag, tap or use arrow keys to frame each object'}
        </p>
        {regions.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setCapHit(false);
              onChange([]);
            }}
            className="pressable flex items-center gap-1 rounded-md px-2 py-1 text-caption font-medium text-text-secondary hover:text-text-primary"
          >
            <Icon name="close" size={14} />
            Whole image
          </button>
        ) : null}
      </div>
    </div>
  );
}
