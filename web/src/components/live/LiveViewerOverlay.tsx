'use client';

/**
 * LiveViewerOverlay — the Watch destination in fixture mode. The media
 * stage stays dominant (session cover fills the viewport); chrome is
 * restrained and over-canvas, mirroring the mobile viewer grammar:
 * top = seller identity + follow, live badge, viewer count, share, close;
 * bottom = chat column (collapsible panel on mobile), show title, pinned
 * product rail, heart reactions in a right action column. Escape or close
 * exits. The overlay owns presence — playback is a real-app concern.
 */

import { useEffect, useRef, useState } from 'react';
import type { LiveSession } from '@/lib/data/fixtures-media';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useFollows } from '@/lib/store/follows';
import { useHydrated } from '@/lib/store/useStore';
import { LiveBadge } from './LiveBadge';
import { LiveChatRail } from './LiveChatRail';
import { LiveLotDock } from './LiveLotDock';
import { LivePlayer } from './LivePlayer';
import { LiveProductRail } from './LiveProductRail';
import { LiveReactions } from './LiveReactions';
import { ReminderToggle } from './ReminderToggle';
import { useLiveChat } from './useLiveChat';
import { useLivePresence } from './useLivePresence';
import { useLiveRoom } from './useLiveRoom';
import { hostTierLabel, liveSellerOf, useLiveSessions } from './useLiveSessions';
import { formatScheduled } from './UpcomingRail';
import { usePinnedChatNote } from './livePins';
import { lockBodyScroll } from '@/lib/a11y/scrollLock';
import { restoreFocus } from '@/lib/a11y/focus';
import { formatCount } from '@/lib/utils/format';

interface LiveViewerOverlayProps {
  session: LiveSession | null;
  onClose: () => void;
}

