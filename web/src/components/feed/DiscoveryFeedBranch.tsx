'use client';

import { memo, useMemo, type ComponentType, type ReactNode } from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { MasonryGrid } from '@/components/feed/MasonryGrid';
import type { ModuleCompositionProps } from '@/components/home/modules/ModuleSection';

export interface DiscoveryFeedBand {
  after: number;
  Module: ComponentType<{ units: DiscoveryFeedUnit[] } & ModuleCompositionProps>;
}

interface BranchProps {
  units: DiscoveryFeedUnit[];
  columns: number;
  bands: readonly DiscoveryFeedBand[];
  wallClassName?: string;
  dense?: boolean;
  index?: number;
  start?: number;
  lead?: ReactNode;
  discoveryBreak?: ReactNode;
  storyRail?: ReactNode;
}

/** Unavailable data-owned sections pass the same range forward. The
 * continuation remains keyed and memoized independently of availability,
 * so a rail's clock does not rerender the rest of the discovery wall. */
export const DiscoveryFeedBranch = memo(function DiscoveryFeedBranch({
  units, columns, bands, index = 0, start = 0, lead, discoveryBreak, storyRail,
  wallClassName = 'px-2.5 sm:px-4 lg:px-2',
  dense,
}: BranchProps) {
  const band = bands[index];
  const terminal = !band || units.length <= band.after;
  const end = terminal ? units.length : band.after;
  const wall = useMemo(() => {
    const chunk = units.slice(start, end);
    return chunk.length > 0 ? (
      <div key="wall" className={wallClassName} data-discovery-wall>
        <MasonryGrid units={chunk} columns={columns} prioritizeFirst={start === 0} showSeller rememberPhoto dense={dense} />
      </div>
    ) : null;
  }, [units, start, end, columns, wallClassName, dense]);
  const renderSection = (section: ReactNode | null) => {
    const hasLead = index === 0 && (lead != null || discoveryBreak != null);
    const hasStories = index === 1 && storyRail != null;
    const hasBreak = terminal || section != null || hasLead || hasStories;
    return (
      <>
        {hasBreak ? wall : null}
        {index === 0 ? lead : null}
        {index === 0 ? discoveryBreak : null}
        {hasStories || (terminal && index === 0) ? storyRail : null}
        {section != null ? (
          <div key="section" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 360px' }}>
            {section}
          </div>
        ) : null}
        {!terminal ? (
          <DiscoveryFeedBranch
            key="next"
            units={units}
            columns={columns}
            bands={bands}
            index={index + 1}
            start={hasBreak ? end : start}
            lead={lead}
            discoveryBreak={discoveryBreak}
            storyRail={storyRail}
            wallClassName={wallClassName}
            dense={dense}
          />
        ) : null}
      </>
    );
  };
  return band ? <band.Module units={units} enabled={!terminal} renderSection={renderSection} /> : renderSection(null);
});
