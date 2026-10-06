'use client';

/**
 * Live reminders — the persisted "Remind me" set behind the Coming up
 * rail. Shares the localStorage key services/live.ts merges into
 * live-mode sessions (REMIND_KEY), so fixture and live reads agree.
 * Fixture mode writes the local flag only; live mode also posts through
 * setLiveReminder and patches the hub's ['live-sessions'] cache so the
 * row reflects state without a refetch. A rejected live write rolls both
 * back — the flag can't keep claiming a reminder the server refused —
 * then fires the caller's onSyncError so the surface can say so.
 */

import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import { setLiveReminder } from '@/lib/api/services/live';
import type { LiveSession } from '@/lib/data/fixtures-media';

/** Same key services/live.ts reads — the two writers must stay in sync. */
const REMIND_KEY = 'thryftverse.live.reminders.v1';
const EMPTY: ReadonlySet<string> = new Set();

let cache: Set<string> | null = null;
const listeners = new Set<() => void>();

function readSet(): Set<string> {
  if (cache) return cache;
  if (typeof window === 'undefined') return new Set();
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(REMIND_KEY) ?? '[]',
    ) as unknown;
    cache = new Set(
      Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string')
        : [],
    );
  } catch {
    cache = new Set();
  }
  return cache;
}

function writeSet(next: Set<string>) {
  cache = next;
  try {
    window.localStorage.setItem(REMIND_KEY, JSON.stringify([...next]));
  } catch {
    // best-effort — the in-memory set still drives the UI this session.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getServerSnapshot = (): ReadonlySet<string> => EMPTY;

export function useLiveReminders(): {
  reminded: ReadonlySet<string>;
  /** Flips the flag and persists it; returns the new state for toasts.
   *  `onSyncError` fires when the live server write fails — the local
   *  flag and the cached `reminderSet` echo are rolled back first so the
   *  row never keeps claiming a reminder the server refused. */
  toggle: (session: LiveSession, onSyncError?: () => void) => boolean;
} {
  const qc = useQueryClient();
  const reminded = useSyncExternalStore(subscribe, readSet, getServerSnapshot);

  const toggle = useCallback(
    (session: LiveSession, onSyncError?: () => void) => {
      const next = new Set(readSet());
      const on = !next.has(session.id);
      if (on) next.add(session.id);
      else next.delete(session.id);
      writeSet(next);

      if (DATA_MODE === 'live') {
        const echo = (value: boolean) =>
          qc.setQueryData<LiveSession[]>(['live-sessions'], (old) =>
            old?.map((s) => (s.id === session.id ? { ...s, reminderSet: value } : s)),
          );
        // The cached echo follows the optimistic local flag.
        echo(on);
        // Backend write — setLiveReminder re-lands the local flag in
        // `finally` even when the request fails, so the rollback below
        // runs after that write and wins.
        void setLiveReminder(session.id, on).catch(() => {
          // Roll back only while the set still holds this toggle's
          // outcome — a newer toggle of the same show is the fresher
          // intent and stands (the coownWatchlist grammar).
          const cur = readSet();
          if (cur.has(session.id) === on) {
            const reverted = new Set(cur);
            if (on) reverted.delete(session.id);
            else reverted.add(session.id);
            writeSet(reverted);
            echo(!on);
          }
          onSyncError?.();
        });
      }
      return on;
    },
    [qc],
  );

  return { reminded, toggle };
}

/** Account-switch reset — clears the persisted reminder set (the session's
 *  server seed re-arms on the next mount). */
export function resetLiveReminders(): void {
  writeSet(new Set());
}
