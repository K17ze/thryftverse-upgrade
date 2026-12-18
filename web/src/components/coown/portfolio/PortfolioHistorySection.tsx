'use client';

/**
 * PortfolioHistorySection — the holder surface's time-series answer (web
 * port of native CoOwnPortfolioHistoryChart, commit 4c7c11963).
 *
 * Renders the user's REAL daily valuation snapshots (GET
 * /co-own/portfolio/history, written by the coown_portfolio_snapshot
 * worker from the same projection the positions list renders) as one
 * line over event-time. This augments the portfolio's P&L summary — it
 * never replaces it: the summary is the zero-history truth, this chart
 * is the history as it accumulates.
 *
 * Honesty rules (the family's sparse-observation rule, lifted to a daily
 * series — see portfolioHistoryModel):
 *  - Only real snapshot points are drawn. A missed day is absent — the
 *    line breaks across the gap; nothing is interpolated.
 *  - A null-marked day is skipped, never drawn as £0.
 *  - The range selector offers the family's range grammar; the chart
 *    renders the real points within the selected window and says so when
 *    a window holds none.
 *  - The "since" note anchors the series to the first snapshot that
 *    actually exists — the history starts where the data starts.
 *
 * Visual grammar is the web chart family's: deterministic SVG, the nice-
 * tick value axis (charts/axis), direction colour from the overall move
 * across the drawn runs, gradient area fill, isolated observations as
 * discrete dots, a pointer/keyboard crosshair with a live region, and
 * the section's textual summary as the screen-reader fallback. Money is
 * drawn through the co-own family's gbp() renderer — the same one the
 * summary card and position rows use.
 */

import { useMemo, useRef, useState } from 'react';
import type { CoOwnPortfolioHistory } from '@/lib/api/services/coownPortfolioHistory';
import { gbp } from '@/components/coown/format';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import { axisText, niceTicks } from '@/components/charts/axis';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  historyDirection,
  historyRunShape,
  PORTFOLIO_HISTORY_RANGES,
  parseSnapshotDate,
  visibleHistoryPoints,
  type PortfolioHistoryRange,
} from './portfolioHistoryModel';

const W = 720;
const H = 200;
const PAD_R = 64;
const PAD_B = 24;
const PAD_T = 12;
/** Left gutter keeps isolated edge dots off the frame edge. */
const PAD_L = 10;

