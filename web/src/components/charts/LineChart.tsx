'use client';

/**
 * LineChart — a dense quantity over time, in the house chart grammar.
 *
 * The distinction that decides which chart a series gets: revenue, orders and
 * listings arrive as separate events, so they are columns (ColumnChart) and an
 * empty bucket is drawn as a fact. Views, likes and a price series are dense
 * quantities where the *shape* is the information, so they are a line. That is
 * the only reason this component exists alongside the column grammar, and it is
 * why both share one axis module and one reading mechanism.
 *
 * What this component had to acquire to be the same standard: a labelled amount
 * axis, because gridlines without numbers are decoration the reader cannot read a
 * value off; a plot that stops at the top *tick* rather than at the tallest
 * point, because a gridline that is the data itself makes the top of a chart
 * unreadable; the last value printed at the end of the line, which is how a
 * chart is understood at a glance without a pointer; and time labels drawn inside
 * the plot they describe, deduplicated by rendered text — the previous labels sat
 * in a row of HTML under the SVG and so lined up with the page, not with the
 * axis.
 */

import { useMemo, useRef, useState } from 'react';
import { axisText, niceTicks } from './axis';
import { ChartTooltip } from './ChartTooltip';

const W = 720;
const PAD_R = 58;
const PAD_B = 26;
const PAD_T = 14;

export interface LineChartPoint {
  /** X label — date, bucket name, whatever the caller renders. */
  label: string;
  value: number;
  /** Secondary line in the readout (e.g. "3 orders"). */
  hint?: string;
}

interface LineChartProps {
  points: LineChartPoint[];
  formatValue?: (v: number) => string;
  /** Prefix for axis numbers only: '£' for money, '' for counts. */
  axisPrefix?: string;
  /** What one bucket is, used in the spoken summary: "day", "week". */
  unitLabel?: string;
  /** Smoothed Catmull-Rom path (default) — set false for step-truthful data. */
  smooth?: boolean;
  /** Area fill under the line (default true). */
  filled?: boolean;
  height?: number;
  ariaLabel: string;
}

const defaultFormat = (v: number) => v.toLocaleString('en-GB');

