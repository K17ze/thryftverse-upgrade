'use client';

/**
 * PriceChart — area/line price history with pointer crosshair.
 * Deterministic SVG from the data. The chart is focusable and the same
 * crosshair is keyboard-driven (arrows step through candles, Home/End
 * jump, Escape clears); the inspected point is announced through a live
 * region so pointer and keyboard readers get identical information.
 * A dashed marker at the current unit price anchors the line's end
 * (Polymarket grammar: one clean line, one honest "now" point).
 *
 * Axes, and why they are computed (2026-10-12). A price chart of a market
 * whose whole spread is £1.09 was printing £140 · £141 · £141 · £142 · £143 —
 * five gridlines cut straight out of the range, rounded to the pound, so the
 * same label appeared twice and a £142.50 mark read as £143. A chart with a
 * repeated label and a rounded one is read as decoration, not measurement.
 * The scale now picks a 1–2–5 step that fits the range, prints each label at
 * the precision that step actually needs, and never repeats a label. The time
 * axis is drawn from the candles' own timestamps, because a chart with a 1D /
 * 1W / 1M / All switch and no time labels asks the reader to take the span on
 * faith.
 */

import { useRef, useState } from 'react';
import { axisText, niceTicks } from './axis';
import type { CandlePoint } from '@/lib/contracts/coown';

const W = 800;
const H = 260;
const PAD_R = 56;
const PAD_B = 24;
const PAD_T = 8;

/** Time labels come from the window's actual span: a day of candles is a
 *  clock, anything longer is a date. `CandlePoint.t` is Unix ms. */
