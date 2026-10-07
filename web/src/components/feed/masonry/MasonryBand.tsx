'use client';

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { ProductTile } from '@/components/cards/ProductTile';
import {
  LookTile,
  PosterTile,
  MoodboardTile,
  EditorialTile,
  RecommendationBreak,
} from '../FeedUnits';
import {
  heightIsDeterministic,
  metaReservePx,
  unitRatio,
  MASONRY_ROW_PX,
  TILE_INFO_ESTIMATE_PX,
  VIRTUAL_BUFFER_ROOT_MARGIN,
  type BandSegment,
} from './MasonryTypes';
import { readMeasuredHeight, writeMeasuredHeight } from './measurementCache';
import { useContainerWidth } from './useContainerWidth';

export const RenderUnit = memo(function RenderUnit({
  unit,
  priority,
  mediaSizes,
  showSeller,
}: {
  unit: DiscoveryFeedUnit;
  priority?: boolean;
  mediaSizes?: string;
  /** Caller-opted seller attribution line — discovery walls only. */
  showSeller?: boolean;
}) {
  switch (unit.type) {
    case 'listing':
      return <ProductTile item={unit.listing} priority={priority} sizes={mediaSizes} showSeller={showSeller} />;
    case 'look':
      return <LookTile unit={unit} priority={priority} />;
    case 'poster':
      return <PosterTile unit={unit} priority={priority} />;
    case 'moodboard':
      return <MoodboardTile unit={unit} priority={priority} />;
    case 'editorial':
      return <EditorialTile unit={unit} priority={priority} />;
    case 'recommendation_break':
      return <RecommendationBreak unit={unit} />;
  }
});

/**
 * MasonryCell — one grid item. Its geometry (row/column span) is decided
 * by the band from the measurement store; the cell owns two runtime
 * disciplines:
 *
 * - Virtualization (Gestalt's virtualBufferFactor 0.7): an
 *   IntersectionObserver with a ±70%-of-viewport root margin keeps only
 *   units near the viewport mounted. A windowed-out cell renders nothing
 *   but keeps its exact grid span, so scroll height, dense packing and
 *   the scrollbar never move — and with the measurement store warm,
 *   remounting a unit restores its span with no reflow. Windowing engages
 *   after hydration (the SSR markup renders every unit) and degrades to
 *   always-mounted where IntersectionObserver is missing.
 * - Semantics: the cell is the listitem of the masonry's role="list".
 *   There is never focusable invisible content — a unit is either laid
 *   out visibly (at a measured or estimated span) or windowed out
 *   entirely; no hidden measuring pass exists in this architecture.
 */
export const MasonryCell = memo(function MasonryCell({
  unit,
  span,
  columnSpan = 1,
  mediaSizes,
  intrinsicHeight,
  priority,
  showSeller,
  registerMeasureTarget,
}: {
  unit: DiscoveryFeedUnit;
  span: number;
  columnSpan?: number;
  mediaSizes?: string;
  intrinsicHeight: number;
  priority?: boolean;
  showSeller?: boolean;
  registerMeasureTarget: ((id: string, el: HTMLElement | null) => void) | null;
}) {
  const [inWindow, setInWindow] = useState(true);
  const cellRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = cellRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (entry) setInWindow(entry.isIntersecting);
      },
      { rootMargin: VIRTUAL_BUFFER_ROOT_MARGIN },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const measureRef = useCallback(
    (el: HTMLDivElement | null) => registerMeasureTarget?.(unit.id, el),
    [unit.id, registerMeasureTarget],
  );
  return (
    <div
      ref={cellRef}
      // The cell is a member of the band's role="list" whether or not its
      // content is mounted — windowing defers the render, not the
      // membership. Dropping the role out-of-window made the whole list
      // read as empty to AT/axe ("list with no listitems" review flag).
      role="listitem"
      style={{
        gridRow: `span ${span}`,
        gridColumn: `span ${columnSpan}`,
        paddingBottom: 'max(4px, var(--density-row-gap))',
        minWidth: 0,
      }}
    >
      {inWindow ? (
        <div
          ref={registerMeasureTarget != null ? measureRef : undefined}
          style={{
            contentVisibility: 'auto',
            containIntrinsicSize: `auto ${Math.round(intrinsicHeight)}px`,
          }}
        >
          <RenderUnit unit={unit} priority={priority} mediaSizes={mediaSizes} showSeller={showSeller} />
        </div>
      ) : null}
    </div>
  );
});

export function segmentBand(units: DiscoveryFeedUnit[], columns: number): BandSegment[] {
  const segments: BandSegment[] = [];
  let buffer: DiscoveryFeedUnit[] = [];
  const flush = () => {
    if (buffer.length > 0) {
      segments.push({ kind: 'cols', units: buffer });
      buffer = [];
    }
  };
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    const span = Math.max(1, Math.min(unit.span ?? 1, columns));
    if (span > 1) {
      const need = columns - span;
      const ahead = units.slice(i + 1, i + 1 + need);
      if (ahead.length === need) {
        flush();
        segments.push({ kind: 'feature', lead: unit, span, companions: ahead, placement: 'lead' });
        i += need;
        continue;
      }
      if (buffer.length >= need) {
        const companions = buffer.splice(buffer.length - need, need);
        flush();
        segments.push({ kind: 'feature', lead: unit, span, companions, placement: 'trail' });
        continue;
      }
    }
    buffer.push(unit);
  }
  flush();
  return segments;
}