/** Catmull-Rom → cubic Bézier; clamped tangents keep the curve truthful. */
function smoothPath(coords: { x: number; y: number }[]): string {
  if (coords.length < 2) return '';
  let d = `M${coords[0]!.x.toFixed(1)},${coords[0]!.y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)]!;
    const p1 = coords[i]!;
    const p2 = coords[i + 1]!;
    const p3 = coords[Math.min(coords.length - 1, i + 2)]!;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function straightPath(coords: { x: number; y: number }[]): string {
  return coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');
}

export function LineChart({
  points,
  formatValue = defaultFormat,
  axisPrefix = '',
  unitLabel = 'day',
  smooth = true,
  filled = true,
  height = 200,
  ariaLabel,
}: LineChartProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const gradId = useRef(`line-chart-fill-${Math.random().toString(36).slice(2, 8)}`).current;

  const H = height;
  const innerW = W - PAD_R;

  const model = useMemo(() => {
    if (points.length === 0) return null;
    const dataMax = Math.max(0, ...points.map((p) => p.value));
    const scale = niceTicks(0, Math.max(dataMax, 1), 4);
    const step = scale.ticks.length > 1 ? scale.ticks[1]! - scale.ticks[0]! : Math.max(dataMax, 1);
    const top = Math.max(scale.ticks[scale.ticks.length - 1] ?? 0, dataMax, 1);
    const axisTop = dataMax > top ? top + step : top;

    const span = Math.max(1, points.length - 1);
    const stepX = innerW / span;
    const y = (v: number) => PAD_T + (1 - v / axisTop) * (H - PAD_T - PAD_B);
    const coords = points.map((p, i) => ({ x: i * stepX, y: y(p.value), point: p }));
    const lineD = smooth ? smoothPath(coords) : straightPath(coords);
    const areaD = `${lineD} L${coords[coords.length - 1]!.x.toFixed(1)},${(H - PAD_B).toFixed(1)} L${coords[0]!.x.toFixed(1)},${(H - PAD_B).toFixed(1)} Z`;

    const peak = points.reduce((best, p) => (p.value > best.value ? p : best), points[0]!);
    const total = points.reduce((sum, p) => sum + p.value, 0);
    const average = total / points.length;

    const labels: { index: number; text: string; anchor: 'start' | 'middle' | 'end' }[] = [];
    const wanted = points.length <= 4 ? points.length : 4;
    for (let k = 0; k < wanted; k += 1) {
      const index = Math.round((k * (points.length - 1)) / Math.max(1, wanted - 1));
      const text = points[index]!.label;
      if (labels.some((l) => l.text === text)) continue;
      labels.push({ index, text, anchor: k === 0 ? 'start' : k === wanted - 1 ? 'end' : 'middle' });
    }

    return { coords, lineD, areaD, ticks: scale.ticks, decimals: scale.decimals, y, axisTop, peak, average, labels };
  }, [points, smooth, H, innerW]);

  if (!model) {
    return (
      <div className="flex h-32 items-center justify-center rounded-md border border-dashed border-border">
        <p className="text-meta text-text-muted">No data for this period</p>
      </div>
    );
  }

  const { coords, lineD, areaD, ticks, decimals, peak, average, labels } = model;
  const current = active != null ? coords[active] ?? null : null;
  const last = coords[coords.length - 1]!;

  // The shape in words, for a reader who cannot see the plot. A figure already
  // printed in the section header is not repeated here.
  const summary =
    `${points.length} ${unitLabel}s: highest ${formatValue(peak.value)} on ${peak.label}. ` +
    `Average ${formatValue(Number.parseFloat(average.toFixed(2)))} a ${unitLabel}.`;

  const pick = (clientX: number) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const within = ((clientX - box.left) / box.width) * W;
    const index = Math.round((within / innerW) * (points.length - 1));
    setActive(Math.max(0, Math.min(points.length - 1, index)));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      setActive((i) => {
        const from = i ?? (delta > 0 ? -1 : coords.length);
        return Math.max(0, Math.min(coords.length - 1, from + delta));
      });
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(coords.length - 1);
    } else if (e.key === 'Escape') {
      setActive(null);
    }
  };

  // The last value printed where the line ends: the number a reader wants from a
  // trend chart without reaching for a pointer. Kept inside the plot and never
  // colliding with the axis labels in the gutter to the right.
  const endLabel = current
    ? null
    : {
        x: Math.min(innerW - 8, last.x - 6),
        y: last.y > PAD_T + 16 ? last.y - 10 : last.y + 18,
      };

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
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity={0.16} />
            <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
          </linearGradient>
        </defs>

        {ticks.map((value) => (
          <g key={value}>
            <line
              x1={0}
              x2={innerW}
              y1={model.y(value)}
              y2={model.y(value)}
              className="stroke-border-subtle"
              strokeWidth={1}
              strokeDasharray="2 5"
            />
            <text x={innerW + 8} y={model.y(value) + 4} fontSize={11} className="tnum fill-text-muted">
              {axisText(value, decimals, axisPrefix)}
            </text>
          </g>
        ))}

        {filled ? <path d={areaD} fill={`url(#${gradId})`} className="text-brand" /> : null}
        <path
          d={lineD}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-brand"
        />

        {labels.map((label) => (
          <text
            key={label.text}
            x={Math.min(innerW, coords[label.index]!.x)}
            y={H - 8}
            fontSize={11}
            textAnchor={label.anchor === 'end' ? 'end' : label.anchor === 'start' ? 'start' : 'middle'}
            className="tnum fill-text-muted"
          >
            {label.text}
          </text>
        ))}

        {current ? (
          <g>
            <line
              x1={current.x}
              x2={current.x}
              y1={PAD_T}
              y2={H - PAD_B}
              className="stroke-border"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <circle cx={current.x} cy={current.y} r={3.5} className="fill-brand" />
          </g>
        ) : (
          <>
            <circle cx={last.x} cy={last.y} r={3} className="fill-brand" />
            {endLabel ? (
              <text
                x={endLabel.x}
                y={endLabel.y}
                fontSize={12}
                textAnchor="end"
                className="tnum fill-text-primary"
              >
                {formatValue(last.point.value)}
              </text>
            ) : null}
          </>
        )}
      </svg>

      {current ? (
        <ChartTooltip leftPct={(current.x / W) * 100}>
          <p className="tnum text-numeric-meta text-text-primary">{formatValue(current.point.value)}</p>
          <p className="text-meta text-text-muted">{current.point.label}</p>
          {current.point.hint ? <p className="text-meta text-text-muted">{current.point.hint}</p> : null}
        </ChartTooltip>
      ) : null}

      <p role="status" aria-live="polite" className="sr-only">
        {current
          ? `${current.point.label}: ${formatValue(current.point.value)}${current.point.hint ? `, ${current.point.hint}` : ''}`
          : ''}
      </p>
    </div>
  );
}
