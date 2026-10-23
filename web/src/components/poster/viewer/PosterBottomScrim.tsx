'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type { PosterArchiveStory } from '@/lib/data/fixtures-posters';

/** Commerce-native quick reactions — real emoji, same six the mobile
 *  PosterReactionReplyBar renders.
 *  wave40-arb: reaction glyphs are emoji icons, not text — 24px icon sizing,
 *  no --text-* role applies. */
const REACTIONS: { type: string; glyph: string; label: string }[] = [
  { type: 'love', glyph: '❤️', label: 'Love' },
  { type: 'fire', glyph: '🔥', label: 'Fire' },
  { type: 'style', glyph: '✨', label: 'Style' },
  { type: 'want', glyph: '🛍️', label: 'Want' },
  { type: 'wow', glyph: '😮', label: 'Wow' },
  { type: 'laugh', glyph: '😂', label: 'Laugh' },
];

/** Quick-reply chips — tap sends the text through the reply path.
 *  Mirrors the mobile QUICK_REPLIES set (emoji + commerce-aware copy). */
const QUICK_REPLIES: { emoji: string; text: string }[] = [
  { emoji: '❤️', text: 'Love this' },
  { emoji: '🔥', text: 'Fire' },
  { emoji: '✨', text: 'Amazing' },
  { emoji: '🛍️', text: 'Link?' },
  { emoji: '👀', text: 'Want this' },
];

interface PosterBottomScrimProps {
  caption: string | null | undefined;
  /** True while a validated composition document renders the frame —
   *  the caption and expiry meta are authored into the composition, so
   *  the scrim skips them (native gates both on `!compositionDoc`). The
   *  reply/reaction rail stays. */
  compositionActive?: boolean;
  story?: PosterArchiveStory;
  storyStatus?: 'active' | 'archived';
  hoursLeft: number;
  frame: number;
  frameCount: number;
  canReply: boolean;
  /** Owner view — the native bar swaps the reply/reaction rail for the
   *  activity CTA + share. */
  isOwn: boolean;
  storyId: string;
  onShare: () => void;
  authorUsername: string | null;
  replyDraft: string;
  onReplyDraftChange: (val: string) => void;
  sendingReply: boolean;
  onSendReply: () => void;
  /** Quick-reply chip tapped — sends the text through the reply path. */
  onQuickReply: (text: string) => void;
  allowReactions: boolean;
  viewerReaction: string | null;
  onReaction: (reaction: string) => void;
  isSaved: boolean;
  onToggleSave: () => void;
}

