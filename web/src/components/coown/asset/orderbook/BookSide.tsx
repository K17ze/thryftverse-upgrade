'use client';

import { useEffect, useRef, useState } from 'react';
import { MOTION, useReducedMotion } from '@/lib/motion';
import type { OrderBookLevel } from '@/lib/contracts/coown';
import { gbp } from '../../format';

/** Cumulative units from the best price outward — the fan scale. */
export function cumulative(levels: OrderBookLevel[]): number[] {
  const out: number[] = [];
  let cum = 0;
  for (const level of levels) {
    cum += level.units;
    out.push(cum);
  }
  return out;
}

interface LevelRowProps {
  level: OrderBookLevel;
  side: 'bid' | 'ask';
  /** Cumulative units at this level — the depth-bar fill. */
  cum: number;
  maxCum: number;
  /** Reduced-motion flag — hoisted to BookSide so twelve rows share one
   *  matchMedia subscription instead of carrying their own. */
  reduced: boolean;
  onSelect: (price: number, side: 'buy' | 'sell') => void;
  yourPrices?: readonly number[];
}

export function LevelRow({
  level,
  side,
  cum,
  maxCum,
  reduced,
  onSelect,
  yourPrices = [],
}: LevelRowProps) {
  const bid = side === 'bid';
  const isYours = yourPrices.some((price) => Math.round(price * 10_000) === Math.round(level.unitPriceGbp * 10_000));
  // Size-change flash: prevUnits is seeded from the first render, so the
  // initial snapshot never flashes — only a level whose size actually
  // moved on a streamed (or polled) update does. Instant on, slow fade.
  const prevUnits = useRef(level.units);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (prevUnits.current === level.units) return;
    prevUnits.current = level.units;
    if (reduced) return;
    setFlash(true);
    const hold = window.setTimeout(() => setFlash(false), MOTION.duration.normal);
    return () => window.clearTimeout(hold);
  }, [level.units, reduced]);

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(level.unitPriceGbp, bid ? 'sell' : 'buy')}
        aria-label={`${isYours ? 'Your ' : ''}${bid ? 'bid' : 'ask'} ${gbp(level.unitPriceGbp)}, ${level.units} units, ${cum} cumulative. Sets limit price`}
        className="pressable relative grid w-full grid-cols-[5.5rem_4.5rem_minmax(0,1fr)] items-center gap-3 px-1.5 py-2 text-left hover:bg-row"
      >
        <span
          aria-hidden="true"
          className={`absolute inset-y-0.5 ${bid ? 'left-0' : 'right-0'} ${
            bid ? 'bg-coown-up-subtle' : 'bg-coown-down-subtle'
          }`}
          style={{ width: `${Math.min(100, (cum / maxCum) * 100)}%` }}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 ${
            bid ? 'bg-coown-up/20' : 'bg-coown-down/20'
          } ${flash ? 'opacity-100' : 'opacity-0 transition-opacity'}`}
          style={
            flash
              ? undefined
              : { transitionDuration: `${MOTION.duration.slower}ms` }
          }
        />
        <span
          className={`relative text-body font-medium tnum ${
            bid ? 'text-coown-up' : 'text-coown-down'
          }`}
        >
          {gbp(level.unitPriceGbp)}{isYours ? <span className="ml-1 rounded bg-text-primary px-1 text-label text-surface">YOU</span> : null}
        </span>
        <span className="relative text-right text-body text-text-primary tnum">
          {level.units}
        </span>
        <span className="relative text-right text-body text-text-secondary tnum">
          {cum}
        </span>
      </button>
    </li>
  );
}

interface BookSideProps {
  side: 'bid' | 'ask';
  /** Display order — asks arrive reversed (worst→best, best at spread). */
  levels: OrderBookLevel[];
  /** Cumulative per displayed row, aligned with `levels`. */
  cums: number[];
  maxCum: number;
  onSelect: (price: number, side: 'buy' | 'sell') => void;
  yourPrices?: readonly number[];
}

export function BookSide({
  side,
  levels,
  cums,
  maxCum,
  onSelect,
  yourPrices = [],
}: BookSideProps) {
  const bid = side === 'bid';
  const reduced = useReducedMotion();
  return (
    <div>
      <p
        className={`px-1.5 pb-1 pt-2 text-label tracking-label ${
          bid ? 'text-coown-up' : 'text-coown-down'
        }`}
      >
        {bid ? 'Bids' : 'Asks'}
      </p>
      {levels.length === 0 ? (
        <p className="px-1.5 py-3 text-meta text-text-muted">
          No {bid ? 'bids' : 'asks'} on the book
        </p>
      ) : (
        <ul>
          {levels.map((level, i) => (
            <LevelRow
              key={`${side}-${level.unitPriceGbp}`}
              level={level}
              side={side}
              cum={cums[i] ?? level.units}
              maxCum={maxCum}
              reduced={reduced}
              onSelect={onSelect}
              yourPrices={yourPrices}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
