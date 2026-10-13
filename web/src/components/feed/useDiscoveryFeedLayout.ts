'use client';

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { useContainerWidth } from '@/components/feed/masonry/useContainerWidth';
import { heightIsDeterministic, metaReservePx, MASONRY_ROW_PX, TILE_INFO_ESTIMATE_PX, unitRatio } from '@/components/feed/masonry/MasonryTypes';
import { planDiscoveryFeedCuts } from './discoveryFeedLayout';
import { useDiscoveryFocus } from './useDiscoveryFocus';

const geometryKey = (unit: DiscoveryFeedUnit) =>
  JSON.stringify([unit.id, unit.span ?? 1, unitRatio(unit)]);

interface LayoutOptions {
  preserveShortTailBreak?: boolean;
  dense?: boolean;
}

export function useDiscoveryFeedLayout<T extends { after: number }>(
  units: DiscoveryFeedUnit[], columns: number, descriptors: readonly T[],
  options: LayoutOptions = {},
) {
  const preserveShortTailBreak = options.preserveShortTailBreak ?? false;
  const dense = options.dense ?? columns >= 4;
  const [measureRef, feedWidth, rowGapPx] = useContainerWidth();
  const focusRef = useDiscoveryFocus();
  const ref = useCallback((element: HTMLDivElement | null) => {
    measureRef(element);
    focusRef(element);
  }, [measureRef, focusRef]);
  // Discovery's outer and band gutters together occupy 24px on each desktop
  // edge. The existing compact cadence is independent of this estimate.
  const wallWidth = Math.max(1, (feedWidth || 1280) - 48);
  const layoutKey = `${columns}:${Math.round(wallWidth)}:${rowGapPx}:${dense}`;
  const previousPlan = useRef<{ key: string; ids: string[]; cuts: number[] } | null>(null);
  const bands = useMemo(() => {
    const previous = previousPlan.current;
    const appendOnly = previous?.key === layoutKey && previous.ids.length <= units.length &&
      previous.ids.every((id, index) => geometryKey(units[index]) === id);
    const columnWidth = (wallWidth - (columns - 1) * rowGapPx) / columns;
    const cuts = planDiscoveryFeedCuts(units, descriptors.map(band => band.after), columns,
      (unit, span) => {
        const width = columnWidth * span + rowGapPx * (span - 1);
        const caption = heightIsDeterministic(unit) ? metaReservePx(unit) : TILE_INFO_ESTIMATE_PX;
        return (width / unitRatio(unit) + caption + rowGapPx) / MASONRY_ROW_PX;
      }, appendOnly ? previous.cuts : [], dense,
    );
    return descriptors.map((band, index) => ({ ...band, after: cuts[index] }));
  }, [units, descriptors, columns, wallWidth, rowGapPx, layoutKey, dense]);
  useLayoutEffect(() => {
    previousPlan.current = {
      key: layoutKey,
      ids: units.map(geometryKey),
      // The lead/story break at a short populated tail is visible too;
      // appending must not move it just because more candidates arrived.
      cuts: preserveShortTailBreak && units.length > 0 && bands.length > 0
        ? [Math.min(bands[0].after, units.length), ...bands.slice(1).filter(band => units.length > band.after).map(band => band.after)]
        : bands.filter(band => units.length > band.after).map(band => band.after),
    };
  }, [units, bands, layoutKey, preserveShortTailBreak]);
  return { ref, bands };
}
