'use client';

/**
 * MoodboardSheetsGroup — auxiliary sheets for moodboard detail:
 * Import candidates sheet, Comments sheet, Collaborators sheet,
 * Version history sheet, and Version comparison sheet.
 */

import dynamic from 'next/dynamic';
import type { MoodboardCanvasObject } from '../moodboardCanvasModel';
import type {
  DiscoveryListingSummary,
  Listing,
} from '@/lib/contracts/domain';
import type {
  MoodboardItemPosition,
  MoodboardVersionRow,
} from '@/lib/data/fixtures-content';

// Five modal sheets, all client-only and each behind its own open flag —
// gating the render on the flag keeps the chunks off the board's main
// bundle entirely until a sheet is actually summoned (Sheet returns null
// when closed anyway, so the gate is the same semantic as `open`).
const MoodboardCommentsSheet = dynamic(
  () =>
    import('@/components/moodboard/MoodboardCommentsSheet').then(
      (m) => m.MoodboardCommentsSheet,
    ),
  { ssr: false },
);
const MoodboardCollaboratorsSheet = dynamic(
  () =>
    import('@/components/moodboard/MoodboardCollaboratorsSheet').then(
      (m) => m.MoodboardCollaboratorsSheet,
    ),
  { ssr: false },
);
const MoodboardCompareSheet = dynamic(
  () =>
    import('@/components/moodboard/MoodboardCompareSheet').then(
      (m) => m.MoodboardCompareSheet,
    ),
  { ssr: false },
);
const MoodboardImportSheet = dynamic(
  () =>
    import('@/components/moodboard/MoodboardImportSheet').then(
      (m) => m.MoodboardImportSheet,
    ),
  { ssr: false },
);
const MoodboardVersionsSheet = dynamic(
  () =>
    import('@/components/moodboard/MoodboardVersionsSheet').then(
      (m) => m.MoodboardVersionsSheet,
    ),
  { ssr: false },
);

interface MoodboardSheetsGroupProps {
  boardId: string;
  importOpen: boolean;
  onCloseImport: () => void;
  importCandidates: DiscoveryListingSummary[];
  onAddItems: (ids: string[]) => void;
  /** Look-curation source for the import sheet — present when the board
   *  can hold looks (live mode). Absent keeps the sheet listing-only. */
  onAddLook?: (lookId: string) => Promise<void> | void;

  commentsOpen: boolean;
  onCloseComments: () => void;
  commentAnchor: string | null;
  anchorRowId: string | null;
  listingIdByRowId: Record<string, string>;
  boardItems: Listing[];
  canvasItems?: MoodboardCanvasObject[];
  canModerateComments: boolean;
  canComment?: boolean;

  collabOpen: boolean;
  onCloseCollab: () => void;
  isOwner: boolean;

  versionsOpen: boolean;
  onCloseVersions: () => void;
  compareVersion: MoodboardVersionRow | null;
  onCloseCompare: () => void;
  currentSnapshot: {
    itemIds: string[];
    positions: Record<string, MoodboardItemPosition>;
    themeId: string;
  };
  onCompareVersion: (v: MoodboardVersionRow) => void;
  onRestoreVersion: (v: MoodboardVersionRow) => void;
}

export function MoodboardSheetsGroup({
  boardId,
  importOpen,
  onCloseImport,
  importCandidates,
  onAddItems,
  onAddLook,
  commentsOpen,
  onCloseComments,
  commentAnchor,
  anchorRowId,
  listingIdByRowId,
  boardItems,
  canvasItems,
  canModerateComments,
  canComment,
  collabOpen,
  onCloseCollab,
  isOwner,
  versionsOpen,
  onCloseVersions,
  compareVersion,
  onCloseCompare,
  currentSnapshot,
  onCompareVersion,
  onRestoreVersion,
}: MoodboardSheetsGroupProps) {
  return (
    <>
      {importOpen ? (
        <MoodboardImportSheet
          open
          onClose={onCloseImport}
          candidates={importCandidates}
          onAdd={onAddItems}
          onAddLook={onAddLook}
        />
      ) : null}

      {/* Board comments — anchored to a canvas item when opened from a
          selection, otherwise the board-level thread. */}
      {commentsOpen ? (
        <MoodboardCommentsSheet
          boardId={boardId}
          open
          onClose={onCloseComments}
          anchorItemId={commentAnchor}
          anchorRowId={anchorRowId}
          listingIdByRowId={listingIdByRowId}
          boardItems={boardItems}
          canvasItems={canvasItems}
          canModerate={canModerateComments}
          canComment={canComment}
        />
      ) : null}

      {collabOpen ? (
        <MoodboardCollaboratorsSheet
          boardId={boardId}
          open
          onClose={onCloseCollab}
          isOwner={isOwner}
        />
      ) : null}

      {versionsOpen ? (
        <MoodboardVersionsSheet
          boardId={boardId}
          open
          onClose={onCloseVersions}
          current={currentSnapshot}
          onCompare={onCompareVersion}
          onRestore={onRestoreVersion}
        />
      ) : null}

      {compareVersion !== null ? (
        <MoodboardCompareSheet
          open
          onClose={onCloseCompare}
          version={compareVersion}
          current={currentSnapshot}
          onRestore={onRestoreVersion}
        />
      ) : null}
    </>
  );
}