export function LiveViewerOverlay({ session, onClose }: LiveViewerOverlayProps) {
  const { show } = useToast();
  const { requireAuth, wall } = useSignupWall();
  // Live-mode realtime: LiveKit playback, session-topic SSE (chat,
  // presence, moderation, end), REST chat history. Inert in fixture mode.
  const room = useLiveRoom(session);
  const presenceViewers = useLivePresence(session);
  const fixtureChat = useLiveChat(session);
  const viewers = room.viewerCount ?? presenceViewers;
  const messages = room.active ? room.messages : fixtureChat.messages;
  const send = room.active ? room.send : fixtureChat.send;
  // Host-pinned chat note — the shared store the host console writes to,
  // so a line pinned mid-show lands here while the overlay is open.
  const fixturePinnedNote = usePinnedChatNote(session?.id ?? '');
  const pinnedNote = room.active
    ? room.pinnedMessage ? { user: room.pinnedMessage.user, text: room.pinnedMessage.text } : null
    : fixturePinnedNote;
  // Follow is account state — the persisted store, hydration-gated, not a
  // per-open local flag.
  const hydrated = useHydrated();
  const followingIds = useFollows((s) => s.followingIds);
  const toggleFollow = useFollows((s) => s.toggleFollow);
  const [chatOpen, setChatOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  // The hub's session list is already in the shared query cache — the
  // ended screen reads it for the seller's next scheduled show without a
  // second fetch.
  const { data: schedule } = useLiveSessions();

  // Per-session chrome resets when a different show opens.
  useEffect(() => {
    setChatOpen(false);
  }, [session?.id]);

  // Dialog semantics — Escape to exit, focus captured inside while open
  // (same trap grammar as the Sheet primitive), restored on close.
  useEffect(() => {
    if (!session) return;
    const prev = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // A stacked aria-modal (the lot detail sheet, the signup wall —
        // Sheet portals above z-overlay) owns the first Escape; the room
        // exits only once it is again the topmost dialog.
        if (
          document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1
        )
          return;
        onClose();
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    // Shared refcounted lock — a direct overflow write would clobber any
    // overlay stacked underneath (Sheet, lightbox) when this one closes.
    const releaseScroll = lockBodyScroll();
    return () => {
      document.removeEventListener('keydown', onKey);
      releaseScroll();
      restoreFocus(prev);
    };
  }, [session, onClose]);

  if (!session) return null;
  const seller = liveSellerOf(session);
  const following = hydrated && session.sellerId !== '' && followingIds.includes(session.sellerId);
  const live = session.status === 'live';

  // Missed-show recovery — the seller's next scheduled show from the
  // same hub cache, earliest first; absent stays absent.
  const nextShow =
    session.status === 'ended' && session.sellerId !== ''
      ? (schedule ?? [])
          .filter(
            (s) =>
              s.status === 'upcoming' &&
              s.sellerId === session.sellerId &&
              s.id !== session.id,
          )
          .sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''))[0] ??
        null
      : null;

  const endedFooter = (
    <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
      {session.sellerId !== '' ? (
        <button
          type="button"
          aria-pressed={following}
          onClick={() => {
            if (!requireAuth('follow_seller')) return;
            void toggleFollow(session.sellerId).then((ok) => {
              if (!ok) show("Couldn't update follow — try again", 'error');
            });
          }}
          className="pressable inline-flex h-9 items-center rounded-md bg-scrim-text-primary px-4 text-caption font-semibold text-scrim-ink"
        >
          {following
            ? `Following @${seller?.username ?? 'seller'}`
            : `Follow @${seller?.username ?? 'seller'}`}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onClose}
        className="pressable inline-flex h-9 items-center rounded-md border border-scrim-text-primary/25 px-4 text-caption font-semibold text-scrim-text-primary"
      >
        {nextShow?.scheduledAt
          ? `Next show ${formatScheduled(nextShow.scheduledAt)}`
          : 'More on the live hub'}
      </button>
    </div>
  );

  // Chat is an account-bound write — guests hit the wall on send, same
  // gate the follow and bag actions use. Replays pass send=null anyway.
  const sendGuarded = send
    ? (text: string) => {
        if (requireAuth('message_seller')) send(text);
      }
    : null;

  const share = async () => {
    // Deep link — the hub honours ?watch=<id> and opens this same overlay.
    const url = `${window.location.origin}/live?watch=${encodeURIComponent(session.id)}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: session.title, url });
        return;
      } catch {
        // Dismissed or unsupported — fall through to clipboard.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      show('Show link copied', 'success');
    } catch {
      show('Could not copy link', 'error');
    }
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-overlay bg-scrim-ink"
      role="dialog"
      aria-modal="true"
      aria-label={`${
        live ? 'Live' : session.status === 'upcoming' ? 'Scheduled show' : 'Replay'
      } — ${session.title}`}
    >
      {/* The stage — real media on live backend sessions (LiveKit track,
          replay video, or an honest state line); fixture sessions keep the
          authored cover, which reads as a preview, not a fake feed. */}
      {room.active ? (
        <LivePlayer
          session={session}
          state={room.playback}
          endSummary={room.endSummary}
          attachVideo={room.attachVideo}
          attachAudio={room.attachAudio}
          onRetry={room.retry}
          endedFooter={endedFooter}
        />
      ) : (
        <AppImage
          src={session.coverUri}
          alt={session.title}
          fill
          priority
          className="h-full w-full"
          imgClassName="object-cover"
          sizes="100vw"
        />
      )}

      {/* Top chrome — seller identity + follow left; badge, viewers, share,
          close right. Mobile's LiveStreamTopChrome grammar. */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 bg-gradient-to-b from-scrim-ink/60 to-transparent p-3 sm:p-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar src={seller?.avatar} name={seller?.username} size={32} />
          <div className="min-w-0">
            <p className="flex items-center gap-1 text-body font-semibold text-scrim-text-primary">
              <span className="clamp-1">@{seller?.username ?? 'seller'}</span>
              {seller?.isVerified ? (
                <Icon name="verified" size={14} className="shrink-0 text-scrim-text-primary" filled />
              ) : null}
            </p>
            {seller?.followers != null ? (
              <p className="tnum hidden text-meta text-scrim-text-secondary sm:block">
                {formatCount(seller.followers)} followers
              </p>
            ) : seller?.rating != null || hostTierLabel(seller?.tier) ? (
              /* Live-mode host trust — the wave-38-B room projection:
                 published-review aggregate + seller_trust_evidence tier.
                 Each segment renders only when the field exists. */
              <p className="hidden items-center gap-1 text-meta text-scrim-text-secondary sm:flex">
                {seller?.rating != null ? (
                  <span className="tnum inline-flex items-center gap-0.5">
                    <Icon name="star" size={11} className="text-rating-star" filled aria-hidden />
                    {seller.rating.toFixed(1)}
                    {seller.reviewCount != null ? ` (${formatCount(seller.reviewCount)})` : ''}
                  </span>
                ) : null}
                {seller?.rating != null && hostTierLabel(seller?.tier) ? ' · ' : ''}
                {hostTierLabel(seller?.tier)}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-pressed={following}
            onClick={() => {
              if (!requireAuth('follow_seller')) return;
              void toggleFollow(session.sellerId).then((ok) => {
                if (!ok) show("Couldn't update follow — try again", 'error');
              });
            }}
            className={`pressable ml-1 h-8 shrink-0 rounded-md px-3.5 text-caption font-semibold ${
              following
                ? 'bg-scrim-text-primary/15 text-scrim-text-primary'
                : 'bg-scrim-text-primary text-scrim-ink'
            }`}
          >
            {following ? 'Following' : 'Follow'}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {live ? (
            <>
              <LiveBadge />
              {viewers != null ? (
                <MediaBadge icon="eye" className="tnum">
                  {formatCount(viewers)}
                </MediaBadge>
              ) : null}
            </>
          ) : session.status === 'upcoming' ? (
            /* Scheduled — the same honesty rule the player's state note
               carries: the start time is the room's own field, absent
               stays a bare label rather than a fabricated clock. */
            <MediaBadge icon="clock" className="uppercase tracking-wide">
              {session.scheduledAt
                ? `Starts ${formatScheduled(session.scheduledAt)}`
                : 'Scheduled'}
            </MediaBadge>
          ) : (
            <MediaBadge icon="play" className="uppercase tracking-wide">
              {session.durationMinutes != null
                ? `Replay · ${session.durationMinutes} min`
                : 'Replay'}
            </MediaBadge>
          )}
          <IconButton name="share" aria-label="Share show" onMedia onClick={() => void share()} />
          <IconButton name="close" aria-label="Close" onMedia onClick={onClose} />
        </div>
      </div>

      {/* Bottom chrome — chat column (desktop), title, product rail, and
          the right action column: chat toggle (mobile) + heart reactions. */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-scrim-ink/85 via-scrim-ink/40 to-transparent px-4 pb-4 pt-28 sm:px-6 sm:pb-5">
        <div className="mx-auto max-w-shell">
          <div className="flex items-end gap-4">
            <div className="hidden w-75 shrink-0 self-end md:block lg:w-85">
              <LiveChatRail
                messages={messages}
                onSend={sendGuarded}
                pinned={pinnedNote}
                listClassName="max-h-[30vh] lg:max-h-[34vh]"
              />
            </div>
            <div className="min-w-0 flex-1" />
            <div className="flex shrink-0 flex-col items-center gap-1">
              <IconButton
                name="chat"
                aria-label={chatOpen ? 'Hide chat' : 'Show chat'}
                aria-expanded={chatOpen}
                onMedia
                onClick={() => setChatOpen((o) => !o)}
                className="md:hidden"
              />
              <LiveReactions
                session={session}
                likeCount={room.likeCount}
                onLikeTotal={room.setLikeCount}
              />
            </div>
          </div>

          <h2 className="clamp-1 mt-3 text-body font-semibold text-scrim-text-primary sm:mt-4 sm:text-item-title">
            {session.title}
          </h2>
          {/* Scheduled shows carry the reminder affordance — the same
              ReminderToggle the Coming-up rail uses, on the scrim
              palette. The stage note above already states the time. */}
          {session.status === 'upcoming' ? (
            <div className="mt-2.5">
              <ReminderToggle session={session} onMedia />
            </div>
          ) : null}
          {/* In-show lot auction — live backend sessions only; the dock
              hides itself on fixture/demo shows rather than faking a
              queue. */}
          <div className="mt-2.5">
            <LiveLotDock session={session} outbid={room.outbid} />
          </div>
          <div className="mt-2.5">
            <LiveProductRail session={session} />
          </div>
        </div>
      </div>

      {/* Mobile chat — on-canvas panel over the stage, same scrim grammar.
          Desktop keeps the always-on column above. */}
      {chatOpen ? (
        <div className="absolute inset-x-0 bottom-0 z-elevated flex max-h-[58dvh] flex-col bg-overlay md:hidden">
          <div className="flex items-center justify-between pb-1 pl-4 pr-1 pt-1.5">
            <span className="text-label text-scrim-text-secondary">
              {live ? 'Live chat' : 'Chat replay'}
            </span>
            <IconButton
              name="close"
              aria-label="Hide chat"
              onMedia
              onClick={() => setChatOpen(false)}
              // 36px chrome, 44px hit area via the ::after pad-out.
              className="relative h-9 w-9 after:absolute after:-inset-1 after:content-['']"
              size={18}
            />
          </div>
          <LiveChatRail
            messages={messages}
            onSend={sendGuarded}
            pinned={pinnedNote}
            className="flex-1 px-4 pb-3"
            listClassName="max-h-none"
          />
        </div>
      ) : null}

      {wall}
    </div>
  );
}
