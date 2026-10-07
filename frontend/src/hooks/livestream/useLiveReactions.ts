/**
 * useLiveReactions — the viewer's like (heart) affordance for a live
 * stream.
 *
 * Owns the paced send only: the backend rate-limits likes per viewer
 * (15-tap burst, 4/sec sustained refill — POST /streaming/sessions/:id/like),
 * so taps arriving faster than the sustained refill rate are dropped here
 * and the heart never outruns the server bucket. The route is
 * authenticated — a guest tap no-ops (the server would reject it anyway;
 * the signup wall's action enum has no like copy, so no sheet is raised).
 * A failed send is silent — the count simply doesn't move; nothing is
 * fabricated.
 *
 * The aggregate count itself is session state owned by
 * useLiveStreamSession (seeded from the session DTO, converged by the
 * live.like broadcast); this hook writes the liker's own confirmed total
 * back through the provided setter so the tap doesn't wait for the echo.
 */

import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import { useHaptic } from '../useHaptic';
import { useStore } from '../../store/useStore';
import { likeStream } from '../../services/liveShoppingApi';

/** Minimum spacing between like sends (ms) — ~3.3/sec stays under the
 *  server's 4/sec refill so the viewer's bucket never empties. */
const LIKE_MIN_INTERVAL_MS = 300;

export function useLiveReactions(
  sessionId: string,
  setLikeCount: Dispatch<SetStateAction<number>>,
) {
  const haptic = useHaptic();
  const lastSentAtRef = useRef(0);
  // The like route is authenticated; guest taps are dropped quietly.
  const canLike = useStore((s) => s.isAuthenticated || Boolean(s.currentUser));

  const sendLike = useCallback(() => {
    if (!sessionId || !canLike) return;
    const now = Date.now();
    if (now - lastSentAtRef.current < LIKE_MIN_INTERVAL_MS) return;
    lastSentAtRef.current = now;
    haptic.light();
    void likeStream(sessionId)
      .then((res) => {
        if (res.success) setLikeCount(res.totalLikes);
      })
      .catch(() => {
        // Intentionally silent — a rejected heart shows no count change.
      });
  }, [sessionId, canLike, haptic, setLikeCount]);

  return { sendLike };
}
