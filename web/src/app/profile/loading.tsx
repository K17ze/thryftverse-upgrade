import { ProfilePageSkeleton } from '@/components/profile/ProfileSkeleton';

/** Streaming skeleton for the profile segment — same composition as the
 *  /u/[username] boundary: hero skeleton, hairline seam, closet grid. */
export default function Loading() {
  return (
    <ProfilePageSkeleton />
  );
}
