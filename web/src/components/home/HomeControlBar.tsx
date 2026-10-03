import React from 'react';
import { Tabs } from '@/components/ui/Tabs';
import { Chip } from '@/components/ui/Chip';
import { IconButton } from '@/components/ui/IconButton';
import {
  onRovingKeyDown,
  rovingTabIndex,
} from '@/components/ui/rovingTabindex';
import type { HomeSignal } from '@/components/home/homeSignals';

export type FeedMode = 'foryou' | 'following';

export function HomeControlBar({
  mode,
  onSelectMode,
  followingCount,
  signalChips,
  activeSignal,
  onSelectSignal,
  onRefresh,
  isRefreshing,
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
  /** Tab↔tabpanel pairing base — the caller's useId() (see ui/Tabs). */
  idBase?: string;
}) {
  // Roving group: the single tab stop is the active signal's chip, or
  // the first chip when no signal matches.
  const chipFocusIndex = Math.max(
    signalChips.findIndex((c) => c.key === activeSignal.key),
    0,
  );
  return (
    <div className="sticky top-14 z-elevated flex items-center gap-3 border-b border-border-subtle bg-background px-4 py-2 sm:px-6 md:top-16">
      <Tabs
        tabs={[
          { key: 'foryou', label: 'For you' },
          { key: 'following', label: 'Following', count: followingCount },
        ]}
        active={mode}
        onChange={onSelectMode}
        ariaLabel="Feed mode"
        idBase={idBase}
        hairline={false}
        className="shrink-0"
      />
      {/* Signal chips — one tab stop (the active signal, or the first
          chip); arrows/Home/End walk the row, Enter/Space selects. */}
      <div
        role="group"
        aria-label="Filter your feed"
        onKeyDown={onRovingKeyDown}
        className="no-scrollbar -mx-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-1"
      >
        {signalChips.map((s, i) => (
          <Chip
            key={s.key}
            selected={activeSignal.key === s.key}
            data-roving-item
            tabIndex={rovingTabIndex(i, chipFocusIndex)}
            onClick={() => onSelectSignal(s)}
          >
            {s.personalized ? (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  activeSignal.key === s.key ? 'bg-text-inverse' : 'bg-brand'
                }`}
                aria-hidden
              />
            ) : null}
            {s.label}
          </Chip>
        ))}
      </div>
      <IconButton
        name="refresh"
        aria-label="Refresh feed"
        onClick={onRefresh}
        disabled={isRefreshing}
        className={isRefreshing ? 'motion-safe:animate-spin' : ''}
      />
    </div>
  );
}