function timeText(t: number, intraday: boolean): string {
  const date = new Date(t);
  return intraday
    ? date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function PriceChart({
  data,
  ariaLabel,
  windowLabel,
  currentPrice,
}: {
  data: CandlePoint[];
  ariaLabel: string;
  windowLabel?: string;
  /** The asset's live unit price — dashed marker + end dot when in range. */
  currentPrice?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length < 2) {
    // Same empty grammar as LineChart/BarChart — a hairline dashed frame
    // with a quiet label, never a grey slab.
    return (
      <div className="flex h-65 items-center justify-center rounded-md border border-dashed border-border">
        <p className="text-meta text-text-muted">No price history</p>
      </div>
    );
  }

  const min = Math.min(...data.map((d) => d.l));
  const max = Math.max(...data.map((d) => d.h));
  const x = (i: number) => (i / (data.length - 1)) * (W - PAD_R);
  const y = (v: number) => H - PAD_B - ((v - min) / (max - min || 1)) * (H - PAD_B - PAD_T) - PAD_T;
  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.c).toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1).toFixed(1)},${H - PAD_B} L0,${H - PAD_B} Z`;
  const up = data[data.length - 1]!.c >= data[0]!.o;
  const stroke = up ? 'var(--coown-up)' : 'var(--coown-down)';
  const active = hoverIdx != null ? (data[hoverIdx] ?? null) : null;

  const { ticks, decimals } = niceTicks(min, max, 3);
  const axis = (v: number) => axisText(v, decimals, '£');
  const spanMs = data[data.length - 1]!.t - data[0]!.t;
  const intraday = spanMs < 36 * 60 * 60 * 1000;

  const markerY =
    currentPrice != null && currentPrice >= min && currentPrice <= max
      ? y(currentPrice)
      : null;
  const markerText = currentPrice != null ? axisText(currentPrice, 2, '£') : '';
  const lastX = x(data.length - 1);
  const lastY = y(data[data.length - 1]!.c);

  // The "now" marker is the one label that must not be rounded to the axis
  // step, and it must not print the same text as the gridline it sits on.
  const priceLabels = new Set(ticks.map(axis));
  const markerOwnsLabel = markerY != null && !priceLabels.has(markerText);

  // Time labels: the window's edges plus two inside points, deduplicated by
  // rendered text so a repeated label never appears twice.
  const timeLabels: { index: number; text: string; anchor: 'start' | 'middle' | 'end' }[] = [];
  const wanted = data.length <= 4 ? data.length : 4;
  for (let k = 0; k < wanted; k += 1) {
    const index = Math.round((k * (data.length - 1)) / (wanted - 1));
    const text = timeText(data[index]!.t, intraday);
    if (timeLabels.some((l) => l.text === text)) continue;
    timeLabels.push({
      index,
      text,
      anchor: k === 0 ? 'start' : k === wanted - 1 ? 'end' : 'middle',
    });
  }

  const onMove = (e: React.PointerEvent) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const idx = Math.round((px / (W - PAD_R)) * (data.length - 1));
    setHoverIdx(Math.max(0, Math.min(data.length - 1, idx)));
  };

  // Keyboard crosshair — arrows step one candle, Home/End jump to the
  // window's edges, Escape clears. Same inspected point the pointer sets.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      setHoverIdx((i) => {
        const from = i ?? (delta > 0 ? -1 : data.length);
        return Math.max(0, Math.min(data.length - 1, from + delta));
      });
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHoverIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setHoverIdx(data.length - 1);
    } else if (e.key === 'Escape') {
      setHoverIdx(null);
    }
  };

  const readoutTime = (t: number) =>
    new Date(t).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      ...(intraday ? { hour: '2-digit', minute: '2-digit' } : {}),
    });

  return (
    <div
      ref={ref}
      className="relative touch-none rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      role="img"
      aria-label={`${ariaLabel}. Use left and right arrow keys to inspect each price point.`}
      aria-keyshortcuts="ArrowLeft ArrowRight Home End Escape"
      tabIndex={0}
      onPointerMove={onMove}
      onPointerLeave={() => setHoverIdx(null)}
      onKeyDown={onKeyDown}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: H }} aria-hidden="true" focusable="false">
        {ticks.map((value) => (
          <g key={value}>
            <line
              x1={0}
              x2={W - PAD_R}
              y1={y(value)}
              y2={y(value)}
              stroke="var(--border-subtle)"
              strokeWidth={1}
              strokeDasharray="2 5"
            />
            <text x={W - PAD_R + 8} y={y(value) + 4} fontSize={11} fill="var(--text-muted)" className="tnum">
              {axis(value)}
            </text>
          </g>
        ))}
        {timeLabels.map((label) => (
          <text
            key={label.text}
            x={x(label.index)}
            y={H - 7}
            fontSize={11}
            textAnchor={label.anchor}
            fill="var(--text-muted)"
            className="tnum"
          >
            {label.text}
          </text>
        ))}
        <path d={area} fill={stroke} fillOpacity={0.07} />
        <path d={line} fill="none" stroke={stroke} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
        {markerY != null ? (
          <g>
            <line
              x1={0}
              x2={W - PAD_R}
              y1={markerY}
              y2={markerY}
              stroke="var(--text-muted)"
              strokeWidth={1}
              strokeDasharray="4 4"
              opacity={0.6}
            />
            {markerOwnsLabel ? (
              <text
                x={W - PAD_R + 8}
                y={markerY - 6}
                fontSize={11}
                fontWeight={600}
                fill={stroke}
                className="tnum"
              >
                {markerText}
              </text>
            ) : null}
          </g>
        ) : null}
        {/* Current point — the "now" marker on the line's end. */}
        <circle cx={lastX} cy={lastY} r={3.5} fill={stroke} stroke="var(--surface)" strokeWidth={1.5} />
        {active ? (
          <g>
            <line
              x1={x(hoverIdx!)}
              x2={x(hoverIdx!)}
              y1={0}
              y2={H - PAD_B}
              stroke="var(--border)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <circle cx={x(hoverIdx!)} cy={y(active.c)} r={3.5} fill={stroke} />
          </g>
        ) : null}
      </svg>
      {active ? (
        <div
          className="pointer-events-none absolute top-2 rounded-md border border-border bg-surface-elevated px-2.5 py-1.5 text-meta text-text-primary"
          style={{ left: `min(calc(100% - 170px), ${(x(hoverIdx!) / W) * 100}%)` }}
        >
          <span className="tnum font-semibold">{axisText(active.c, 2, '£')}</span>
          <span className="tnum ml-2 text-text-muted">{readoutTime(active.t)}</span>
        </div>
      ) : null}
      {windowLabel ? <span className="absolute right-14 top-1 text-meta text-text-muted">{windowLabel}</span> : null}
      {/* Screen-reader twin of the floating tooltip — announces the same
          point a sighted pointer user would see. */}
      <span role="status" aria-live="polite" className="sr-only">
        {active ? `${axisText(active.c, 2, '£')} on ${readoutTime(active.t)}` : ''}
      </span>
    </div>
  );
}
