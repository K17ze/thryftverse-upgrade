import { ProfilePageSkeleton } from '@/components/profile/ProfileSkeleton';

/** Streaming skeleton for the profile segment — mirrors ProfileClient's
 *  own loading composition: hero skeleton, hairline seam, closet grid. */
export default function Loading() {
  return (
    <ProfilePageSkeleton />
  );
}
