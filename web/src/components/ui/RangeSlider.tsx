'use client';

/**
 * RangeSlider — the reusable dual-thumb slider primitive (eBay SRP price
 * grammar, web counterpart of the native MakeOfferSheet slider). Two
 * overlaid native range inputs: the thumbs are the only pointer-
 * interactive surface (44×44 hit boxes over 18px drawn discs — styled
 * in globals.css `.range-slider`), both stay in tab order, and native
 * slider semantics carry role/aria-value* for free.
 *
 * min ≤ max is enforced by the control itself: each thumb's valid range
 * is clamped by its counterpart's live value (low input's max IS the
 * high value, high input's min IS the low value), so pointer, keyboard
 * and AT gestures all obey it — and each thumb's aria-valuemin/max
 * readout stays truthful about where it can go.
 *
 * Commit grammar: `onChange` fires per movement (1:1 drag tracking,
 * live readouts) while `onCommit` fires once per completed gesture —
 * pointer release, nav-key release, or blur — so callers write URL/query
 * state at gesture end instead of per input event. Controlled: the
 * caller feeds `onChange` back into `valueMin`/`valueMax`.
 *
 * Keyboard: arrows step by `step`, PageUp/PageDown step a tenth of the
 * domain (≥ `step`), Home/End jump to that thumb's bounds. No motion
 * beyond direct tracking — reduced-motion needs nothing to collapse.
 */

import { useCallback, useRef, useState } from 'react';

export interface RangeSliderProps {
  /** Domain edges — the values the thumbs can reach, inclusive. */
  min: number;
  max: number;
  step?: number;
  /** Current thumb positions — clamped into [min, max] and to each other. */
  valueMin: number;
  valueMax: number;
  /** Accessible name of the lower thumb, e.g. "Minimum price". */
  minThumbLabel: string;
  /** Accessible name of the upper thumb, e.g. "Maximum price". */
  maxThumbLabel: string;
  /** Renders each thumb's aria-valuetext (e.g. "£40"). */
  formatValue?: (value: number) => string;
  /**
   * Price-distribution bars drawn inside the rail behind the track
   * (W29-B) — real bucket counts over the slider domain from
   * /search/price-histogram, in the same units as `min`/`max`. Purely
   * decorative (aria-hidden, pointer-events: none): the thumbs'
   * semantics never change. Absent or empty → the plain slider, exactly
   * as before.
   */
  histogram?: ReadonlyArray<{ start: number; end: number; count: number }>;
  /** Live movement — every drag frame and key repeat. */
  onChange?: (min: number, max: number) => void;
  /** Gesture end — at most one call per interaction that moved a thumb. */
  onCommit?: (min: number, max: number) => void;
  disabled?: boolean;
  className?: string;
}

