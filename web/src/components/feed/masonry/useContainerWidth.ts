'use client';

import { useEffect, useState, type RefCallback } from 'react';
import { readRowGapPx, RESIZE_DEBOUNCE_MS } from './MasonryTypes';

/**
 * useContainerWidth — the band's container metrics: content width, the
 * resolved `--density-row-gap`, and content height (the height feeds the
 * band's scrollbar ratchet).
 *
 * Resize discipline (Gestalt Masonry parity, RESIZE_DEBOUNCE = 300):
 * the first observation commits immediately so the mount layout is correct
 * before first paint; every later observation is debounced for 300ms and
 * committed on the next animation frame — a window resize re-layouts the
 * band once, not once per observer tick, and the commit never lands
 * mid-frame.
 */
export function useContainerWidth(): [
  RefCallback<HTMLDivElement>,
  number,
  number,
  number,
] {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState({ width: 0, rowGapPx: 8, height: 0 });
  useEffect(() => {
    const el = element;
    if (!el) return;
    let timer: number | undefined;
    let raf = 0;
    let first = true;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const width = entry.contentRect.width;
      const height = entry.contentRect.height;
      if (first) {
        first = false;
        setMetrics({ width, rowGapPx: readRowGapPx(el), height });
        return;
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        raf = requestAnimationFrame(() => {
          setMetrics({ width, rowGapPx: readRowGapPx(el), height });
        });
      }, RESIZE_DEBOUNCE_MS);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [element]);
  return [setElement, metrics.width, metrics.rowGapPx, metrics.height];
}