export function Band({
  units,
  columns,
  firstPriority,
  showSeller,
}: {
  units: DiscoveryFeedUnit[];
  columns: number;
  firstPriority?: boolean;
  showSeller?: boolean;
}) {
  const segments = useMemo(() => segmentBand(units, columns), [units, columns]);
  const [bandRef, bandWidth, rowGapPx, bandHeight] = useContainerWidth();
  const [, bumpHeights] = useReducer((c: number) => c + 1, 0);
  const flushRef = useRef(0);
  // Measurements land in the module-level store (identity-keyed, shared by
  // every band and grid, survived across route changes) — the reducer bump
  // only tells this band to re-read it.
  const onMeasure = useCallback(
    (id: string, height: number) => {
      if (height <= 0) return;
      const prev = readMeasuredHeight(id, columns);
      if (prev != null && Math.abs(prev - height) < 0.5) return;
      writeMeasuredHeight(id, height, columns);
      cancelAnimationFrame(flushRef.current);
      flushRef.current = requestAnimationFrame(bumpHeights);
    },
    [columns, bumpHeights],
  );

  const cellIdsRef = useRef(new Map<HTMLElement, string>());
  const cellElsRef = useRef(new Map<string, HTMLElement>());
  const cellObserverRef = useRef<ResizeObserver | null>(null);
  useEffect(
    () => () => {
      cellObserverRef.current?.disconnect();
      cellObserverRef.current = null;
      cancelAnimationFrame(flushRef.current);
    },
    [],
  );
  const registerMeasuredCell = useCallback(
    (id: string, el: HTMLElement | null) => {
      const prev = cellElsRef.current.get(id);
      if (prev === el) return;
      if (prev) {
        cellIdsRef.current.delete(prev);
        cellObserverRef.current?.unobserve(prev);
        cellElsRef.current.delete(id);
      }
      if (el == null) return;
      if (cellObserverRef.current == null) {
        cellObserverRef.current = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const unitId = cellIdsRef.current.get(entry.target as HTMLElement);
            if (unitId != null) onMeasure(unitId, entry.contentRect.height);
          }
        });
      }
      cellElsRef.current.set(id, el);
      cellIdsRef.current.set(el, id);
      cellObserverRef.current.observe(el);
    },
    [onMeasure],
  );

  // Scrollbar ratchet (Gestalt: the container height ratchets via
  // maxHeight). While measurements land after a layout change the band's
  // height can wobble; the ratchet holds the high-water mark so the
  // document height never shrinks mid-scroll and the scrollbar never
  // thrashes. It re-bases when the layout it describes changes — a
  // container width commit or a column-count change (the same epoch that
  // invalidates the measurement store) — so a deliberate resize doesn't
  // strand dead space. Applied to the continuous grid only: the compact
  // branch is a plain flex column with no span corrections to wobble.
  // Lives above the empty-band early return — hooks can't be conditional.
  const ratchetRef = useRef<{ key: string; height: number }>({ key: '', height: 0 });
  const ratchetKey = `${columns}:${Math.round(bandWidth)}`;
  const ratchetedHeight =
    ratchetRef.current.key === ratchetKey
      ? Math.max(ratchetRef.current.height, bandHeight)
      : bandHeight;
  useLayoutEffect(() => {
    ratchetRef.current = { key: ratchetKey, height: ratchetedHeight };
  });

  if (units.length === 0) return null;

  const effectiveWidth = bandWidth > 0 ? bandWidth : 1280;
  const colWidth = (effectiveWidth - (columns - 1) * rowGapPx) / columns;
  const continuous = columns >= 4;
  const columnsFor = (unit: DiscoveryFeedUnit) =>
    continuous ? Math.max(1, Math.min(unit.span ?? 1, columns)) : 1;
  const estimateFor = (unit: DiscoveryFeedUnit) =>
    (colWidth * columnsFor(unit) + rowGapPx * (columnsFor(unit) - 1)) / unitRatio(unit) +
    (heightIsDeterministic(unit) ? metaReservePx(unit) : TILE_INFO_ESTIMATE_PX);
  const heightFor = (unit: DiscoveryFeedUnit) =>
    readMeasuredHeight(unit.id, columns) ?? estimateFor(unit);
  const spanFor = (unit: DiscoveryFeedUnit) =>
    Math.max(1, Math.ceil((heightFor(unit) + rowGapPx) / MASONRY_ROW_PX));

  const gridTemplate = `repeat(${columns}, minmax(0,1fr))`;
  // Priority budget — the first ~4 units in band order get `priority`.
  // That covers the above-fold row at every column count without
  // preloading the whole first screen (priority on everything is
  // priority on nothing).
  const PRIORITY_UNITS = 4;
  const priorityIds = new Set<string>();
  if (firstPriority === true) {
    for (const seg of segments) {
      if (priorityIds.size >= PRIORITY_UNITS) break;
      const segUnits =
        seg.kind === 'feature'
          ? seg.placement === 'lead'
            ? [seg.lead, ...seg.companions]
            : [...seg.companions, seg.lead]
          : seg.units;
      for (const unit of segUnits) {
        priorityIds.add(unit.id);
        if (priorityIds.size >= PRIORITY_UNITS) break;
      }
    }
  }
  const isPriority = (unit: DiscoveryFeedUnit) => priorityIds.has(unit.id);

  // Desktop features share the same measured grid as the surrounding
  // cards. Segmenting them into separate rows leaves incomplete columns
  // above a feature and prevents later cards filling the space beside it.
  // DOM/keyboard order stays the served order; dense placement only packs
  // these independent discovery objects. Compact layouts stay unchanged.
  //
  // Reading-order decision (wave37 T14 / F14): DOM order is the feed's
  // served ranking order, NOT visual column order — a screen reader walks
  // items in the rank the backend chose, and `grid-auto-flow: dense`
  // resolves only where each cell lands visually. The alternative
  // (Pinterest-style column-major lanes, which MasonrySkeleton uses for
  // its decorative draw) would read every item in column 1 before column
  // 2 while sighted users scan row-wise — worse for ranking fidelity and
  // it would reorder on every re-slot. The one accepted divergence is the
  // `feature` segment's trail placement, where companions precede their
  // lead in DOM to match the visual — an authored editorial position, not
  // a reflow accident.
  if (continuous) {
    return (
      <div className="px-1.5 sm:px-2 lg:px-4">
        <div
          ref={bandRef}
          // The continuous grid is the list too — MasonryCell renders
          // role="listitem" in-window, and axe requires that ownership
          // (aria-required-parent). The segmented branch keeps it on the
          // outer column wrapper for the same reason.
          role="list"
          style={{
            display: 'grid',
            gridTemplateColumns: gridTemplate,
            gridAutoRows: `${MASONRY_ROW_PX}px`,
            gridAutoFlow: 'dense',
            columnGap: 'max(4px, var(--density-row-gap))',
            minHeight:
              ratchetedHeight > 0 ? `${Math.ceil(ratchetedHeight)}px` : undefined,
          }}
        >
          {units.map((unit) => (
            <MasonryCell
              key={unit.id}
              unit={unit}
              span={spanFor(unit)}
              columnSpan={columnsFor(unit)}
              mediaSizes={columnsFor(unit) > 1
                ? `${Math.ceil(colWidth * columnsFor(unit) + rowGapPx * (columnsFor(unit) - 1))}px`
                : undefined}
              intrinsicHeight={heightFor(unit)}
              priority={isPriority(unit)}
              showSeller={showSeller}
              registerMeasureTarget={heightIsDeterministic(unit) ? null : registerMeasuredCell}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={bandRef}
      role="list"
      className="flex flex-col gap-[max(4px,var(--density-row-gap))]"
      style={{
        contentVisibility: 'auto',
        containIntrinsicSize: `auto ${Math.max(1, Math.ceil(units.length / columns)) * 340}px`,
      }}
    >
      {segments.map((seg, si) => {
        if (seg.kind === 'feature') {
          const lead = (
            <div key={seg.lead.id} role="listitem" style={{ gridColumn: `span ${seg.span}` }}>
              <RenderUnit unit={seg.lead} priority={isPriority(seg.lead)} showSeller={showSeller} />
            </div>
          );
          const rest = seg.companions.map((unit) => (
            <div key={unit.id} role="listitem" className="min-w-0">
              <RenderUnit unit={unit} priority={isPriority(unit)} showSeller={showSeller} />
            </div>
          ));
          return (
            <div
              key={`feature-${seg.lead.id}`}
              className="grid items-start gap-[max(4px,var(--density-row-gap))] px-1.5 sm:px-2 lg:px-4"
              style={{ gridTemplateColumns: gridTemplate }}
            >
              {seg.placement === 'lead' ? [lead, ...rest] : [...rest, lead]}
            </div>
          );
        }
        return (
          <div
            key={`cols-${si}`}
            className="px-1.5 sm:px-2 lg:px-4"
            style={{
              display: 'grid',
              gridTemplateColumns: gridTemplate,
              gridAutoRows: `${MASONRY_ROW_PX}px`,
              gridAutoFlow: 'dense',
              columnGap: 'max(4px, var(--density-row-gap))',
              rowGap: 0,
            }}
          >
            {seg.units.map((unit) => (
              <MasonryCell
                key={unit.id}
                unit={unit}
                span={spanFor(unit)}
                intrinsicHeight={heightFor(unit)}
                priority={isPriority(unit)}
                showSeller={showSeller}
                registerMeasureTarget={
                  heightIsDeterministic(unit) ? null : registerMeasuredCell
                }
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
