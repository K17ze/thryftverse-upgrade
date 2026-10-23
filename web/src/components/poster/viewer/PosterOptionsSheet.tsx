'use client';

import { useRouter } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { ConfirmSheet, type ConfirmSheetState } from '@/components/orders/ConfirmSheet';

interface PosterOptionsSheetProps {
  id: string;
  open: boolean;
  onClose: () => void;
  isOwn: boolean;
  storyStatus?: 'active' | 'archived';
  onCopyLink: () => void;
  /** Non-owner — opens the UGC report flow against the active frame. */
  onReport?: () => void;
  /** Honest download href when the frame has a savable file — the row
   *  hides entirely when it doesn't (HLS playlists are never offered). */
  downloadHref?: string | null;
  onArchive: () => void;
  onDeleteRequest: () => void;
  confirm: ConfirmSheetState | null;
  onDismissConfirm: () => void;
}

export function PosterOptionsSheet({
  id,
  open,
  onClose,
  isOwn,
  storyStatus,
  onCopyLink,
  onReport,
  downloadHref,
  onArchive,
  onDeleteRequest,
  confirm,
  onDismissConfirm,
}: PosterOptionsSheetProps) {
  const router = useRouter();

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Story options" maxWidth={480}>
        <div className="px-5 pb-6 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onCopyLink();
            }}
            className="pressable flex w-full items-center gap-3 rounded-md py-3 text-left text-body text-text-primary"
          >
            <Icon name="link" size={20} />
            Copy link
          </button>
          {downloadHref ? (
            /* A real anchor keeps the browser's native save semantics —
               the same behaviour the mobile media-save action delivers. */
            <a
              href={downloadHref}
              download
              onClick={onClose}
              className="pressable flex w-full items-center gap-3 rounded-md py-3 text-left text-body text-text-primary"
            >
              <Icon name="download" size={20} />
              Download
            </a>
          ) : null}
          {!isOwn && onReport ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onReport();
              }}
              className="pressable flex w-full items-center gap-3 rounded-md py-3 text-left text-body text-text-primary"
            >
              <Icon name="flag" size={20} />
              Report
            </button>
          ) : null}
          {isOwn ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  router.push(`/poster/${id}/activity`);
                }}
                className="pressable flex w-full items-center gap-3 rounded-md py-3 text-left text-body text-text-primary"
              >
                <Icon name="analytics" size={20} />
                View activity
              </button>
              {storyStatus === 'active' ? (
                <button
                  type="button"
                  onClick={onArchive}
                  className="pressable flex w-full items-center gap-3 rounded-md py-3 text-left text-body text-text-primary"
                >
                  <Icon name="inventory" size={20} />
                  Archive story
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onDeleteRequest();
                }}
                className="pressable flex w-full items-center gap-3 rounded-md py-3 text-left text-body text-danger-text"
              >
                <Icon name="trash" size={20} />
                Delete story
              </button>
            </>
          ) : null}
        </div>
      </Sheet>

      <ConfirmSheet sheet={confirm} onDismiss={onDismissConfirm} />
    </>
  );
}