/** 'YYYY-MM-DD' → the reader's date, e.g. "18 Dec 2026". */
function formatSnapshotDate(date: string): string {
  const ts = parseSnapshotDate(date);
  if (ts == null) return date;
  return new Date(ts).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Compact axis label — adapts to the range like the family's date axis. */
function formatAxisDate(ts: number, range: PortfolioHistoryRange): string {
  const date = new Date(ts);
  if (range === '1Y' || range === '5Y') {
    return date.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
  }
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

interface PortfolioHistorySectionProps {
  /** The history read's data — null until it lands. */
  history: CoOwnPortfolioHistory | null | undefined;
  /** The read is in flight and nothing has loaded yet. */
  isLoading: boolean;
  /** The read failed — the positions list is unaffected; this section
   *  says it is unavailable rather than hiding the question. */
  isError: boolean;
}

export function PortfolioHistorySection({
  history,
  isLoading,
  isError,
}: PortfolioHistorySectionProps) {
  const [range, setRange] = useState<PortfolioHistoryRange>('1M');
  const boxRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const gradId = useRef('portfolio-history-fill').current;

  const points = useMemo(() => history?.points ?? [], [history]);

  // The window holds only real instants — memoized on the series and the
  // range so the geometry memos keep their identity across unrelated
  // re-renders.
  const visible = useMemo(
    () => visibleHistoryPoints(points, range, Date.now()),
    [points, range],
  );
  const shape = useMemo(() => historyRunShape(visible), [visible]);
  const direction = useMemo(
    () => historyDirection(visible, shape.lineRuns),
    [visible, shape.lineRuns],
  );

  // ── Geometry over the real instants ──
  // Computed unconditionally (empty in the quiet states) — every hook
  // above and below runs in the same order on every render; the state
  // branches below only choose what is DRAWN.
  const plotW = W - PAD_L - PAD_R;
  const timestamps = shape.timestamps;
  const values = visible.map((entry) => entry.point.markedGbp as number);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const flat = max === min;
  const scale = niceTicks(min, max, 4);
  const top = Math.max(scale.ticks[scale.ticks.length - 1] ?? max, max);
  const bottom = Math.min(scale.ticks[0] ?? min, min);
  const span = timestamps.length ? timestamps[timestamps.length - 1]! - timestamps[0]! : 0;

  // Event-time positions: real instants on the x-axis, so a missed day
  // shows as horizontal spacing, not a smoothed-over gap. The bucket
  // padding keeps an isolated observation off the frame edges.
  const centers = useMemo(() => {
    if (!timestamps.length) return [] as number[];
    let smallestStep = span || 1;
    for (let i = 1; i < timestamps.length; i += 1) {
      const step = timestamps[i]! - timestamps[i - 1]!;
      if (step > 0) smallestStep = Math.min(smallestStep, step);
    }
    const bucketWidth = span > 0 ? (plotW * smallestStep) / (span + smallestStep) : plotW;
    return timestamps.map((time) =>
      span > 0
        ? PAD_L + bucketWidth / 2 + ((plotW - bucketWidth) * (time - timestamps[0]!)) / span
        : PAD_L + plotW / 2,
    );
  }, [timestamps, span, plotW]);

  const yFor = (value: number) =>
    flat
      ? PAD_T + (H - PAD_T - PAD_B) / 2
      : PAD_T + (1 - (value - bottom) / (top - bottom || 1)) * (H - PAD_T - PAD_B);

  const strokeColor =
    direction === 'up'
      ? 'var(--coown-up)'
      : direction === 'down'
        ? 'var(--coown-down)'
        : 'var(--text-secondary)';

  // One path per uninterrupted run — a missing day never draws an
  // interpolated price, it breaks the run (the family's sparse rule).
  const runPaths = shape.lineRuns.map((run) => {
    const d = run
      .map((index, position) => {
        const x = centers[index]!;
        const y = yFor(values[index]!);
        return `${position === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const baseline = (H - PAD_B).toFixed(1);
    const area =
      `${d} L${centers[run[run.length - 1]!]!.toFixed(1)},${baseline}` +
      ` L${centers[run[0]!]!.toFixed(1)},${baseline} Z`;
    return { d, area };
  });

  const latest = visible.length ? visible[visible.length - 1]! : null;
  const active = activeIdx != null ? visible[activeIdx] ?? null : null;

  // ── Quiet states: loading / unavailable / no series yet ──
  // No range chips here — there is nothing to range over. The chip row
  // appears with the series and survives every in-range state after it.
  if (isLoading) {
    return (
      <section className="mt-10" aria-label="Performance history">
        <h2 className="text-section-title font-semibold text-text-primary">
          Performance history
        </h2>
        <div className="mt-3" role="status" aria-busy aria-label="Loading history">
          <Skeleton className="h-40 w-full rounded-md" />
        </div>
      </section>
    );
  }
  if (isError) {
    return (
      <section className="mt-10" aria-label="Performance history">
        <h2 className="text-section-title font-semibold text-text-primary">
          Performance history
        </h2>
        <p className="mt-3 text-meta text-text-muted">History unavailable</p>
      </section>
    );
  }
  if (points.length === 0) {
    return (
      <section className="mt-10" aria-label="Performance history">
        <h2 className="text-section-title font-semibold text-text-primary">
          Performance history
        </h2>
        <div className="mt-3">
          <p className="text-body text-text-secondary">No history yet</p>
          <p className="mt-1 text-meta text-text-muted">
            Your portfolio is valued once a day — this chart fills in as
            valuations are recorded.
          </p>
        </div>
      </section>
    );
  }

  // ── Screen-reader summary: the chart's data fallback. Only real
  // values, formatted exactly as the axis draws them. ──
  const summary = !visible.length
    ? 'No portfolio valuations in this range.'
    : visible.length === 1
      ? `Portfolio valuation history, ${range}: one valuation, ${gbp(
          visible[0]!.point.markedGbp as number,
        )}, recorded ${formatSnapshotDate(visible[0]!.point.date)}.`
      : (() => {
          const first = values[0]!;
          const last = values[values.length - 1]!;
          const change = last - first;
          const changeText =
            first === 0
              ? 'change unavailable'
              : change === 0
                ? 'unchanged'
                : `${change > 0 ? 'up' : 'down'} ${Math.abs(
                    (change / first) * 100,
                  ).toFixed(1)} percent`;
          return (
            `Portfolio valuation history, ${range}: first ${gbp(first)}, ` +
            `latest ${gbp(last)}, ${changeText}.`
          );
        })();

  const pick = (clientX: number) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box || !centers.length) return;
    const px = ((clientX - box.left) / box.width) * W;
    // Nearest real instant — gaps between runs are never interpolated
    // into a plotted value.
    let best = 0;
    let bestDist = Infinity;
    centers.forEach((x, i) => {
      const dist = Math.abs(x - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    setActiveIdx(best);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!centers.length) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      setActiveIdx((i) => {
        const from = i ?? (delta > 0 ? -1 : centers.length);
        return Math.max(0, Math.min(centers.length - 1, from + delta));
      });
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIdx(centers.length - 1);
    } else if (e.key === 'Escape') {
      setActiveIdx(null);
    }
  };

  // The anchor note describes the SERIES, not the window: while the whole
  // series holds at most one real valuation the note says the history has
  // just begun; once a run exists it orients the axis with its first date.
  const drawableCount = points.filter((p) => p.markedGbp != null).length;
  const sinceNote = history?.firstSnapshotDate
    ? drawableCount <= 1
      ? `First valuation recorded ${formatSnapshotDate(history.firstSnapshotDate)}. Your history grows with each daily valuation.`
      : `Daily valuations since ${formatSnapshotDate(history.firstSnapshotDate)}`
    : null;

  const dateAxis = visible.length
    ? {
        start: formatAxisDate(timestamps[0]!, range),
        end: formatAxisDate(timestamps[timestamps.length - 1]!, range),
      }
    : null;

  return (
    <section className="mt-10" aria-label="Performance history">
      <h2 className="text-section-title font-semibold text-text-primary">
        Performance history
      </h2>

      {/* Readout — the latest real valuation in the window, drawn through
          the family's money renderer. */}
      {latest ? (
        <div className="mt-2">
          <p className="tnum text-price-list font-semibold text-text-primary">
            {gbp(latest.point.markedGbp as number)}
          </p>
          <p className="mt-0.5 text-meta text-text-secondary">
            Latest valuation · {formatSnapshotDate(latest.point.date)}
          </p>
        </div>
      ) : null}

      {!visible.length ? (
        // The window holds no real valuations — say so; the chips below
        // stay so the reader can widen the range.
        <p className="mt-3 text-meta text-text-muted">No valuations in this range</p>
      ) : (
        <div
          ref={boxRef}
          className="relative mt-3 touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          role="img"
          aria-label={`${summary} Use left and right arrow keys to read each valuation.`}
          aria-keyshortcuts="ArrowLeft ArrowRight Home End Escape"
          tabIndex={0}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerLeave={() => setActiveIdx(null)}
          onKeyDown={onKeyDown}
        >
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                {/* Explicit direction colour — a gradient stop's
                    currentColor resolves from the defs' own context, not
                    the referencing path, so the family's direction token
                    is passed directly. */}
                <stop offset="0%" stopColor={strokeColor} stopOpacity={0.16} />
                <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
              </linearGradient>
            </defs>

            {!flat
              ? scale.ticks.map((value) => (
                  <g key={value}>
                    <line
                      x1={PAD_L}
                      x2={W - PAD_R}
                      y1={yFor(value)}
                      y2={yFor(value)}
                      className="stroke-border-subtle"
                      strokeWidth={1}
                      strokeDasharray="2 5"
                    />
                    <text
                      x={W - PAD_R + 8}
                      y={yFor(value) + 4}
                      fontSize={11}
                      className="tnum fill-text-muted"
                    >
                      {axisText(value, scale.decimals, '£')}
                    </text>
                  </g>
                ))
              : null}

            <g>
              {runPaths.map((path, i) => (
                <path key={`a${i}`} d={path.area} fill={`url(#${gradId})`} />
              ))}
              {runPaths.map((path, i) => (
                <path
                  key={`l${i}`}
                  d={path.d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {/* Isolated observations are discrete marks, not a line. */}
              {shape.isolated.map((index) => (
                <circle
                  key={timestamps[index]}
                  cx={centers[index]}
                  cy={yFor(values[index]!)}
                  r={3}
                  fill={strokeColor}
                />
              ))}
            </g>

            {dateAxis ? (
              <>
                <text x={PAD_L} y={H - 6} fontSize={11} className="tnum fill-text-muted">
                  {dateAxis.start}
                </text>
                <text
                  x={W - PAD_R}
                  y={H - 6}
                  fontSize={11}
                  textAnchor="end"
                  className="tnum fill-text-muted"
                >
                  {dateAxis.end}
                </text>
              </>
            ) : null}

            {active ? (
              <g>
                <line
                  x1={centers[activeIdx!]}
                  x2={centers[activeIdx!]}
                  y1={PAD_T}
                  y2={H - PAD_B}
                  className="stroke-border"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <circle
                  cx={centers[activeIdx!]}
                  cy={yFor(active.point.markedGbp as number)}
                  r={3.5}
                  className="fill-text-primary"
                />
              </g>
            ) : null}
          </svg>

          {active ? (
            <ChartTooltip leftPct={(centers[activeIdx!] / W) * 100}>
              <p className="tnum text-numeric-meta text-text-primary">
                {gbp(active.point.markedGbp as number)}
              </p>
              <p className="text-meta text-text-muted">
                {formatSnapshotDate(active.point.date)}
              </p>
            </ChartTooltip>
          ) : null}

          <p role="status" aria-live="polite" className="sr-only">
            {active
              ? `${formatSnapshotDate(active.point.date)}: ${gbp(
                  active.point.markedGbp as number,
                )}`
              : ''}
          </p>
        </div>
      )}

      {sinceNote ? (
        <p className="mt-2 text-meta text-text-muted">{sinceNote}</p>
      ) : null}

      {/* The range grammar — the family's window switcher. */}
      <div className="mt-3">
        <SegmentedControl
          options={PORTFOLIO_HISTORY_RANGES.map((r) => ({ value: r, label: r }))}
          value={range}
          onChange={setRange}
        />
      </div>
    </section>
  );
}