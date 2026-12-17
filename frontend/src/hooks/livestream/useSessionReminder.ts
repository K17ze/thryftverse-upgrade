/**
 * useSessionReminder — the "Notify me" toggle for one scheduled session on
 * the viewer's scheduled screen.
 *
 * The reminder row itself lives server-side (live_session_reminders,
 * migration 297 — POST/DELETE /streaming/sessions/:id/remind, the same
 * endpoints the home directory uses). The single-session read does not echo a
 * per-viewer `reminded` flag, so the toggle's initial state comes from the
 * on-device set the directory persists (loadLocalReminderIds) — the same
 * device-local source, never presented as server state. The toggle is not
 * optimistic: it flips only after the backend confirms, exactly like the
 * directory's rows. A 404 means the remind endpoints are not deployed —
 * `available` goes false and the affordance hides rather than faking state.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  loadLocalReminderIds,
  persistLocalReminder,
  remindBroadcastSession,
  unremindBroadcastSession,
  LiveRemindersUnavailableError } from '../../services/liveBroadcastApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useHaptic } from '../useHaptic';

export interface SessionReminderState {
  /** True once the viewer is on the reminder list (device-local seed, then
   *  backend-confirmed toggles). */
  reminded: boolean;
  /** A toggle request is in flight. */
  pending: boolean;
  /** Inline failure copy for a non-404 failure; null when clean. */
  error: string | null;
  /** False once the backend reports the remind endpoints don't exist. */
  available: boolean;
  /** Flip the reminder — no-op while pending or without a session. */
  toggle: () => void;
}

export function useSessionReminder(sessionId: string | undefined): SessionReminderState {
  const [reminded, setReminded] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const { t } = useAppTranslation('liveShopping');
  const haptic = useHaptic();

  // Seed from the on-device set — the same source the directory merges, so a
  // reminder set from either surface reads back on the other.
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    loadLocalReminderIds()
      .then((ids) => {
        if (!cancelled) setReminded(ids.has(sessionId));
      })
      .catch(() => {
        // Storage failure — the toggle starts off; the backend write on
        // toggle remains the authoritative action.
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const toggle = useCallback(() => {
    if (!sessionId || pending) return;
    const next = !reminded;
    setPending(true);
    setError(null);
    void (async () => {
      try {
        if (next) {
          await remindBroadcastSession(sessionId);
        } else {
          await unremindBroadcastSession(sessionId);
        }
        setReminded(next);
        void persistLocalReminder(sessionId, next);
        haptic.selection();
      } catch (e) {
        if (e instanceof LiveRemindersUnavailableError) {
          setAvailable(false);
        } else {
          setError(t('upcoming.remindFailed'));
          haptic.error();
        }
      } finally {
        setPending(false);
      }
    })();
  }, [sessionId, pending, reminded, t, haptic]);

  return { reminded, pending, error, available, toggle };
}