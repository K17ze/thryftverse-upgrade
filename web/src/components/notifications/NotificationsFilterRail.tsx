'use client';

/**
 * NotificationsFilterRail — the lg+ left facet rail for the feed. Carries
 * the COMPLETE filter vocabulary (NOTIFICATION_OVERFLOW_FILTERS — the
 * same set the overflow sheet lists) as a vertical tablist, so the
 * desktop surface never hides Items / Reviews / Prices / Auctions
 * behind a funnel button.
 *
 * Semantics mirror ui/Tabs state mode: role="tablist" (vertical
 * orientation), role="tab" rows, aria-selected on the active filter,
 * roving tabindex with automatic activation — arrows + Home/End move
 * selection AND focus. The selection indicator is the same 2px-ink
 * grammar as the horizontal rail, rotated to a leading edge bar.
 * Counts stay honest — the caller's per-filter derivation, rendered
 * only when real.
 *
 * The rail is display:none below lg, where the horizontal Tabs +
 * overflow sheet own filtering; exactly one tablist is exposed per
 * breakpoint. Its tab ids feed the panel's aria-labelledby — naming
 * from a hidden element is legal accName, so the reference resolves
 * at every viewport.
 */

import { useRef } from 'react';
import { tabId } from '@/components/ui/Tabs';
import type { NotificationFilter } from './viewModel';

interface NotificationsFilterRailProps {
  filters: readonly { key: NotificationFilter; label: string }[];
  active: NotificationFilter;
  /** Honest per-filter counts (dataset derivation / server totals). */
  counts: Record<NotificationFilter, number>;
  onSelect: (filter: NotificationFilter) => void;
  /** Tab id base — the feed panel's aria-labelledby resolves to
   *  tabId(idBase, active). */
  idBase: string;
  /** The shared panel id — set as aria-controls on the active tab only
   *  (the same grammar ui/Tabs uses: inactive controls dangle). */
  panelId: string;
}

export function NotificationsFilterRail({
  filters,
  active,
  counts,
  onSelect,
  idBase,
  panelId,
}: NotificationsFilterRailProps) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const activeIndex = Math.max(
    filters.findIndex((f) => f.key === active),
    0,
  );

  // Roving tabindex, vertical orientation: all four arrows navigate
  // (APG lets either axis drive a single-orientation list), Home/End
  // jump to the edges. Activation is automatic — moving IS selecting.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const current = filters.findIndex((f) => f.key === active);
    let next = -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      next = (current + 1) % filters.length;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      next = current <= 0 ? filters.length - 1 : current - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = filters.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    const filter = filters[next];
    if (!filter) return;
    onSelect(filter.key);
    railRef.current
      ?.querySelectorAll<HTMLElement>('[role="tab"]')
      [next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Filter notifications"
      aria-orientation="vertical"
      className="hidden lg:sticky lg:top-24 lg:block lg:self-start"
      onKeyDown={onKeyDown}
      ref={railRef}
    >
      {filters.map((f, i) => {
        const isActive = f.key === active;
        const count = counts[f.key] ?? 0;
        return (
          <button
            key={f.key}
            type="button"
            role="tab"
            id={tabId(idBase, f.key)}
            aria-selected={isActive}
            aria-controls={isActive ? panelId : undefined}
            tabIndex={i === activeIndex ? 0 : -1}
            onClick={() => onSelect(f.key)}
            className={`pressable relative flex w-full items-baseline gap-2 py-3 pl-4 pr-1 text-left text-body-emphasis ${
              isActive
                ? 'text-text-primary'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {isActive ? (
              <span
                aria-hidden
                className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-text-primary"
              />
            ) : null}
            {f.label}
            {count > 0 ? (
              <span className="tnum ml-auto text-meta text-text-muted">
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
