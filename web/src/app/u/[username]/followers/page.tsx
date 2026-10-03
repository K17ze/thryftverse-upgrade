'use client';

import { useParams } from 'next/navigation';
import { ConnectionsSkeleton, ConnectionsView } from '@/components/profile/ConnectionsView';
import { StateGate } from '@/components/flagship/StateGate';
import { useUserByUsername } from '@/lib/hooks/queries';
import { useSession } from '@/lib/session/SessionProvider';

export default function FollowersPage() {
  const params = useParams();
  const username = String(params.username ?? '');
  const { data, isLoading, isFetched, isError, refetch } = useUserByUsername(username);
  const { user: me } = useSession();
  // A renamed session username misses the fixture table — the session's
  // merged user is the truth there.
  const user = data ?? (me?.username === username ? me : undefined);

  return (
    <StateGate
      domain="profile"
      isLoading={isLoading || (!isFetched && !user)}
      isError={isError}
      isEmpty={isFetched && !user}
      skeleton={<ConnectionsSkeleton />}
      onRetry={() => void refetch()}
      copy={{
        error: "Couldn't load this profile",
        errorRecovery: 'Check your connection and try again.',
        empty: 'Profile not found — this account may have been removed.',
      }}
    >
      {user ? <ConnectionsView user={user} kind="followers" /> : null}
    </StateGate>
  );
}
