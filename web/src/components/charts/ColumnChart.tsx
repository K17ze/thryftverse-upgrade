'use client';

/**
 * ColumnChart — the house grammar for a value that lands as separate events.
 *
 * Revenue, orders, listings published: these arrive as discrete buckets, and a
 * day with no sales is a fact about the period, not a gap in a curve. A smoothed
 * line drawn through them invents continuity between two sales and hides the
 * empty days, which is why the same data read one way on the seller hub (columns
 * with an amount axis) and another way on the analytics page (an area curve with
 * no numbers at all). This is that column grammar, generalised out of
 * RevenueChart so both surfaces — and the Co-own windows that show the same
 * shape — are drawn by one implementation.
 *
 * What the grammar insists on, because a chart that cannot be read is decoration:
 *   - the amount axis is labelled with nice numbers from the shared axis module,
 *     at the precision the chosen step actually needs, and never twice;
 *   - the top of the plot is the top *tick*, not the tallest bar, so a gridline
 *     is never the same thing as the data;
 *   - a zero bucket is drawn as a tick on the baseline: absence drawn is
 *     information, absence invisible is a guess;
 *   - the reference line is the average of the very buckets being plotted, and
 *     it is labelled as what it is, not presented as a target;
 *   - a bucket can be read by keyboard as well as by pointer, and the whole
 *     shape is stated in words for a reader who cannot see it.
 *
 * A dense quantity — views, likes, a price series — is a different question, and
 * there the shape is the information; that is what LineChart is for.
 */

import { useMemo, useRef, useState } from 'react';
import { axisText, niceTicks } from './axis';

const W = 720;
const PAD_R = 58;
const PAD_B = 26;
const PAD_T = 10;

export interface ColumnPoint {
  /** Bucket label as the caller renders it: a short date, a week name. */
  label: string;
  value: number;
  /** What produced the value, shown in the readout: "4 orders". */
  hint?: string;
}

export interface ColumnChartProps {
  points: ColumnPoint[];
  formatValue: (value: number) => string;
  /** Prefix for axis numbers only: '£' for money, '' for counts. */
  axisPrefix?: string;
  /** What one bucket is, for the average line: "day", "week". */
  unitLabel: string;
  /** How an empty bucket is named: "no sales". Omitted and zeros are drawn but not named. */
  absenceLabel?: string;
  emptyLabel: string;
  ariaLabel: string;
  height?: number;
}

interface Column {
  x: number;
  w: number;
  h: number;
  zero: boolean;
  point: ColumnPoint;
}