const NAV_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function RangeSlider({
  min,
  max,
  step = 1,
  valueMin,
  valueMax,
  minThumbLabel,
  maxThumbLabel,
  formatValue,
  histogram,
  onChange,
  onCommit,
  disabled,
  className = '',
}: RangeSliderProps) {
  const lo = clamp(valueMin, min, Math.min(max, valueMax));
  const hi = clamp(valueMax, lo, max);

  // The thumb the pointer currently holds stays on top; otherwise, when
  // the thumbs coincide, the one with room to move wins — the grab always
  // produces a visible change.
  const [active, setActive] = useState<'low' | 'high' | null>(null);
  const lowOnTop =
    active === 'low' ? true : active === 'high' ? false : lo - min >= max - hi;

  // `dirty` marks a gesture that actually moved a thumb — pointer taps
  // and focus passes never mint a commit. `pending` holds the latest
  // emitted pair so a commit still lands the newest values even when the
  // parent hasn't pushed them back through the value props yet.
  const dirty = useRef(false);
  const pending = useRef<[number, number] | null>(null);

  const emit = useCallback(
    (nextLo: number, nextHi: number) => {
      dirty.current = true;
      pending.current = [nextLo, nextHi];
      onChange?.(nextLo, nextHi);
    },
    [onChange],
  );

  const commit = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    const [cLo, cHi] = pending.current ?? [lo, hi];
    pending.current = null;
    onCommit?.(cLo, cHi);
  }, [onCommit, lo, hi]);

  // PageUp/PageDown move a tenth of the domain — the "large step" eBay
  // and native sliders share; browsers disagree on the built-in jump so
  // it is handled explicitly.
  const pageStep = Math.max(step, Math.round((max - min) / 10));
  const handleKeyDown =
    (which: 'low' | 'high') => (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
      e.preventDefault();
      const dir = e.key === 'PageUp' ? 1 : -1;
      const curLo = pending.current?.[0] ?? lo;
      const curHi = pending.current?.[1] ?? hi;
      if (which === 'low') {
        emit(clamp(curLo + dir * pageStep, min, curHi), curHi);
      } else {
        emit(curLo, clamp(curHi + dir * pageStep, curLo, max));
      }
    };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (NAV_KEYS.has(e.key)) commit();
  };

  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  const loPct = pct(lo);
  const hiPct = pct(hi);

  // Bar heights normalise to the tallest bucket — a zero-count bucket
  // draws nothing (a gap in the distribution is what the histogram is
  // for), and a nonzero bucket keeps a visible sliver floor so sparse
  // tails don't vanish.
  const maxBucketCount = histogram
    ? Math.max(1, ...histogram.map((b) => b.count))
    : 1;

  const sharedInput = {
    type: 'range' as const,
    step,
    disabled,
    onKeyUp: handleKeyUp,
    onBlur: commit,
  };

  return (
    // LTR-pinned: the fill math is left-anchored, so the strip keeps a
    // consistent left=low / right=high geometry under RTL locales too.
    <div
      dir="ltr"
      className={`range-slider ${className}`}
      data-disabled={disabled || undefined}
    >
      {/* Distribution bars — thin bars rising above the track inside the
          rail (eBay histogram grammar): 1px gaps, muted tone, and the
          buckets overlapping the live selection read darker. Rendered
          before the track so it stays behind it; pointer-events: none —
          the thumbs' hit boxes are the only interactive surface. */}
      {histogram && histogram.length > 0 ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-[calc(50%+3px)] flex h-5 items-end gap-px"
        >
          {histogram.map((b, i) => {
            const emphasised = b.end >= lo && b.start <= hi;
            return (
              <div
                key={`${b.start}-${b.end}-${i}`}
                className={`min-w-0 flex-1 bg-text-muted ${
                  emphasised ? 'opacity-60' : 'opacity-25'
                }`}
                style={{
                  height: `${b.count > 0 ? Math.max(15, (b.count / maxBucketCount) * 100) : 0}%`,
                }}
              />
            );
          })}
        </div>
      ) : null}
      {/* Track + selected-range fill — drawn beneath the transparent
          inputs; the thumbs' hit boxes ride the strip above. */}
      <div
        aria-hidden
        className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-surface-alt"
      />
      <div
        aria-hidden
        className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-brand"
        style={{ left: `${loPct}%`, width: `${Math.max(0, hiPct - loPct)}%` }}
      />
      <input
        {...sharedInput}
        // Explicit role — input[type=range] implies it; declaring it lets
        // jsx-a11y validate aria-valuetext against the slider role.
        role="slider"
        aria-label={minThumbLabel}
        aria-valuenow={lo}
        aria-valuetext={formatValue ? formatValue(lo) : undefined}
        min={min}
        max={hi}
        value={lo}
        style={{ zIndex: lowOnTop ? 2 : 1 }}
        onChange={(e) =>
          emit(clamp(Number(e.target.value), min, pending.current?.[1] ?? hi), pending.current?.[1] ?? hi)
        }
        onKeyDown={handleKeyDown('low')}
        onPointerDown={() => setActive('low')}
        onPointerUp={() => {
          setActive(null);
          commit();
        }}
        onPointerCancel={() => {
          setActive(null);
          commit();
        }}
      />
      <input
        {...sharedInput}
        role="slider"
        aria-label={maxThumbLabel}
        aria-valuenow={hi}
        aria-valuetext={formatValue ? formatValue(hi) : undefined}
        min={lo}
        max={max}
        value={hi}
        style={{ zIndex: lowOnTop ? 1 : 2 }}
        onChange={(e) =>
          emit(pending.current?.[0] ?? lo, clamp(Number(e.target.value), pending.current?.[0] ?? lo, max))
        }
        onKeyDown={handleKeyDown('high')}
        onPointerDown={() => setActive('high')}
        onPointerUp={() => {
          setActive(null);
          commit();
        }}
        onPointerCancel={() => {
          setActive(null);
          commit();
        }}
      />
    </div>
  );
}
