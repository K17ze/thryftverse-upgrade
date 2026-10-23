'use client';

/**
 * LiveReactions — the heart control in the viewer's action column. Taps
 * emit a single floating glyph (CSS keyframes only, seeded lateral drift);
 * a light ambient trickle on live sessions conveys crowd presence. Glyphs
 * cap at 8 and remove themselves on animation end — no layout work, no
 * timers beyond the ambient tick. Reduced-motion disables the float.
 *
 * Live backend sessions also POST each accepted tap to
 * /streaming/sessions/:id/like, paced at the server's sustained refill
 * (one send per 300ms — faster taps are dropped, never queued). The
 * counter under the heart is the server's aggregate, converged by the
 * `live.like` broadcast; the sender's own confirmed total applies
 * immediately so the tap doesn't wait on the echo. Fixture sessions keep
 * the local animation and count only the viewer's own taps — nothing
 * fabricates a server count there. Guest taps animate but never send
 * (the route is authenticated).
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { LiveSession } from '@/lib/data/fixtures-media';
import { DATA_MODE } from '@/lib/api/client';
import * as liveService from '@/lib/api/services/live';
import { useSession } from '@/lib/session/SessionProvider';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useReducedMotion } from '@/lib/motion';
import { seededRandom } from './useLivePresence';
import { formatCount } from '@/lib/utils/format';

interface FloatHeart {
  id: number;
  dx: number;
  sc: number;
}

const MAX_GLYPHS = 8;
const AMBIENT_MS = 6_800;
/** Minimum spacing between like sends — ~3.3/sec stays under the
 *  server's 4/sec refill so the viewer's bucket never empties (same
 *  pacing as native useLiveReactions). */
const LIKE_MIN_INTERVAL_MS = 300;

const REACTION_STYLES = `
.live-heart-float {
  transform-origin: center;
  animation: live-heart-float 1500ms var(--ease-standard, ease-out) forwards;
  will-change: transform, opacity;
}
@keyframes live-heart-float {
  0% { transform: translate(0, 6px) scale(0.55); opacity: 0; }
  18% { opacity: 0.95; }
  100% { transform: translate(var(--dx, 0px), -150px) scale(var(--sc, 1)); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .live-heart-float { animation: none; opacity: 0; }
}
`;

export function LiveReactions({
  session,
  likeCount,
  onLikeTotal,
}: {
  session: LiveSession;
  /** Server aggregate from the realtime channel — live mode only. */
  likeCount?: number | null;
  /** Applies the sender's own confirmed total to the channel's
   *  likeCount (native's setLikeCount writeback). */
  onLikeTotal?: (total: number) => void;
}) {
  const live = session.status === 'live';
  const { isGuest } = useSession();
  const [hearts, setHearts] = useState<FloatHeart[]>([]);
  const [sent, setSent] = useState(0);
  const seq = useRef(0);
  const lastSentAt = useRef(0);
  const rand = useRef(seededRandom(`${session.id}:fx`));
  // Reduced-motion is a spawn gate, not just a CSS squash — the in-app
  // `reduce-motion` preference isn't reachable by the stylesheet's media
  // query, and spawning invisible glyphs is wasted work either way.
  const reducedMotion = useReducedMotion();

  // The like route is live + authenticated only: live data mode, an
  // on-air non-demo session, a signed-in viewer. Guests and replays tap
  // locally only — the server would reject the send anyway.
  const canSend =
    DATA_MODE === 'live' && live && session.isDemo !== true && !isGuest;

  useEffect(() => {
    rand.current = seededRandom(`${session.id}:fx`);
    seq.current = 0;
    lastSentAt.current = 0;
    setHearts([]);
    setSent(0);
  }, [session.id]);

  const spawn = useCallback(
    (mine: boolean) => {
      // The tap still registers (the sent counter is the ack); only the
      // float animation is withheld under reduced motion.
      if (mine) setSent((c) => c + 1);
      if (reducedMotion) return;
      const r = rand.current;
      const heart: FloatHeart = {
        id: ++seq.current,
        dx: (r() * 2 - 1) * 26,
        sc: 0.8 + r() * 0.45,
      };
      setHearts((hs) => [...hs.slice(-(MAX_GLYPHS - 1)), heart]);
    },
    [reducedMotion],
  );

  // Ambient trickle — crowd presence is authored fixture theatre and runs
  // on fixture/demo shows only. A real live session gets no invented
  // reactions: the only glyphs that float there are ones the viewer sent.
  useEffect(() => {
    if (!live || DATA_MODE === 'live' || reducedMotion) return;
    const id = window.setInterval(() => spawn(false), AMBIENT_MS);
    return () => window.clearInterval(id);
  }, [live, spawn, reducedMotion]);

  const remove = useCallback((id: number) => {
    setHearts((hs) => hs.filter((h) => h.id !== id));
  }, []);

  /** The tap — the glyph always floats (the tap registered), but the
   *  POST only fires for a signed-in viewer on a real live session and
   *  only at the server's sustained rate. A rejected send is silent —
   *  the count simply doesn't move. */
  const tap = useCallback(() => {
    spawn(true);
    if (!canSend) return;
    const now = Date.now();
    if (now - lastSentAt.current < LIKE_MIN_INTERVAL_MS) return;
    lastSentAt.current = now;
    void liveService.likeStream(session.id).then((res) => {
      if (res.success) onLikeTotal?.(res.totalLikes);
    });
  }, [canSend, session.id, onLikeTotal, spawn]);

  // Live mode shows the server's aggregate; fixture shows the viewer's
  // own taps. Neither invents a count — absent stays absent.
  const shown =
    DATA_MODE === 'live' ? (likeCount ?? null) : sent > 0 ? sent : null;

  return (
    <div className="relative flex flex-col items-center">
      <style>{REACTION_STYLES}</style>
      <div aria-hidden className="pointer-events-none absolute bottom-full left-1/2">
        {hearts.map((h) => (
          <span
            key={h.id}
            onAnimationEnd={() => remove(h.id)}
            className="live-heart-float absolute bottom-1 -translate-x-1/2 text-danger-text"
            style={{ '--dx': `${h.dx}px`, '--sc': h.sc } as CSSProperties}
          >
            <Icon name="heart" filled size={20} />
          </span>
        ))}
      </div>
      <IconButton
        name="heart"
        size={24}
        onMedia
        onClick={tap}
        aria-label="Send a heart"
      />
      {shown != null ? (
        <span className="tnum mt-0.5 text-meta font-semibold text-scrim-text-secondary">
          {formatCount(shown)}
        </span>
      ) : null}
    </div>
  );
}
