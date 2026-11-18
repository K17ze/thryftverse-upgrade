'use client';

/**
 * ConversationRow — port of mobile InboxConversationRow.
 * DM: 40px avatar + online dot, name + verified, one-line preview (bold
 * when unread), timestamp, unread badge, 40px listing thumb on the right.
 * Group: 2×2 member mosaic (or group photo), group title, "{n} members"
 * label ahead of the preview — no presence dot, no verified badge.
 * The preview follows the per-kind grammar ("You sent an offer · £32",
 * "Photo") and a delivery glyph leads it when the last message is ours.
 * Flat row, no card chrome — hairlines come from the parent list.
 */

import Link from 'next/link';
import type { Conversation } from '@/lib/contracts/domain';
import { formatPrice } from '@/lib/utils/format';
import { useSession } from '@/lib/session/SessionProvider';
import { useReadReceiptsEnabled } from '@/lib/store/chatPrefs';
import { useConversationTyping } from '@/lib/hooks/inbox-typing';
import { TYPING_DOT_STAGGER_MS } from '@/lib/motion';
import { Avatar } from '@/components/ui/Avatar';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { GroupAvatarMosaic } from './GroupAvatarMosaic';
import { useConversationPrefs } from './useConversationPrefs';
import {
  conversationTitle,
  deriveDeliveryStatus,
  deriveInboxCommerceBadge,
  formatInboxTimestamp,
  isGroupConversation,
  lastMessagePreview,
  memberCount,
  mosaicMembers,
  type CommerceBadgeTone,
  type InboxDeliveryStatus,
} from './inboxModel';

/** Delivery glyph — one small status mark before the preview, matching the
 *  thread's receipt grammar (check / double-check / clock). */
function DeliveryGlyph({ status }: { status: InboxDeliveryStatus }) {
  // Read receipts off → the row glyph stops at "delivered", same cap the
  // thread's MessageReceipt applies (chatPrefs is the one flag).
  const receiptsEnabled = useReadReceiptsEnabled();
  const effective =
    !receiptsEnabled && status === 'read' ? 'delivered' : status;
  if (effective === 'sending') {
    return <Icon name="clock" size={12} className="shrink-0 text-text-muted" aria-label="Sending" />;
  }
  if (effective === 'read') {
    return (
      <span className="inline-flex shrink-0 text-brand" role="img" aria-label="Read">
        <Icon name="check" size={14} />
        <Icon name="check" size={14} className="-ml-2.5" />
      </span>
    );
  }
  // sent + delivered — muted single/double check
  return (
    <span className="inline-flex shrink-0 text-text-muted" role="img" aria-label={effective === 'delivered' ? 'Delivered' : 'Sent'}>
      <Icon name="check" size={14} />
      {effective === 'delivered' ? <Icon name="check" size={14} className="-ml-2.5" /> : null}
    </span>
  );
}

interface ConversationRowProps {
  conversation: Conversation;
  active?: boolean;
  /** Untransformed unread state — useConversations zeroes muted threads
   *  for badge surfaces; the row keeps the badge visible-but-dimmed from
   *  the source record (mobile InboxConversationRow grammar). */
  rawUnread?: { unread: boolean; count: number };
  /** Unsent composer draft — the mobile draftText grammar: a brand
   *  "Draft" label leads and the draft text replaces the preview; the
   *  unread badge drops (a thread you're drafting in isn't awaiting
   *  your attention) while the delivery glyph still describes the last
   *  message actually sent. */
  draft?: string;
}

