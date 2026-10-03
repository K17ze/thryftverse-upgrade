'use client';

/**
 * MediaSection — the cover band + avatar pickers for /profile/edit.
 * Camera-badge affordance on each preview (mobile's EditProfilePreview),
 * real byte progress during save-time uploads, failure rows with
 * Retry/Discard, and Remove/Undo for staged PATCH-null removals.
 */

import type { RefObject } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Spinner } from '@/components/ui/Spinner';
import type { MediaSlot, ProfileMediaKind } from './useEditProfileMedia';

interface MediaSectionProps {
  avatar: MediaSlot;
  cover: MediaSlot;
  /** Seeded remote URLs — the currently published media. */
  avatarRemote: string;
  coverRemote: string;
  disabled?: boolean;
  avatarInputRef: RefObject<HTMLInputElement | null>;
  coverInputRef: RefObject<HTMLInputElement | null>;
  onPickFile: (kind: ProfileMediaKind, file: File) => void;
  onInvalidFile: (message: string) => void;
  onRetry: (kind: ProfileMediaKind) => void;
  onDiscard: (kind: ProfileMediaKind) => void;
  onRemove: (kind: ProfileMediaKind) => void;
  onUndoRemove: (kind: ProfileMediaKind) => void;
}

const ACCEPT = 'image/jpeg,image/png,image/webp';