export function ColumnChart({
  points,
  formatValue,
  axisPrefix = '',
  unitLabel,
  absenceLabel,
  emptyLabel,
  ariaLabel,
  height = 220,
}: ColumnChartProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const H = height;

  const model = useMemo(() => {
    const dataMax = Math.max(0, ...points.map((p) => p.value));
    if (points.length === 0 || dataMax <= 0) return null;

    const scale = niceTicks(0, dataMax, 4);
    const step = scale.ticks.length > 1 ? scale.ticks[1]! - scale.ticks[0]! : dataMax;
    const top = Math.max(scale.ticks[scale.ticks.length - 1] ?? 0, dataMax);
    // The plot stops at a labelled tick, never at the tallest value: a gridline
    // that is the data itself makes the top of the chart unreadable.
    const axisTop = dataMax > top ? top + step : top;

    const innerW = W - PAD_R;
    const colW = Math.min(14, Math.max(3, (innerW / points.length) * 0.62));
    const y = (v: number) => H - PAD_B - (v / axisTop) * (H - PAD_B - PAD_T);

    const columns: Column[] = points.map((p, i) => {
      const centre = (i + 0.5) * (innerW / points.length);
      return {
        x: centre - colW / 2,
        w: colW,
        h: (p.value / axisTop) * (H - PAD_B - PAD_T),
        zero: p.value <= 0,
        point: p,
      };
    });

    const total = points.reduce((sum, p) => sum + p.value, 0);
    const average = total / points.length;
    const zeroBuckets = points.filter((p) => p.value <= 0).length;
    const peak = points.reduce((best, p) => (p.value > best.value ? p : best), points[0]!);
    const peakIndex = points.reduce((best, p, i) => (p.value > points[best]!.value ? i : best), 0);

    // Bucket labels are deduplicated by rendered text and anchored at the ends,
    // so a 7-day window and a 90-day window both get a legible span without one
    // label landing on top of another.
    const labels: { index: number; text: string; anchor: 'start' | 'middle' | 'end' }[] = [];
    const wanted = points.length <= 4 ? points.length : 4;
    for (let k = 0; k < wanted; k += 1) {
      const index = Math.round((k * (points.length - 1)) / Math.max(1, wanted - 1));
      const text = points[index]!.label;
      if (labels.some((l) => l.text === text)) continue;
      labels.push({
        index,
        text,
        anchor: k === 0 ? 'start' : k === wanted - 1 ? 'end' : 'middle',
      });
    }

    return { columns, y, ticks: scale.ticks, decimals: scale.decimals, average, zeroBuckets, peak, peakIndex, labels, innerW };
  }, [points, H]);

  if (!model) {
    return (
      <div className="flex h-24 items-center justify-center rounded-md border border-dashed border-border">
        <p className="text-meta text-text-muted">{emptyLabel}</p>
      </div>
    );
  }

  const { columns, y, ticks, decimals, average, zeroBuckets, peak, peakIndex, labels, innerW } = model;
  const inspected = active != null ? columns[active] ?? null : null;

  const readOf = (column: Column) =>
    column.zero
      ? (absenceLabel ?? 'nothing')
      : (column.point.hint ?? `${formatValue(column.point.value)} ${unitLabel === 'day' ? 'in that day' : `in that ${unitLabel}`}`);

  const pick = (clientX: number) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const within = ((clientX - box.left) / box.width) * W;
    const index = Math.floor((within / innerW) * columns.length);
    setActive(Math.max(0, Math.min(columns.length - 1, index)));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      setActive((i) => {
        const from = i ?? (delta > 0 ? -1 : columns.length);
        return Math.max(0, Math.min(columns.length - 1, from + delta));
      });
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(columns.length - 1);
    } else if (e.key === 'Escape') {
      setActive(null);
    }
  };

  // The shape in words: what a reader who cannot see the columns needs, and what
  // the readout says to a reader who can. A period total already printed in the
  // section header is not repeated here.
  const averageText = formatValue(Number.parseFloat(average.toFixed(2)));
  const summary =
    `${columns.length} ${unitLabel}s: highest ${formatValue(peak.value)} on ${peak.label}` +
    (zeroBuckets > 0 && absenceLabel ? `, ${absenceLabel} on ${zeroBuckets} of them` : '') +
    `. Average ${averageText} a ${unitLabel}.`;

  return (
    <div
      ref={boxRef}
      className="relative touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      role="img"
      aria-label={`${ariaLabel}. ${summary} Use left and right arrow keys to read each ${unitLabel}.`}
      aria-keyshortcuts="ArrowLeft ArrowRight Home End Escape"
      tabIndex={0}
      onPointerMove={(e) => pick(e.clientX)}
      onPointerLeave={() => setActive(null)}
      onKeyDown={onKeyDown}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" aria-hidden="true" focusable="false">
        {ticks.map((value) => (
          <g key={value}>
            <line
              x1={0}
              x2={innerW}
              y1={y(value)}
              y2={y(value)}
              className="stroke-border-subtle"
              strokeWidth={1}
              strokeDasharray="2 5"
            />
            <text x={innerW + 8} y={y(value) + 4} fontSize={11} className="tnum fill-text-muted">
              {axisText(value, decimals, axisPrefix)}
            </text>
          </g>
        ))}

        <line
          x1={0}
          x2={innerW}
          y1={y(average)}
          y2={y(average)}
          className="stroke-text-muted"
          strokeWidth={1}
          strokeDasharray="5 4"
          opacity={0.55}
        />
        <text x={2} y={y(average) - 5} fontSize={11} className="tnum fill-text-muted">
          avg {averageText}/{unitLabel}
        </text>

        {columns.map((c, i) =>
          c.zero ? (
            <line
              key={`zero-${c.point.label}-${i}`}
              x1={c.x}
              x2={c.x + c.w}
              y1={H - PAD_B - 1}
              y2={H - PAD_B - 1}
              className="stroke-border"
              strokeWidth={2}
            />
          ) : (
            <rect
              key={`${c.point.label}-${i}`}
              x={c.x}
              y={y(c.point.value)}
              width={c.w}
              height={Math.max(1, c.h)}
              className="fill-brand"
              /* Every bucket the same weight is a wall of identical bars: the
               * reader learns the range but not the story. With nothing being
               * inspected the best bucket carries full weight and the rest recede,
               * so the chart answers "which period was good" at a glance; while a
               * bucket is being inspected the inspected one leads instead. */
              opacity={
                active == null
                  ? i === peakIndex
                    ? 1
                    : 0.55
                  : i === active
                    ? 1
                    : 0.4
              }
            />
          ),
        )}

        {labels.map((label) => (
          <text
            key={label.text}
            x={Math.min(innerW, (label.index + 0.5) * (innerW / columns.length))}
            y={H - 8}
            fontSize={11}
            textAnchor={label.anchor === 'end' ? 'end' : label.anchor === 'start' ? 'start' : 'middle'}
            className="tnum fill-text-muted"
          >
            {label.text}
          </text>
        ))}

        {inspected ? (
          <line
            x1={inspected.x + inspected.w / 2}
            x2={inspected.x + inspected.w / 2}
            y1={PAD_T - 6}
            y2={H - PAD_B}
            className="stroke-border"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        ) : null}
      </svg>

      {inspected ? (
        <div
          className="pointer-events-none absolute top-0 z-elevated -translate-x-1/2 rounded-md border border-border bg-surface-elevated px-2.5 py-1.5"
          style={{ left: `${Math.min(85, Math.max(15, ((inspected.x + inspected.w / 2) / W) * 100))}%` }}
        >
          <p className="text-numeric-meta text-text-primary">{formatValue(inspected.point.value)}</p>
          <p className="text-meta text-text-muted">
            {inspected.point.label} · {readOf(inspected)}
          </p>
        </div>
      ) : null}

      <p role="status" aria-live="polite" className="sr-only">
        {inspected ? `${inspected.point.label}: ${formatValue(inspected.point.value)}, ${readOf(inspected)}` : ''}
      </p>
    </div>
  );
}
