import React, { useRef } from 'react';
import { CollapsibleChrome } from '@/components/layout/CollapsibleChrome';
import { IconButton } from '@/components/ui/IconButton';
import {
  onRovingKeyDown,
  rovingTabIndex,
} from '@/components/ui/rovingTabindex';
import { tabId, tabPanelId } from '@/components/ui/Tabs';
import { scrollToFeedTop } from '@/components/home/NewDropsPill';
import type { HomeSignal } from '@/components/home/homeSignals';

export type FeedMode = 'foryou' | 'following';

const MODE_TABS: { key: FeedMode; label: string }[] = [
  { key: 'foryou', label: 'For you' },
  { key: 'following', label: 'Following' },
];

/**
 * HomeControlBar — the one composed feed toolbar. Same grammar on every
 * viewport, one DOM tablist: the mode control reads as the underline tab
 * pair at every width (mobile parity carried to desktop) — no duplicate
 * nodes, so the tab↔tabpanel pairing, roving tabindex and
 * automatic-activation keymap stay single-sourced (mirrors ui/Tabs
 * semantics exactly).
 *
 * Rows: below lg the bar wraps — row one is mode tabs + refresh, row
 * two the full-width signal rail (a 320px row can't carry tabs, a
 * clipped one-word rail and refresh together). At lg+ it is the single
 * toolbar: tabs, hairline tick, signal rail, docked "N new drops"
 * (the floating NewDropsPill carries it below lg), refresh.
 *
 * Density: below lg the bar keeps its roomier app-shell rhythm; at lg+
 * it compresses to a compact toolbar — the mode tabs keep their 44px
 * underline targets, while the 44px refresh target negative-margins
 * into the bar's own padding instead of driving its height.
 */
