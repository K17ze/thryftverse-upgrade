import { Skeleton } from '@/components/ui/Skeleton';

/** Hero skeleton — cover block + seam avatar + identity lines, mirrors
 *  ProfileHero geometry (avatar alone bridges the seam on desktop). */
export function ProfileHeroSkeleton({ cover = true }: { cover?: boolean }) {
  return (
    <div role="status" aria-busy aria-label="Loading profile">
      {/* Cover — the real band is full-bleed (ProfileCoverBand's w-screen
          breakout at h-36/sm:h-48/lg:h-64/xl:h-72), so the skeleton
          matches it edge-to-edge rather than flashing a contained box
          that snaps wider when the member's media lands. */}
      {cover ? (
        <Skeleton className="relative left-1/2 h-36 w-screen -translate-x-1/2 rounded-none sm:h-48 lg:h-64 xl:h-72" />
      ) : null}
      <div className={`px-4 sm:px-6 ${cover ? '' : 'pt-6 lg:pt-8'}`}>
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
      </div>
    </div>
  );
}