function UploadProgress({ slot, label }: { slot: MediaSlot; label: string }) {
  if (slot.status !== 'uploading') return null;
  return (
    <div className="pointer-events-none absolute inset-0 bg-overlay/40">
      {/* Indeterminate while the presigned target reports no total —
          never a fabricated percentage. */}
      {slot.progress === null ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner size={18} tone="scrim" />
        </span>
      ) : (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(slot.progress * 100)}
          className="absolute inset-x-0 bottom-0 h-1 bg-scrim-text-tertiary"
        >
          <div
            className="h-full bg-scrim-text-primary transition-[width] duration-150"
            style={{ width: `${Math.round(slot.progress * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}

/** The honest failure row — what failed plus the two real recoveries. */
function FailedRow({
  slot,
  label,
  onRetry,
  onDiscard,
}: {
  slot: MediaSlot;
  label: string;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  if (slot.status !== 'failed') return null;
  return (
    <div className="mt-2 rounded-md bg-surface-alt px-3.5 py-3">
      <p role="alert" className="text-caption text-danger-text">
        {slot.error ?? `Your ${label} could not be saved.`}
      </p>
      <div className="mt-1 flex items-center gap-5">
        <button
          type="button"
          onClick={onRetry}
          className="pressable -mx-1 inline-flex min-h-11 items-center rounded-sm px-1 text-body font-semibold text-brand"
        >
          Retry
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="pressable -mx-1 inline-flex min-h-11 items-center rounded-sm px-1 text-body text-text-muted hover:text-text-primary"
        >
          Discard
        </button>
      </div>
    </div>
  );
}

export function MediaSection({
  avatar,
  cover,
  avatarRemote,
  coverRemote,
  disabled,
  avatarInputRef,
  coverInputRef,
  onPickFile,
  onInvalidFile,
  onRetry,
  onDiscard,
  onRemove,
  onUndoRemove,
}: MediaSectionProps) {
  const coverSrc = cover.preview ?? (cover.removed ? '' : coverRemote);
  const avatarSrc = avatar.preview ?? (avatar.removed ? '' : avatarRemote);

  const handleFile =
    (kind: ProfileMediaKind) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // Reset so re-picking the same file still fires change.
      e.target.value = '';
      if (!file) return;
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
        onInvalidFile('Pick a JPG, PNG, or WebP image');
        return;
      }
      if (file.size > 4 * 1024 * 1024) {
        onInvalidFile('Image must be under 4 MB');
        return;
      }
      onPickFile(kind, file);
    };

  const cameraBadge = (
    <span className="flex size-8 items-center justify-center rounded-full border border-border bg-surface text-text-primary">
      <Icon name="camera" size={16} />
    </span>
  );

  return (
    <div>
      {/* Cover — the profile hero's media band (~3:1). The whole surface
          is the pick target; the camera badge is the affordance. */}
      <label className="relative block h-28 cursor-pointer overflow-hidden rounded-xl bg-surface-alt focus-within:ring-2 focus-within:ring-brand focus-within:ring-offset-2 focus-within:ring-offset-surface">
        <input
          ref={coverInputRef}
          type="file"
          accept={ACCEPT}
          aria-label="Change cover photo"
          className="sr-only"
          disabled={disabled}
          onChange={handleFile('cover')}
        />
        <AppImage
          src={coverSrc || null}
          alt="Your cover"
          fill
          sizes="(max-width: 640px) 100vw, 672px"
          className="h-full w-full"
          fallbackIcon="image"
        />
        <span className="pointer-events-none absolute bottom-2 right-2">
          {cameraBadge}
        </span>
        <UploadProgress slot={cover} label="Uploading cover" />
      </label>
      <div className="mt-2 flex min-h-11 items-center justify-between gap-3">
        <p className="text-meta text-text-muted">Cover · JPG, PNG, or WebP · under 4 MB</p>
        {cover.removed ? (
          <button
            type="button"
            onClick={() => onUndoRemove('cover')}
            disabled={disabled}
            className="pressable -mx-1 -my-2 inline-flex min-h-11 items-center rounded-sm px-1 text-body font-medium text-text-secondary hover:text-text-primary disabled:opacity-50"
          >
            Undo remove
          </button>
        ) : coverSrc ? (
          <button
            type="button"
            onClick={() => onRemove('cover')}
            disabled={disabled}
            className="pressable -mx-1 -my-2 inline-flex min-h-11 items-center rounded-sm px-1 text-body font-medium text-danger-text disabled:opacity-50"
          >
            Remove
          </button>
        ) : null}
      </div>
      <FailedRow
        slot={cover}
        label="cover"
        onRetry={() => onRetry('cover')}
        onDiscard={() => onDiscard('cover')}
      />

      {/* Avatar — 1:1 identity mark; same pick grammar as cover. */}
      <div className="mt-4 flex items-center gap-4">
        <label className="relative block size-20 shrink-0 cursor-pointer overflow-hidden rounded-full border border-border-subtle bg-surface-alt focus-within:ring-2 focus-within:ring-brand focus-within:ring-offset-2 focus-within:ring-offset-surface">
          <input
            ref={avatarInputRef}
            type="file"
            accept={ACCEPT}
            aria-label="Change profile photo"
            className="sr-only"
            disabled={disabled}
            onChange={handleFile('avatar')}
          />
          <AppImage
            src={avatarSrc || null}
            alt="Your avatar"
            fill
            sizes="80px"
            className="size-full"
            fallbackIcon="profile"
          />
          <span className="pointer-events-none absolute bottom-0 right-0">
            <span className="flex size-7 items-center justify-center rounded-full border border-border bg-surface text-text-primary">
              <Icon name="camera" size={14} />
            </span>
          </span>
          <UploadProgress slot={avatar} label="Uploading profile photo" />
        </label>
        <div className="min-w-0">
          <p className="text-meta text-text-muted">Profile photo · JPG, PNG, or WebP · under 4 MB</p>
          {avatar.removed ? (
            <button
              type="button"
              onClick={() => onUndoRemove('avatar')}
              disabled={disabled}
              className="pressable -mx-1 mt-1 inline-flex min-h-11 items-center rounded-sm px-1 text-body font-medium text-text-secondary hover:text-text-primary disabled:opacity-50"
            >
              Undo remove
            </button>
          ) : avatarSrc ? (
            <button
              type="button"
              onClick={() => onRemove('avatar')}
              disabled={disabled}
              className="pressable -mx-1 mt-1 inline-flex min-h-11 items-center rounded-sm px-1 text-body font-medium text-danger-text disabled:opacity-50"
            >
              Remove photo
            </button>
          ) : null}
        </div>
      </div>
      <FailedRow
        slot={avatar}
        label="profile photo"
        onRetry={() => onRetry('avatar')}
        onDiscard={() => onDiscard('avatar')}
      />
    </div>
  );
}