export function PosterBottomScrim({
  caption,
  compositionActive = false,
  story,
  storyStatus,
  hoursLeft,
  frame,
  frameCount,
  canReply,
  isOwn,
  storyId,
  onShare,
  authorUsername,
  replyDraft,
  onReplyDraftChange,
  sendingReply,
  onSendReply,
  onQuickReply,
  allowReactions,
  viewerReaction,
  onReaction,
  isSaved,
  onToggleSave,
}: PosterBottomScrimProps) {
  const [trayOpen, setTrayOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);

  if (!caption && !story && !canReply && !isOwn) return null;

  const chipsVisible = canReply && inputFocused && !replyDraft.trim();
  const reactionGlyph = viewerReaction
    ? (REACTIONS.find((r) => r.type === viewerReaction)?.glyph ?? '😊')
    : '😊';

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-media-overlay-scrim to-transparent px-4 pb-6 pt-14">
      {caption && !compositionActive ? (
        <p className="text-body font-medium text-scrim-text-primary">{caption}</p>
      ) : null}
      {story && !compositionActive ? (
        <p className="mt-1.5 text-meta text-scrim-text-secondary">
          {storyStatus === 'active' ? (
            <span className="tnum">{hoursLeft}h left</span>
          ) : (
            'Archived'
          )}
          {frameCount > 1 ? (
            <span className="tnum"> · {frame + 1} / {frameCount}</span>
          ) : null}
        </p>
      ) : null}

      {/* Quick-reply chips — appear while the empty reply field is
          focused, matching the mobile bar's focus-driven reveal. */}
      {chipsVisible ? (
        <div
          className="pointer-events-auto mt-3 flex gap-2 overflow-x-auto pb-1"
          role="group"
          aria-label="Quick replies"
        >
          {QUICK_REPLIES.map((qr) => (
            <button
              key={qr.text}
              type="button"
              // Pointer-down beats the input's blur so the chip still
              // lands while the field loses focus.
              onPointerDown={(e) => {
                e.preventDefault();
                onQuickReply(qr.text);
              }}
              aria-label={`Send “${qr.text}”`}
              className="pressable flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-overlay px-4 text-body font-medium text-scrim-text-primary"
            >
              <span aria-hidden>{qr.emoji}</span>
              {qr.text}
            </button>
          ))}
        </div>
      ) : null}

      {/* Floating emoji tray — no card-on-card; emoji sit on the media
          scrim, matching the mobile floating quick-reaction pattern. */}
      {trayOpen && allowReactions ? (
        <div
          className="pointer-events-auto mt-3 inline-flex items-center gap-0.5 rounded-full bg-overlay px-2 py-1"
          role="group"
          aria-label="Reactions"
        >
          {REACTIONS.map((r) => (
            <button
              key={r.type}
              type="button"
              onClick={() => {
                onReaction(r.type);
                setTrayOpen(false);
              }}
              aria-label={r.label}
              aria-pressed={viewerReaction === r.type}
              className={[
                'pressable flex h-11 w-11 items-center justify-center rounded-full text-[24px] leading-none',
                viewerReaction === r.type ? 'bg-scrim-text-primary/15' : '',
              ].join(' ')}
            >
              <span aria-hidden>{r.glyph}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* Owner row — the native bar's owner grammar: viewer count +
          "View activity" CTA and share, no reply/reaction rail. */}
      {isOwn ? (
        <div className="pointer-events-auto mt-3 flex items-center gap-2">
          <Link
            href={`/poster/${storyId}/activity`}
            className="pressable flex h-11 items-center gap-2 rounded-md bg-overlay px-4 text-body font-semibold text-scrim-text-primary"
            aria-label={
              story?.viewCount != null
                ? `View activity — ${story.viewCount} viewers`
                : 'View activity'
            }
          >
            <Icon name="eye" size={18} />
            <span className="tnum">
              {story?.viewCount != null && story.viewCount > 0
                ? `${story.viewCount} ${story.viewCount === 1 ? 'viewer' : 'viewers'}`
                : 'Activity'}
            </span>
          </Link>
          <IconButton
            name="share"
            onMedia
            onClick={onShare}
            aria-label="Share story"
            size={20}
            className="shrink-0"
          />
        </div>
      ) : canReply || allowReactions ? (
        <form
          className="pointer-events-auto mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onSendReply();
          }}
        >
          {allowReactions ? (
            <button
              type="button"
              onClick={() => setTrayOpen((v) => !v)}
              aria-label={trayOpen ? 'Hide reactions' : 'React'}
              aria-expanded={trayOpen}
              aria-pressed={viewerReaction != null}
              className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[24px] leading-none text-scrim-text-primary drop-scrim hover:bg-scrim-text-primary/10"
            >
              <span aria-hidden>{reactionGlyph}</span>
            </button>
          ) : null}
          {canReply ? (
            <input
              value={replyDraft}
              onChange={(e) => onReplyDraftChange(e.target.value)}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              placeholder={`Reply to @${authorUsername ?? 'author'}…`}
              aria-label={`Reply to @${authorUsername ?? 'author'}`}
              maxLength={500}
              className="h-10 min-w-0 flex-1 rounded-md bg-overlay px-4 text-body text-scrim-text-primary outline-none placeholder:text-scrim-text-secondary focus-visible:ring-2 focus-visible:ring-scrim-text-primary/60"
            />
          ) : null}
          {canReply ? (
            /* Send converges on the live-chat grammar: inside a scrim the
               control is transparent + drop-scrim, not a filled circle —
               fills are only for controls on bare media. */
            <IconButton
              name="send"
              type="submit"
              onMedia
              disabled={!replyDraft.trim() || sendingReply}
              aria-label="Send reply"
              size={18}
              className="shrink-0"
            />
          ) : null}
          {/* Save — bookmark the story (the mobile bar's trailing action).
              Hidden while a reply is being typed to keep the row lean. */}
          {!replyDraft.trim() ? (
            <IconButton
              name="bookmark"
              filled={isSaved}
              onMedia
              onClick={onToggleSave}
              aria-label={isSaved ? 'Remove from saved' : 'Save story'}
              aria-pressed={isSaved}
              size={20}
              className="shrink-0"
            />
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
