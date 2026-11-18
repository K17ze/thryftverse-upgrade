'use client';

/**
 * PulseFeed — vertical short-form snap surface.
 * Mobile: full-bleed edge-to-edge cards. Desktop (lg and up): the story stage
 * — a bounded canvas holding the media subject and, beside it behind a hairline,
 * a details rail (creator, caption, lot status, attachments, the real up-next
 * queue), with the step pair and the action rail in the gutters either side.
 * The stage is sized from the canvas and the subject from its own declared
 * media ratio; PulseStageLayout owns that arithmetic and renders the loading
 * twin through the same composition. Arrow-key stepping and snap scrolling
 * address the same slot.
 * Follow state is the persisted follows store — a creator followed here
 * stays followed across cards, surfaces and reloads (hydration-gated so
 * SSR and first client render agree). The SignupWall mounts once for
 * the whole feed.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import type { PulseCardModel } from './pulseModel';
import { PulseCard } from './PulseCard';
import { PulseContextPanel } from './PulseContextPanel';
import { PULSE_MEDIA_FRAME, PULSE_SLOT, PulseStageLayout, pulseSubjectVars } from './PulseStageLayout';
import { useMediaQuery } from '@/components/filters/useMediaQuery';
import { useSession } from '@/lib/session/SessionProvider';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Button } from '@/components/ui/Button';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useToast } from '@/components/ui/Toast';
import { useHydrated } from '@/lib/store/useStore';
import { useFollows } from '@/lib/store/follows';

export function PulseFeed({ cards }: { cards: PulseCardModel[] }) {
  const router = useRouter();
  const { user } = useSession();
  const desktopDetails = useMediaQuery('(min-width: 1024px)');
  const { requireAuth, wall } = useSignupWall();
  const { show } = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const followingIds = useFollows((s) => s.followingIds);
  const toggleFollowStore = useFollows((s) => s.toggleFollow);
  const [edge, setEdge] = useState({ prev: false, next: true });
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  const positionRef = useRef<{ cardId?: string; end?: boolean } | null>(null);

  const updateEdge = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setEdge({
      prev: el.scrollTop > 4,
      next: el.scrollTop + el.clientHeight < el.scrollHeight - 4,
    });
    // The centred card is whichever snap slot the viewport sits in — drives
    // the quiet dim/scale on the neighbours (desktop column only).
    const index = Math.min(cards.length, Math.round(el.scrollTop / Math.max(1, el.clientHeight)));
    activeRef.current = index;
    setActive((prev) => (prev === index ? prev : index));
    const position = index === cards.length ? { end: true } : { cardId: cards[index]?.id };
    positionRef.current = position;
    const stored = window.history.state?.thryftversePulse;
    if (stored?.cardId !== position.cardId || stored?.end !== position.end) {
      // Keep Next's history fields intact; this belongs to this browser entry.
      window.history.replaceState({ ...window.history.state, thryftversePulse: position }, '');
    }
  }, [cards]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const remembered = positionRef.current ?? window.history.state?.thryftversePulse;
    const index = remembered?.end === true
      ? cards.length
      : typeof remembered?.cardId === 'string'
        ? Math.max(0, cards.findIndex(card => card.id === remembered.cardId))
        : 0;
    el.scrollTo({ top: index * el.clientHeight, behavior: 'instant' });
    updateEdge();
  }, [cards, updateEdge]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      if (el.clientHeight === height) return;
      height = el.clientHeight;
      el.scrollTo({ top: activeRef.current * height, behavior: 'instant' });
      updateEdge();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateEdge]);

  // Reduced-motion is resolved once for every JS-driven scroll —
  // scrollBy/scrollTo ignore the global CSS override.
  const reducedMotion = useCallback(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const step = useCallback(
    (dir: 1 | -1, focusArticle = false) => {
      const el = scrollRef.current;
      if (!el) return;
      const index = Math.max(0, Math.min(cards.length, Math.round(el.scrollTop / Math.max(1, el.clientHeight)) + dir));
      if (focusArticle) {
        el.querySelectorAll<HTMLElement>('article, [role="article"]')[index]?.focus({ preventScroll: true });
      }
      el.scrollTo({
        top: index * el.clientHeight,
        behavior: reducedMotion() ? 'auto' : 'smooth',
      });
    },
    [cards.length, reducedMotion],
  );

  /** Direct jump — the context rail's up-next rows land on their slot. */
  const goTo = useCallback(
    (index: number, focusArticle = false) => {
      const el = scrollRef.current;
      if (!el) return;
      const destination = Math.max(0, Math.min(cards.length, index));
      if (focusArticle) {
        el.querySelectorAll<HTMLElement>('article, [role="article"]')[destination]?.focus({ preventScroll: true });
      }
      el.scrollTo({
        top: destination * el.clientHeight,
        behavior: reducedMotion() ? 'auto' : 'smooth',
      });
    },
    [cards.length, reducedMotion],
  );

  // The rail mirrors whichever snap slot the viewport sits in. The last
  // slot is the caught-up marker, not a card — the rail reads it as the
  // honest end of queue rather than re-showing the final post.
  const activeCard = active < cards.length ? cards[active] : undefined;
  const queue = useMemo(
    () =>
      cards
        .slice(active + 1, active + 6)
        .map((card, i) => ({ card, index: active + 1 + i })),
    [cards, active],
  );

  // Page-level keys: the feed owns the viewport, so arrows must work
  // without focusing the column first (TikTok/Shorts grammar). The
  // container's own onKeyDown still handles keys when focus is inside
  // the feed — this listener skips those events to avoid a double step,
  // and skips typing controls/overlays elsewhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Never hijack chords (Ctrl+PageDown switches browser tabs) or keys
      // an inner widget already handled.
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (target && scrollRef.current?.contains(target)) return;
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="listbox"], [role="menu"], aside, header, footer, nav',
        )
      ) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        step(1);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goTo(0, true);
      } else if (e.key === 'End') {
        e.preventDefault();
        goTo(cards.length, true);
      } else if (e.key === 'Escape' && scrollRef.current?.contains(document.activeElement)) {
        (document.activeElement as HTMLElement).blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cards.length, goTo, step]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      e.preventDefault();
      step(1, true);
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault();
      step(-1, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      goTo(0, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      goTo(cards.length, true);
    } else if (e.key === 'Escape') {
      // Release feed focus — arrows return to normal page scrolling.
      scrollRef.current?.blur();
    }
  };

  const toggleFollow = useCallback(
    (creatorId: string) => {
      if (!requireAuth('follow_seller')) return;
      void toggleFollowStore(creatorId).then((ok) => {
        if (!ok) show("Couldn't update follow — try again", 'error');
      });
    },
    [requireAuth, toggleFollowStore, show],
  );

  return (
    <>
    <PulseStageLayout stage={
      <>
        {/* Snap column */}
        <div
          ref={scrollRef}
          role="feed"
          aria-label="Pulse feed"
          aria-describedby="pulse-keyboard-help"
          aria-keyshortcuts="PageDown PageUp"
          tabIndex={0}
          onScroll={updateEdge}
          onKeyDown={onKeyDown}
          className="no-scrollbar h-full snap-y snap-mandatory overflow-y-auto overscroll-contain"
        >
        {cards.map((card, i) => (
          <div
            key={card.id}
            className={PULSE_SLOT}
          >
            <div
              // Each subject takes the shape its own media declares inside the
              // stage envelope; the rail offset comes back with it so the
              // chrome stays where the stage put it.
              style={pulseSubjectVars(card.mediaAspect) as CSSProperties}
              className={`${PULSE_MEDIA_FRAME} transition-[opacity,transform] duration-medium-3 ease-standard lg:transition-none ${
                i === active ? '' : 'md:scale-[0.97] md:opacity-70'
              } lg:scale-100 lg:opacity-100`}
            >
              <PulseCard
                card={card}
                priority={i === 0}
                position={i + 1}
                total={cards.length + 1}
                active={i === active}
                desktopDetails={desktopDetails}
                canFollow={Boolean(card.creator?.username && card.creatorId !== user?.id)}
                followed={hydrated && followingIds.includes(card.creatorId)}
                onToggleFollow={toggleFollow}
                requireAuth={requireAuth}
              />
            </div>
          </div>
        ))}

        {/* End of feed — honest marker, no synthetic repeat cycles.
            Counted in the feed's set size so posinset reports are true. */}
        <div
          role="article"
          tabIndex={-1}
          aria-label="End of Pulse feed"
          aria-posinset={cards.length + 1}
          aria-setsize={cards.length + 1}
          className="flex h-full snap-start items-center justify-center px-6"
        >
          <div className="flex w-full max-w-85 flex-col items-center rounded-xl bg-surface px-8 py-10 text-center">
            <Icon name="check" size={32} filled className="text-text-muted" />
            <h2 className="mt-3 text-section-title font-semibold text-text-primary">
              End of this feed
            </h2>
            <p className="mt-1.5 text-body text-text-secondary">
              Browse Explore for more items.
            </p>
            <Button
              variant="outline"
              size="md"
              className="mt-6"
              onClick={() => router.push('/explore')}
            >
              Keep browsing
            </Button>
            <button
              type="button"
              onClick={() => router.push('/live')}
              className="pressable mt-3 inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-caption font-medium text-text-muted transition-colors hover:text-text-primary"
            >
              <Icon name="videocam" size={14} />
              Live shows and schedule
            </button>
          </div>
        </div>
      </div>

      {/* Step controls. Below `lg` they sit beside the card, where the card
          is the whole surface. At `lg` the stage is a two-column composition,
          and the controls belong to the media — so they flank it on its free
          side, vertically centred, mirroring the action rail on the other.
          They deliberately do not share the action gutter: two columns of
          floating controls in one 112px strip read as one scattered cluster
          with no owner. */}
      <div className="absolute top-1/2 left-[calc(50%+222px)] hidden -translate-y-1/2 flex-col gap-1 md:flex lg:left-[var(--pulse-step-inset)] lg:right-auto">
        <IconButton
          onMedia={!desktopDetails}
          size={24}
          name="chevronUp"
          aria-label="Previous post"
          onClick={() => step(-1)}
          disabled={!edge.prev}
          className="lg:text-text-secondary lg:hover:bg-row lg:hover:text-text-primary"
          iconClassName={desktopDetails ? 'text-text-primary' : undefined}
        />
        <IconButton
          onMedia={!desktopDetails}
          size={24}
          name="chevronDown"
          aria-label={active === cards.length - 1 ? 'See end of feed' : 'Next post'}
          onClick={() => step(1)}
          disabled={!edge.next}
          className="lg:text-text-secondary lg:hover:bg-row lg:hover:text-text-primary"
          iconClassName={desktopDetails ? 'text-text-primary' : undefined}
        />
      </div>
      <p id="pulse-keyboard-help" className="sr-only lg:not-sr-only lg:absolute lg:inset-x-0 lg:bottom-2 lg:text-center lg:text-meta lg:text-text-muted">
        Use ↑ ↓ or Page Up / Page Down to browse.
      </p>
      </>
    } details={
        <PulseContextPanel
          card={activeCard}
          position={active + 1}
          total={cards.length + 1}
          queue={queue}
          followed={Boolean(
            hydrated && activeCard && followingIds.includes(activeCard.creatorId),
          )}
          onToggleFollow={toggleFollow}
          onSelect={goTo}
          canFollow={Boolean(activeCard?.creator?.username && activeCard.creatorId !== user?.id)}
        />
    } />

      {wall}
    </>
  );
}
