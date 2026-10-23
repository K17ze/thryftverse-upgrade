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
  VIRTUAL_BUFFER_FACTOR,
  type BandSegment,
} from './MasonryTypes';
import { readMeasuredHeight, writeMeasuredHeight } from './measurementCache';
import { useContainerWidth } from './useContainerWidth';
import { packMasonryCells } from './packing';

export const RenderUnit = memo(function RenderUnit({
  unit,
  priority,
  mediaSizes,
  showSeller,
  rememberPhoto,
}: {
  unit: DiscoveryFeedUnit;
  priority?: boolean;
  mediaSizes?: string;
  /** Caller-opted seller attribution line — discovery walls only. */
  showSeller?: boolean;
  rememberPhoto?: boolean;
}) {
  switch (unit.type) {
    case 'listing':
      return <ProductTile item={unit.listing} priority={priority} sizes={mediaSizes} showSeller={showSeller} rememberPhoto={rememberPhoto} />;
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
  columnStart,
  mediaSizes,
  intrinsicHeight,
  priority,
  showSeller,
  rememberPhoto,
  keepMounted = false,
  registerMeasureTarget,
}: {
  unit: DiscoveryFeedUnit;
  span: number;
  columnSpan?: number;
  columnStart?: number;
  mediaSizes?: string;
  intrinsicHeight: number;
  priority?: boolean;
  showSeller?: boolean;
  rememberPhoto?: boolean;
  keepMounted?: boolean;
  registerMeasureTarget: ((id: string, el: HTMLElement | null) => void) | null;
}) {
  const [inWindow, setInWindow] = useState(true);
  const cellRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = cellRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let io: IntersectionObserver;
    let margin = -1;
    const observe = () => {
      const nextMargin = Math.ceil(document.documentElement.clientHeight * VIRTUAL_BUFFER_FACTOR);
      if (nextMargin === margin) return;
      margin = nextMargin;
      io?.disconnect();
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (entry) setInWindow(entry.isIntersecting);
        },
        { rootMargin: `${margin}px 0px ${margin}px 0px` },
      );
      io.observe(el);
    };
    observe();
    window.addEventListener('resize', observe);
    return () => {
      io.disconnect();
      window.removeEventListener('resize', observe);
    };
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
        gridColumn: columnStart != null ? `${columnStart + 1} / span ${columnSpan}` : `span ${columnSpan}`,
        paddingBottom: 'max(4px, var(--density-row-gap))',
        minWidth: 0,
      }}
    >
      {inWindow || keepMounted ? (
        <div
          ref={registerMeasureTarget != null ? measureRef : undefined}
          style={{
            contentVisibility: 'auto',
            containIntrinsicSize: `auto ${Math.round(intrinsicHeight)}px`,
          }}
        >
          <RenderUnit unit={unit} priority={priority} mediaSizes={mediaSizes} showSeller={showSeller} rememberPhoto={rememberPhoto} />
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
  rememberPhoto,
  dense,
}: {
  units: DiscoveryFeedUnit[];
  columns: number;
  firstPriority?: boolean;
  showSeller?: boolean;
  rememberPhoto?: boolean;
  dense?: boolean;
}) {
  const continuous = dense ?? columns >= 4;
  const segments = useMemo(() => segmentBand(units, columns), [units, columns]);
  // Segmented branch: the width observer sits on the first padded `cols`
  // grid, not the unpadded band wrapper. contentRect excludes padding, so
  // only the grid reports the true track total. Measured heights are cached
  // under a width-derived key (measurementCache keyFor) and written from each
  // cell's own contentRect; observing the wrapper inflated the read key by
  // 2·padding/columns, so the cache never hit on segmented (mobile) walls and
  // every tile kept its estimated row span.
  const firstColsSegmentIndex = segments.findIndex((segment) => segment.kind === 'cols');
  // Keep the focused band's neighbours in DOM so Tab follows served order
  // even when the user wheels away from the focused object.
  const [focusWithin, setFocusWithin] = useState(false);
  const onBandBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocusWithin(false);
  };
  const [bandRef, bandWidth, rowGapPx] = useContainerWidth();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const registerGrid = useCallback((el: HTMLDivElement | null) => {
    gridRef.current = el;
    bandRef(el);
  }, [bandRef]);
  const [, bumpHeights] = useReducer((c: number) => c + 1, 0);
  const flushRef = useRef(0);
  // Measurements land in the module-level store (identity-keyed, shared by
  // every band and grid, survived across route changes) — the reducer bump
  // only tells this band to re-read it.
  const onMeasure = useCallback(
    (id: string, height: number, width: number) => {
      if (height <= 0 || width <= 0) return;
      const prev = readMeasuredHeight(id, width);
      if (prev != null && Math.abs(prev - height) < 0.5) return;
      writeMeasuredHeight(id, height, width);
      cancelAnimationFrame(flushRef.current);
      flushRef.current = requestAnimationFrame(bumpHeights);
    },
    [bumpHeights],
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
            if (unitId != null) onMeasure(unitId, entry.contentRect.height, entry.contentRect.width);
          }
        });
      }
      cellElsRef.current.set(id, el);
      cellIdsRef.current.set(el, id);
      cellObserverRef.current.observe(el);
    },
    [onMeasure],
  );

  // Only an append retains the previous content's height as a floor.
  // Initial estimates and later measurements must be free to settle;
  // ratcheting the parent's own height preserves its minHeight forever.
  // Cells retain fixed row spans when windowed out, so their track extents
  // remain the source of truth even without mounted tile content.
  const unitKeys = useMemo(() => units.map((unit) =>
    JSON.stringify([unit.id, unit.type, unit.span ?? 1, unitRatio(unit)]),
  ), [units]);
  const extentRef = useRef<{
    layout: string;
    units: string[];
    tracks: string[];
    height: number;
    floor: number;
  } | null>(null);
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) {
      extentRef.current = null;
      return;
    }
    const rect = el.getBoundingClientRect();
    // Before the width hook catches up, spans still describe the fallback
    // or previous width. Never save that geometry as an append floor.
    if (bandWidth <= 0 || Math.round(rect.width) !== Math.round(bandWidth)) {
      el.style.minHeight = '';
      extentRef.current = null;
      return;
    }
    let height = 0;
    const tracks: string[] = [];
    for (const child of el.children) {
      const cell = child as HTMLElement;
      const cellRect = cell.getBoundingClientRect();
      height = Math.max(height, cellRect.bottom - rect.top);
      tracks.push(JSON.stringify([
        cell.style.gridRow,
        cell.style.gridColumn,
        Math.round(cellRect.width * 100),
        Math.round(cellRect.height * 100),
      ]));
    }
    height = Math.ceil(height);
    const layout = `${columns}:${Math.round(bandWidth)}:${rowGapPx}:${showSeller === true}:${continuous}`;
    const previous = extentRef.current;
    const preservesPrefix = previous != null && previous.layout === layout &&
      tracks.length === unitKeys.length &&
      previous.units.length <= unitKeys.length &&
      previous.units.every((key, index) =>
        key === unitKeys[index] && previous.tracks[index] === tracks[index],
      );
    // An append floor expires when an existing cell's estimated tracks
    // correct, even if its identity and media ratio have not changed.
    const floor = preservesPrefix
      ? unitKeys.length > previous.units.length
        ? Math.max(previous.floor, previous.height)
        : previous.floor
      : 0;
    el.style.minHeight = floor > 0 ? `${floor}px` : '';
    extentRef.current = { layout, units: unitKeys, tracks, height, floor };
  });

  if (units.length === 0) return null;

  const effectiveWidth = bandWidth > 0 ? bandWidth : 1280;
  const colWidth = (effectiveWidth - (columns - 1) * rowGapPx) / columns;
  const columnsFor = (unit: DiscoveryFeedUnit) =>
    continuous ? Math.max(1, Math.min(unit.span ?? 1, columns)) : 1;
  const widthFor = (unit: DiscoveryFeedUnit) =>
    colWidth * columnsFor(unit) + rowGapPx * (columnsFor(unit) - 1);
  const estimateFor = (unit: DiscoveryFeedUnit) =>
    widthFor(unit) / unitRatio(unit) +
    (heightIsDeterministic(unit) ? metaReservePx(unit) : TILE_INFO_ESTIMATE_PX);
  const heightFor = (unit: DiscoveryFeedUnit) =>
    readMeasuredHeight(unit.id, widthFor(unit)) ?? estimateFor(unit);
  const spanFor = (unit: DiscoveryFeedUnit) =>
    Math.max(1, Math.ceil((heightFor(unit) + rowGapPx) / MASONRY_ROW_PX));
  const placements = continuous ? packMasonryCells(
    units.map(unit => ({ span: columnsFor(unit), rows: spanFor(unit) })), columns,
  ).placements : [];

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
          ref={registerGrid}
          onFocusCapture={() => setFocusWithin(true)}
          onBlurCapture={onBandBlur}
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
          }}
        >
          {units.map((unit, index) => (
            <MasonryCell
              key={unit.id}
              unit={unit}
              span={spanFor(unit)}
              columnSpan={columnsFor(unit)}
              columnStart={columnsFor(unit) > 1 ? placements[index].column : undefined}
              mediaSizes={columnsFor(unit) > 1
                ? `${Math.ceil(colWidth * columnsFor(unit) + rowGapPx * (columnsFor(unit) - 1))}px`
                : undefined}
              intrinsicHeight={heightFor(unit)}
              priority={isPriority(unit)}
              showSeller={showSeller}
              rememberPhoto={rememberPhoto}
              keepMounted={focusWithin}
              registerMeasureTarget={heightIsDeterministic(unit) ? null : registerMeasuredCell}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={firstColsSegmentIndex === -1 ? bandRef : undefined}
      onFocusCapture={() => setFocusWithin(true)}
      onBlurCapture={onBandBlur}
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
              <RenderUnit unit={seg.lead} priority={isPriority(seg.lead)} showSeller={showSeller} rememberPhoto={rememberPhoto} />
            </div>
          );
          const rest = seg.companions.map((unit) => (
            <div key={unit.id} role="listitem" className="min-w-0">
              <RenderUnit unit={unit} priority={isPriority(unit)} showSeller={showSeller} rememberPhoto={rememberPhoto} />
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
            ref={si === firstColsSegmentIndex ? bandRef : undefined}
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
                rememberPhoto={rememberPhoto}
                keepMounted={focusWithin}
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