export function HomeControlBar({
  mode,
  onSelectMode,
  followingCount,
  signalChips,
  activeSignal,
  onSelectSignal,
  onRefresh,
  isRefreshing,
  newDrops,
  onDismissNewDrops,
  idBase,
}: {
  mode: FeedMode;
  onSelectMode: (mode: FeedMode) => void;
  followingCount?: number;
  signalChips: HomeSignal[];
  activeSignal: HomeSignal;
  onSelectSignal: (signal: HomeSignal) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  /** Drops landed while down-feed — docked inline at lg+. */
  newDrops: number;
  /** Clears the drop counter; the bar performs the scroll itself. */
  onDismissNewDrops: () => void;
  /** Tab↔tabpanel pairing base — the caller's useId() (see ui/Tabs). */
  idBase?: string;
}) {
  // Roving group: the single tab stop is the active signal's item, or
  // the first item when no signal matches.
  const chipFocusIndex = Math.max(
    signalChips.findIndex((c) => c.key === activeSignal.key),
    0,
  );
  // When no tab matches `mode`, the first tab keeps the rail
  // keyboard-reachable (ui/Tabs parity).
  const modeFocusIndex = Math.max(
    MODE_TABS.findIndex((t) => t.key === mode),
    0,
  );
  const modeRailRef = useRef<HTMLDivElement | null>(null);

  // Automatic activation — arrows move selection AND focus, Home/End
  // jump to the edges. Identical keymap to ui/Tabs' state mode.
  const onModeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const current = MODE_TABS.findIndex((t) => t.key === mode);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      next = (current + 1) % MODE_TABS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      next = current <= 0 ? MODE_TABS.length - 1 : current - 1;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = MODE_TABS.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    const tab = MODE_TABS[next];
    if (!tab) return;
    onSelectMode(tab.key);
    modeRailRef.current
      ?.querySelectorAll<HTMLElement>('[role="tab"]')
      [next]?.focus();
  };

  return (
    // Pinned under the masthead; retreats on committed scroll-down and
    // returns on scroll-up (shared chrome grammar — CollapsibleChrome).
    <CollapsibleChrome className="sticky top-14 z-elevated flex flex-wrap items-center gap-x-3 border-b border-border-subtle bg-background px-4 py-2 sm:px-6 md:top-18 lg:flex-nowrap lg:gap-4 lg:py-0">
      {/* Feed mode — one tablist, one skin: the underline pair at every
          width (the page's tab grammar, carried to desktop). */}
      <div
        role="tablist"
        aria-label="Feed mode"
        onKeyDown={onModeKeyDown}
        ref={modeRailRef}
        className="no-scrollbar flex shrink-0 overflow-x-auto lg:overflow-visible"
      >
        {MODE_TABS.map((t, i) => {
          const isActive = t.key === mode;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={idBase ? tabId(idBase, t.key) : undefined}
              aria-selected={isActive}
              // Only the active tab's panel exists — aria-controls on the
              // inactive tab would dangle at an unmounted id.
              aria-controls={
                idBase && isActive ? tabPanelId(idBase, t.key) : undefined
              }
              tabIndex={i === modeFocusIndex ? 0 : -1}
              onClick={() => onSelectMode(t.key)}
              className={`pressable relative flex min-h-11 items-baseline gap-1.5 whitespace-nowrap px-3 py-3 text-body lg:h-11 lg:items-center lg:py-0 ${
                isActive
                  ? 'text-text-primary'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {t.label}
              {t.key === 'following' &&
              typeof followingCount === 'number' &&
              followingCount > 0 ? (
                <span className="tnum text-meta text-text-muted">
                  {followingCount}
                </span>
              ) : null}
              {isActive ? (
                <span
                  aria-hidden
                  className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-text-primary"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Tick between mode and signals — desktop toolbar grammar. */}
      <span
        aria-hidden
        className="hidden h-5 w-px shrink-0 bg-border-subtle lg:block"
      />

      <span className="ml-auto lg:hidden">
        <IconButton
          name="refresh"
          aria-label="Refresh feed"
          onClick={onRefresh}
          disabled={isRefreshing}
          className={isRefreshing ? 'motion-safe:animate-spin' : ''}
        />
      </span>

      {/* Signal rail — flat text scroller (eBay/Depop grammar): quiet
          secondary labels, the active signal shifts to primary +
          semibold. One tab stop (the active signal, or the first
          item); arrows/Home/End walk the row, Enter/Space selects.
          The ::after bleed keeps ≥40px press height with no chrome. */}
      <div
        role="group"
        aria-label="Filter your feed"
        onKeyDown={onRovingKeyDown}
        className="no-scrollbar -mx-1 order-last flex min-w-0 w-full basis-full gap-4 overflow-x-auto px-1 lg:order-none lg:w-auto lg:basis-0 lg:grow"
      >
        {signalChips.map((s, i) => (
          <button
            key={s.key}
            type="button"
            data-roving-item
            tabIndex={rovingTabIndex(i, chipFocusIndex)}
            aria-pressed={activeSignal.key === s.key}
            onClick={() => onSelectSignal(s)}
            className={`pressable relative shrink-0 whitespace-nowrap py-2.5 text-body font-medium after:absolute after:-inset-y-1 after:content-[""] lg:py-1.5 ${
              activeSignal.key === s.key
                ? 'font-semibold text-text-primary'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* New drops — docked in the bar at lg+ so the count never floats
          over the canvas; below lg the floating NewDropsPill carries it.
          Same contract as the pill: dismiss + scroll to the feed head. */}
      {newDrops > 0 ? (
        <button
          type="button"
          onClick={() => {
            onDismissNewDrops();
            scrollToFeedTop();
          }}
          className="pressable hidden min-h-11 shrink-0 items-center border-l border-border-subtle pl-4 text-caption font-semibold text-text-primary lg:inline-flex"
        >
          {newDrops} new {newDrops === 1 ? 'drop' : 'drops'}
        </button>
      ) : null}

      <span className="hidden lg:block">
        <IconButton
          name="refresh"
          aria-label="Refresh feed"
          onClick={onRefresh}
          disabled={isRefreshing}
          className={isRefreshing ? 'motion-safe:animate-spin' : ''}
        />
      </span>
    </CollapsibleChrome>
  );
}