export function ConversationRow({ conversation: c, active, rawUnread, draft }: ConversationRowProps) {
  const { user } = useSession();
  const group = isGroupConversation(c);
  const title = conversationTitle(c);
  const preview = draft ?? lastMessagePreview(c);
  const delivery = deriveDeliveryStatus(c);
  const count = group ? memberCount(c) : 0;
  const { isMuted, isPinned } = useConversationPrefs();
  const muted = isMuted(c);
  const pinned = isPinned(c);
  // Unread stays true on a muted thread — only the badge dims; the count
  // reads from the raw record since the shared query suppresses it.
  const unread = rawUnread ? rawUnread.unread : c.unread || (c.unreadCount ?? 0) > 0;
  const unreadCount = rawUnread ? rawUnread.count : c.unread ? (c.unreadCount ?? 0) : 0;
  // Mobile parity (InboxRow → deriveInboxCommerceBadge): money in flight
  // surfaces beside the listing title — order > offer > listing terminal.
  const commerceBadge = deriveInboxCommerceBadge(c);
  // Per-row typing (mobile InboxConversationRow isTyping): someone typing
  // in this conversation replaces the preview with phase-offset dots —
  // fed by the shared inbox typing map, so it costs no per-row
  // subscription and re-renders this row alone.
  const typing = useConversationTyping(c.id);
  const commerceToneClass: Record<CommerceBadgeTone, string> = {
    brand: 'text-brand',
    success: 'text-success-text',
    warning: 'text-warning-text',
    danger: 'text-danger-text',
    neutral: 'text-text-muted',
  };

  // No aria-label on the row. It already prints everything a label would
  // summarise — the name, the timestamp, the member count, the Draft marker,
  // the deal chip, the unread markers (their glyphs carry their own labels),
  // the muted and pinned glyphs. A composed label over that content is a
  // duplicate and, the moment the two drift, a WCAG 2.4.4 violation: the
  // visible text has to be part of the accessible name. State that is *not*
  // visible stays available to assistive tech as sr-only text instead — here
  // the typing state.
  return (
    <Link
      href={`/inbox/${c.id}`}
      data-conversation-row
      aria-current={active ? 'page' : undefined}
      className={`pressable flex min-h-[var(--density-row-height)] items-center gap-3 px-4 py-[var(--density-row-py)] focus-visible:bg-row-pressed focus-visible:outline-none ${
        active ? 'bg-surface-alt' : 'hover:bg-row active:bg-row-pressed'
      }`}
    >
      <div className="relative shrink-0">
        {group ? (
          <GroupAvatarMosaic
            members={mosaicMembers(c, user?.id ?? 'me')}
            size={40}
            groupPhoto={c.avatar}
            fallbackName={title}
            groupId={c.id}
          />
        ) : (
          <>
            <Avatar src={c.participantAvatar} name={c.participantName} size={40} />
            {c.isOnline ? (
              <span
                className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-success-text ring-2 ring-background"
                role="img"
                aria-label="Online"
              />
            ) : null}
          </>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1">
            <span
              className={`clamp-1 text-body text-text-primary ${
                // Mobile parity (InboxConversationRow nameUnread): read
                // names sit at body weight, unread steps up to semibold —
                // the weight delta IS the unread affordance alongside the
                // badge, so the pair must differ.
                unread ? 'font-semibold' : 'font-normal'
              }`}
            >
              {title}
            </span>
            {!group && c.participantVerified ? (
              <Icon name="verified" filled size={14} className="shrink-0 text-commerce-trust" />
            ) : null}
            {muted ? (
              <Icon name="notificationsOff" size={14} className="shrink-0 text-text-muted" aria-label="Muted" />
            ) : null}
            {pinned ? (
              <Icon name="pin" size={14} className="shrink-0 text-text-muted" aria-label="Pinned" />
            ) : null}
          </span>
          <span
            className={`tnum shrink-0 text-meta ${
              unread ? 'font-semibold text-text-primary' : 'text-text-muted'
            }`}
          >
            {formatInboxTimestamp(c.lastMessageTime)}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          {group && count > 0 ? (
            <span className="shrink-0 text-meta font-semibold text-text-muted">
              {count} {count === 1 ? 'member' : 'members'}
            </span>
          ) : null}
          {draft ? (
            <span className="shrink-0 text-meta font-semibold text-brand">
              Draft
            </span>
          ) : null}
          {delivery ? <DeliveryGlyph status={delivery} /> : null}
          {typing ? (
            // Typing dots — the mobile TypingDots grammar (brand, 5px,
            // phase-offset pulse) taking the preview's slot; the dots are
            // presentational and the sr-only text carries the state. The
            // wrap holds the preview's 20px line height so the row never
            // jiggles as typing starts/stops, and the global reduced-motion
            // squash renders them static.
            <>
              <span className="flex h-5 flex-1 items-center gap-0.75" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="h-[5px] w-[5px] animate-pulse rounded-full bg-brand"
                    style={{ animationDelay: `${i * TYPING_DOT_STAGGER_MS}ms` }}
                  />
                ))}
              </span>
              <span className="sr-only">{title} is typing</span>
            </>
          ) : (
            <span
              className={`clamp-1 flex-1 text-body ${
                draft
                  ? 'text-text-secondary'
                  : unread
                    ? 'font-semibold text-text-primary'
                    : 'text-text-secondary'
              }`}
            >
              {preview}
            </span>
          )}
          {/* Deal context — the commerce badge slot (mobile parity):
              a quiet title · state tail so a marketplace thread reads as
              a deal-in-progress, not chatter. Text, not a chip — the
              mobile reference draws this as a tinted box, but on the web
              row the preview + state already form one meta line and a
              filled lozenge is a second container doing the label's job.
              A commerce badge can exist without a listing (an offer
              negotiated in a generic DM), so it renders on either signal;
              a sold listing's price is stale, so the state replaces it. */}
          {c.listing || commerceBadge ? (
            <span className="flex max-w-32 shrink-0 items-center gap-1 text-meta font-semibold text-text-muted">
              {c.listing ? <span className="clamp-1">{c.listing.title}</span> : null}
              <span
                className={`tnum shrink-0 ${
                  commerceBadge ? commerceToneClass[commerceBadge.tone] : 'text-text-muted'
                }`}
              >
                {c.listing ? '· ' : ''}
                {commerceBadge?.label ??
                  (c.listing?.isSold ? 'Sold' : formatPrice(c.listing?.price ?? 0))}
              </span>
            </span>
          ) : null}
          {/* Unread marker (charter §35.6): a single unread is a bare dot
              — the semibold name/preview already carries the weight; two
              or more earn the 18px full-radius count pill, capped "99+".
              Muted keeps the marker visible but at a subdued weight —
              "unread" is still true, just quiet (mobile parity). */}
          {unread && !draft ? (
            unreadCount > 1 ? (
              <span
                className={`flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full px-1 text-meta font-semibold ${
                  muted ? 'bg-surface-alt text-text-muted' : 'bg-brand text-text-inverse'
                }`}
                role="img"
                aria-label={`${unreadCount > 99 ? '99+' : unreadCount} unread`}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            ) : (
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  muted ? 'bg-text-muted' : 'bg-brand'
                }`}
                role="img"
                aria-label="Unread"
              />
            )
          ) : null}
        </div>
      </div>

      {c.listing?.image ? (
        // The listing title is already printed one column to the left
        // (line 235), so the thumbnail repeats a name the row is about —
        // decorative here, and a duplicate alt is noise on a screen reader.
        <AppImage
          src={c.listing.image}
          alt=""
          sizes="40px"
          className="h-10 w-10 shrink-0 rounded-md"
          fallbackIcon="bag"
        />
      ) : null}
    </Link>
  );
}
