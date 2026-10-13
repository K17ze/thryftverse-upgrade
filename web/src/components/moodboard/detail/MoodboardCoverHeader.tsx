'use client';

/**
 * Board identity: a compact thumbnail beside title and owner on desktop,
 * with the existing stacked cover below desktop width. Inline edits and
 * privacy metadata share the same layout as the loading frame.
 */

import { forwardRef } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { timeAgo } from '@/lib/utils/format';

export const MOODBOARD_HEADER_LAYOUT = 'lg:flex lg:items-center lg:gap-5 lg:px-6 lg:py-4';
export const MOODBOARD_COVER_LAYOUT = 'relative mx-4 mt-1 h-60 overflow-hidden rounded-xl sm:mx-6 sm:h-80 lg:mx-0 lg:mt-0 lg:h-28 lg:w-40 lg:shrink-0';
export const MOODBOARD_IDENTITY_LAYOUT = 'px-4 pb-1 pt-3 sm:px-6 lg:min-w-0 lg:flex-1 lg:p-0';

interface MoodboardCoverHeaderProps {
  coverUri?: string | null;
  title: string;
  isPrivate: boolean;
  isEditing: boolean;
  isOwner: boolean;
  titleDraft: string;
  onTitleDraftChange: (val: string) => void;
  onCommitTitle: () => void;
  onResetTitle: () => void;
  owner?: {
    username: string;
    avatar?: string;
    isVerified?: boolean;
  } | null;
  itemCount: number;
  createdAt?: string;
}

export const MoodboardCoverHeader = forwardRef<
  HTMLInputElement,
  MoodboardCoverHeaderProps
>(function MoodboardCoverHeader(
  {
    coverUri,
    title,
    isPrivate,
    isEditing,
    isOwner,
    titleDraft,
    onTitleDraftChange,
    onCommitTitle,
    onResetTitle,
    owner,
    itemCount,
    createdAt,
  },
  ref,
) {
  return (
    <div className={MOODBOARD_HEADER_LAYOUT}>
      <div className={MOODBOARD_COVER_LAYOUT}>
        <AppImage
          src={coverUri}
          alt={title}
          fill
          sizes="(min-width: 1024px) 160px, (max-width: 1200px) 100vw, 1200px"
          className="h-full w-full"
          priority
          fallbackIcon="layers"
        />
      </div>
      <div className={MOODBOARD_IDENTITY_LAYOUT}>
        {isEditing && isOwner ? (
          <input
            ref={ref}
            value={titleDraft}
            onChange={(e) => onTitleDraftChange(e.target.value)}
            onBlur={onCommitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                onResetTitle();
                e.currentTarget.blur();
              }
            }}
            aria-label="Board title"
            maxLength={60}
            className="w-full border-b border-transparent bg-transparent text-screen-title text-text-primary transition-colors focus:border-text-primary sm:text-screen-title"
          />
        ) : (
          <div className="flex items-center gap-2">
            <h1 className="clamp-1 text-screen-title text-text-primary sm:text-screen-title lg:clamp-2">
              {title}
            </h1>
            {isPrivate ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-surface-alt px-2 py-1 text-meta font-semibold text-text-secondary">
                <Icon name="lock" size={12} />
                Private
              </span>
            ) : null}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-text-muted">
          {owner ? (
            <>
              <Avatar src={owner.avatar} name={owner.username} size={22} />
              <span className="font-semibold text-text-secondary">@{owner.username}</span>
              {owner.isVerified ? (
                <Icon
                  name="verified"
                  filled
                  size={12}
                  className="text-text-secondary"
                />
              ) : null}
              <span aria-hidden>·</span>
            </>
          ) : null}
          <span className="tnum">
            {itemCount} {itemCount === 1 ? 'item' : 'items'}
          </span>
          {createdAt ? (
            <>
              <span aria-hidden>·</span>
              <span>Created {timeAgo(createdAt)}</span>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
});
