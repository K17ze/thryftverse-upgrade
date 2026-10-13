'use client';

/**
 * MoodboardStatusStates — dedicated state presentations for Moodboard detail:
 * skeleton loader, network failure error state, 404 not found, and private board wall.
 */

import { useRouter } from 'next/navigation';
import { BackBar } from '@/components/profile/BackBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { MOODBOARD_HEADER_LAYOUT, MOODBOARD_COVER_LAYOUT, MOODBOARD_IDENTITY_LAYOUT } from './MoodboardCoverHeader';

export function MoodboardSkeleton() {
  return (
    <div className="mx-auto max-w-content">
      <BackBar />
      <div role="status" aria-label="Loading board" aria-busy>
        <div className={MOODBOARD_HEADER_LAYOUT}>
          <Skeleton className={MOODBOARD_COVER_LAYOUT} />
          <div className={MOODBOARD_IDENTITY_LAYOUT}>
            <Skeleton className="h-7 w-56" />
            <Skeleton className="mt-3 h-4 w-40" />
          </div>
        </div>
        <div className="mx-4 mt-4 sm:mx-6">
          <Skeleton className="h-11 w-44 rounded-full" />
          <Skeleton className="mt-4 aspect-landscape w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function MoodboardErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mx-auto max-w-content">
      <BackBar />
      <EmptyState
        icon="warning"
        title="Couldn't load this board"
        subtitle="Check your connection and try again."
        actionLabel="Try again"
        onAction={onRetry}
      />
    </div>
  );
}

export function MoodboardNotFoundState() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-content">
      <BackBar />
      <EmptyState
        icon="layers"
        title="Board not found"
        subtitle="This moodboard doesn't exist or may have been removed."
        actionLabel="Back to profile"
        onAction={() => router.push('/profile')}
      />
    </div>
  );
}

export function MoodboardPrivateWallState() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-content">
      <BackBar />
      <EmptyState
        icon="lock"
        title="This board is private"
        subtitle="Only the owner can see what's saved inside."
        actionLabel="Back to profile"
        onAction={() => router.push('/profile')}
      />
    </div>
  );
}

/**
 * Guest/401 wall — the wire read is member-scoped, so a guest deep link
 * to a private board used to earn a 401 that read as "check your
 * connection". The honest state asks for the session first; if the
 * board stays walled after sign-in the private state takes over.
 */
export function MoodboardAuthWallState() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-content">
      <BackBar />
      <EmptyState
        icon="lock"
        title="Sign in to see this board"
        subtitle="Boards can be members-only — sign in and we'll check your access."
        actionLabel="Sign in"
        onAction={() => router.push('/auth')}
      />
    </div>
  );
}
