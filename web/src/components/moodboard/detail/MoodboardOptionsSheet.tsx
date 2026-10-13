'use client';

/**
 * MoodboardOptionsSheet — bottom sheet / dialog presenting board actions:
 * rename board, manage items, toggle public/private visibility, and share link.
 */

import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';

export function MoodboardVisibilityStatus({
  isPrivate,
  pending,
  unconfirmed,
  retry,
  onCheck,
  onRetry,
}: {
  isPrivate: boolean;
  pending: boolean;
  unconfirmed: boolean;
  retry: boolean;
  onCheck: () => void;
  onRetry: () => void;
}) {
  if (!pending && !unconfirmed && !retry) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={pending}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-meta text-warning-text sm:px-6"
    >
      <p>
        {pending
          ? 'Checking board visibility…'
          : unconfirmed
            ? 'Visibility is unconfirmed. Check the result before sharing or trying again.'
            : `Board is still ${isPrivate ? 'private' : 'public'}. You can try again.`}
      </p>
      {!pending ? (
        <button
          type="button"
          onClick={unconfirmed ? onCheck : onRetry}
          className="pressable min-h-11 font-semibold underline underline-offset-4"
        >
          {unconfirmed ? 'Check result' : 'Try again'}
        </button>
      ) : null}
    </div>
  );
}

interface MoodboardOptionsSheetProps {
  open: boolean;
  onClose: () => void;
  isPrivate: boolean;
  visibilityPending: boolean;
  visibilityUnconfirmed: boolean;
  canShareBoard: boolean;
  onStartRename: () => void;
  onStartEditing: () => void;
  onTogglePrivacy: () => void;
  onShare: () => void;
}

export function MoodboardOptionsSheet({
  open,
  onClose,
  isPrivate,
  visibilityPending,
  visibilityUnconfirmed,
  canShareBoard,
  onStartRename,
  onStartEditing,
  onTogglePrivacy,
  onShare,
}: MoodboardOptionsSheetProps) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Board options"
      maxWidth={400}
    >
      <div className="px-5 pb-5">
        <ul className="flex flex-col">
          <li>
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartRename();
              }}
              className="pressable flex min-h-12 w-full items-center gap-3.5 py-3 text-left text-text-primary"
            >
              <Icon name="edit" size={20} />
              <span className="flex-1 text-body font-medium">
                Rename board
              </span>
              <Icon name="forward" size={16} className="text-text-muted" />
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartEditing();
              }}
              className="pressable flex min-h-12 w-full items-center gap-3.5 py-3 text-left text-text-primary"
            >
              <Icon name="layers" size={20} />
              <span className="flex-1 text-body font-medium">
                Manage items
              </span>
              <Icon name="forward" size={16} className="text-text-muted" />
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={onTogglePrivacy}
              disabled={visibilityPending || visibilityUnconfirmed}
              aria-busy={visibilityPending}
              className="pressable flex min-h-12 w-full items-center gap-3.5 py-3 text-left text-text-primary disabled:opacity-50"
            >
              <Icon name={isPrivate ? 'lockOpen' : 'lock'} size={20} />
              <span className="flex-1 text-body font-medium">
                {visibilityPending ? 'Checking visibility…' : isPrivate ? 'Make public' : 'Make private'}
              </span>
            </button>
          </li>
          {!isPrivate ? (
            <li>
              <button
                type="button"
                disabled={!canShareBoard}
                onClick={() => {
                  onClose();
                  onShare();
                }}
                className="pressable flex min-h-12 w-full items-center gap-3.5 py-3 text-left text-text-primary disabled:opacity-50"
              >
                <Icon name="share" size={20} />
                <span className="flex-1 text-body font-medium">
                  Share board
                </span>
                <Icon name="forward" size={16} className="text-text-muted" />
              </button>
            </li>
          ) : null}
        </ul>
      </div>
    </Sheet>
  );
}
