import { Skeleton } from '@/components/ui/Skeleton';
import { ClosetGridSkeleton } from './ClosetGrid';
import type { ReactNode } from 'react';

/** Hero skeleton — cover block + seam avatar + identity lines, mirrors
 *  ProfileHero geometry (avatar alone bridges the seam on desktop). */
export function ProfileHeroSkeleton({ cover = true, children }: { cover?: boolean; children?: ReactNode }) {
  return (
    <div role="status" aria-busy aria-label="Loading profile">
      {/* Cover — the real band is full-bleed (ProfileCoverBand's w-screen
          breakout at h-36/sm:h-48), so the skeleton
          matches it edge-to-edge rather than flashing a contained box
          that snaps wider when the member's media lands. */}
      {cover ? (
        <Skeleton className="relative left-1/2 h-36 w-screen -translate-x-1/2 rounded-none sm:h-48" />
      ) : null}
      <div className={`px-4 sm:px-6 lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-x-10 ${cover ? '' : 'pt-6 lg:pt-8'}`}>
        {/* lg: the identity is a 280px vertical rail (the avatar bridges
            the cover seam via the rail's own pull-up — see ProfileHero),
            so the skeleton column matches instead of flashing a row. */}
        <div
          className={`flex items-start gap-4 sm:gap-6 lg:w-[280px] lg:flex-col lg:gap-5 ${
            cover ? '-mt-12 lg:-mt-18.75' : ''
          }`}
        >
          <Skeleton className="h-24 w-24 shrink-0 rounded-full ring-4 ring-background lg:h-37.5 lg:w-37.5" />
          <div className="flex-1 space-y-2.5 pt-1 lg:w-full lg:pt-0">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-4 w-full max-w-dialog" />
            <Skeleton className="h-3.5 w-48" />
            <Skeleton className="h-4 w-full max-w-bubble" />
            <div className="flex gap-2 pt-1.5">
              <Skeleton className="h-9 w-28 rounded-md" />
              <Skeleton className="h-9 w-24 rounded-md" />
            </div>
          </div>
        </div>
        {children ? <div className="hidden min-w-0 lg:block">{children}</div> : null}
      </div>
    </div>
  );
}

/** All profile route/gate loaders share the real desktop column grammar. */
export function ProfilePageSkeleton() {
  return <div className="mx-auto max-w-content">
    <ProfileHeroSkeleton>
      <div className="mt-4 px-4 sm:px-6">
        <Skeleton className="h-[1lh] w-28 text-section-title" />
        <div className="mt-3 flex gap-3 pb-1">
          {[0,1].map(slot=><div key={slot} className="flex h-20 w-64 items-center gap-3">
            <Skeleton className="h-20 w-15 shrink-0"/>
            <div className="flex-1 space-y-2"><Skeleton className="h-4 w-3/4"/><Skeleton className="h-3 w-full"/><Skeleton className="h-4 w-12"/></div>
          </div>)}
        </div>
      </div>
      <div className="mt-5 flex h-12 items-center gap-6 border-b border-border-subtle px-4 sm:px-6">
        {[0,1,2,3].map(slot=><Skeleton key={slot} className="h-4 w-14"/>)}
      </div>
      <div className="py-4">
        <div className="px-4 sm:px-6">
          <div className="flex gap-2 pb-2.5"><Skeleton className="h-9 flex-1"/><Skeleton className="h-9 w-32"/><Skeleton className="h-9 w-24"/></div>
          <div className="flex gap-2 pb-3">{[0,1,2,3].map(slot=><Skeleton key={slot} className="h-9 w-20 rounded-full"/>)}</div>
        </div>
        <ClosetGridSkeleton/>
      </div>
    </ProfileHeroSkeleton>
    <div className="lg:hidden"><div className="mt-5 border-b border-border-subtle"/><div className="py-4"><ClosetGridSkeleton/></div></div>
  </div>;
}
