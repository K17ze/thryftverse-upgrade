'use client';

/**
 * MoodboardCoverHeader — bare cover media band with a flat header block
 * below: inline title editing, private status tag, and owner metadata
 * line. No scrim — text never sits on the image.
 */

import { forwardRef } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { timeAgo } from '@/lib/utils/format';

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
    /* Cover header — bare media carries the surface; the title and meta
       sit in the flat block below (CollectionHeader grammar), not on a
       scrim. Inline title editing keeps its underline-input treatment. */
    <div>
      <div className="relative mx-4 mt-1 h-60 overflow-hidden rounded-xl sm:mx-6 sm:h-80">
        <AppImage
          src={coverUri}
          alt={title}
          fill
          sizes="(max-width: 1200px) 100vw, 1200px"
          className="h-full w-full"
          priority
          fallbackIcon="layers"
        />
      </div>
      <div className="px-4 pb-1 pt-3 sm:px-6">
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
            <h1 className="clamp-1 text-screen-title text-text-primary sm:text-screen-title">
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
              <span>Updated {timeAgo(createdAt)}</span>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
});
