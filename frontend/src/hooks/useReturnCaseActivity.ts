/**
 * useReturnCaseActivity — the live signal that a return case on this account moved
 * somewhere else.
 *
 * A return case has two parties, several surfaces, and usually two devices: the
 * buyer's returns ledger and the seller's hub queue describe the same case, and each
 * can be open while the other party acts. A surface that only re-reads when it gains
 * focus says nothing about what happened while the reader was looking at it, and the
 * row under their thumb keeps promising a move that has already been taken — the
 * exact failure the row's control was built to avoid.
 *
 * The backend already tells the other party. Every committed transition is drained
 * from the outbox into a notice for the case's own buyer and seller
 * (backend workers/handlers/outboxDrainHandler.ts), and every notice the feed is
 * allowed to show is published on that account's notification topic with the
 * emitter's payload attached (backend lib/workerRuntime.ts) — which for a return case
 * carries { kind: 'return_case', returnCaseId, orderId, status, requiresAction }.
 * Listening there is the same channel the notification bell and the in-app banner
 * already use; opening a second private channel for the same fact is how two
 * surfaces end up disagreeing about whether a case moved.
 *
 * Two limits are stated rather than hidden:
 *   - A notice is addressed to the party who did not act (the actor is removed from
 *     the recipients), so a surface never reacts to its own write. That is what makes
 *     it safe to trigger a re-read from, and why this signal complements a surface's
 *     own refresh after an accepted transition instead of duplicating it.
 *   - A reader who has muted this kind of notice gets no realtime event:
 *     preference-suppressed notices are not published at all. Those surfaces keep
 *     their refresh-on-focus, which is the floor; this signal is what raises it.
 *
 * The returned object is stable until a new notice arrives, so an effect keyed on it
 * runs once per change rather than once per render. The notice is a signal, not the
 * state: every consumer re-reads through the endpoint it was already on, because a
 * dropped or reordered event must never leave a screen describing something the
 * server does not hold.
 */

import { useMemo } from 'react';
import { useRealtimeEvent } from '../platform/realtime/useRealtimeEvent';
import { useStore } from '../store/useStore';

/** The fields the outbox attaches to a return-case notice. Everything else on that
 *  envelope belongs to the notification surface, not to this one. */
interface ReturnCaseNoticePayload {
  kind?: unknown;
  returnCaseId?: unknown;
  orderId?: unknown;
  status?: unknown;
  requiresAction?: unknown;
}

export interface ReturnCaseActivity {
  returnCaseId: string;
  /** Which order the case belongs to. Null when the notice did not say. */
  orderId: string | null;
  /** The status the case moved to, as the notice described it. Not used to draw the
   *  case — surfaces re-read it — only carried so a consumer can tell what changed. */
  status: string | null;
  requiresAction: boolean | null;
}

/**
 * What a notice says about a return case, or null when it cannot be acted on.
 *
 * Kept separate from the subscription so the interpretation is testable on its own
 * and so the fail-closed rule is in one place: a notice that does not name the case
 * it is about changes nothing here. Guessing which case moved would be the same
 * invention the rest of this surface refuses to make.
 */
export function interpretReturnCaseNotice(
  notice: { payload?: ReturnCaseNoticePayload | null } | null,
): ReturnCaseActivity | null {
  const payload = notice?.payload;
  if (!payload || payload.kind !== 'return_case') return null;
  const returnCaseId = payload.returnCaseId;
  if (typeof returnCaseId !== 'string' || returnCaseId.length === 0) return null;
  return {
    returnCaseId,
    orderId:
      typeof payload.orderId === 'string' && payload.orderId.length > 0
        ? payload.orderId
        : null,
    status:
      typeof payload.status === 'string' && payload.status.length > 0
        ? payload.status
        : null,
    requiresAction:
      typeof payload.requiresAction === 'boolean' ? payload.requiresAction : null,
  };
}

export function useReturnCaseActivity(): ReturnCaseActivity | null {
  const userId = useStore((s) => s.currentUser?.id ?? null);
  const notice = useRealtimeEvent<ReturnCaseNoticePayload>(
    userId ? `notifications.user:${userId}` : '',
    'notification.queued',
  );

  return useMemo(() => interpretReturnCaseNotice(notice), [notice]);
}
