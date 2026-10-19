import React, { useEffect, useState } from 'react';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { resolveUserIdByUsername } from '../services/profileApi';
import { ProfileSkeleton } from '../components/profile/ProfileSkeleton';
import { ProfileErrorState, ProfileUnavailableState } from '../components/profile/ProfileStates';

/**
 * `/@{username}` deep-link resolver.
 *
 * Shop share URLs carry a handle, not a user id — React Navigation's path
 * config can't express `@`-prefixed segments, so `linking.ts` rewrites the
 * URL to this screen, which resolves the handle server-side then replaces
 * itself with UserProfile. The screen only ever shows loading, "profile
 * unavailable" (handle genuinely absent), or a retryable error — it never
 * guesses.
 */
type Props = NativeStackScreenProps<RootStackParamList, 'UserProfileResolve'>;

export default function UserProfileResolveScreen({ navigation, route }: Props) {
  const username = route.params.username;
  const [outcome, setOutcome] = useState<'loading' | 'not_found' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setOutcome('loading');
    resolveUserIdByUsername(username)
      .then((userId) => {
        if (cancelled) return;
        if (userId) {
          navigation.replace('UserProfile', { userId });
        } else {
          setOutcome('not_found');
        }
      })
      .catch(() => {
        if (!cancelled) setOutcome('error');
      });
    return () => {
      cancelled = true;
    };
  }, [username, attempt, navigation]);

  if (outcome === 'not_found') {
    return <ProfileUnavailableState onBack={() => navigation.goBack()} />;
  }
  if (outcome === 'error') {
    return (
      <ProfileErrorState
        onRetry={() => setAttempt((a) => a + 1)}
        onBack={() => navigation.goBack()}
      />
    );
  }
  return <ProfileSkeleton />;
}
