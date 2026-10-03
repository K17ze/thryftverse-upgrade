'use client';

/**
 * useUsernameAvailability — the web port of the mobile EditProfileScreen's
 * live handle check: ~400ms debounced GET /users/me/username-availability
 * while the field changes. Latest-wins (sequence + abort) so a stale
 * response can't clobber a newer input. Failure → idle: a flaky
 * availability read never blocks the user — PATCH still enforces with
 * 409, which forceTaken() folds back into this state.
 *
 * Only sane-format handles are probed (the route 400s otherwise) and the
 * unchanged handle is never re-checked. Fixture mode stays idle — there
 * is no server to answer.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import { checkUsernameAvailability } from '@/lib/api/services/users';

export type UsernameAvailability = 'idle' | 'checking' | 'available' | 'taken';

/** Platform handle grammar — the availability probe's sanity gate. */
export const USERNAME_SANE_RE = /^[a-z0-9_.]{3,32}$/i;

export function useUsernameAvailability(username: string, initialUsername: string) {
  const isLive = DATA_MODE === 'live';
  const [status, setStatus] = useState<UsernameAvailability>('idle');
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isLive) return;
    const trimmed = username.trim();
    if (trimmed === initialUsername || !USERNAME_SANE_RE.test(trimmed)) {
      seqRef.current += 1;
      abortRef.current?.abort();
      setStatus('idle');
      return;
    }
    setStatus('checking');
    const seq = ++seqRef.current;
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    const timer = setTimeout(() => {
      checkUsernameAvailability(trimmed, controller.signal)
        .then((available) => {
          if (seq !== seqRef.current) return;
          setStatus(available ? 'available' : 'taken');
        })
        .catch(() => {
          if (seq === seqRef.current) setStatus('idle');
        });
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [username, initialUsername, isLive]);

  /** PATCH 409 (USERNAME_TAKEN) lands here — the check and the write
   *  agree, so the field stays marked until the handle changes. */
  const forceTaken = useCallback(() => {
    seqRef.current += 1;
    abortRef.current?.abort();
    setStatus('taken');
  }, []);

  return { status, forceTaken };
}
