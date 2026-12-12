/**
 * CreatorFolderOrganizeSheet — thin adapter wrapper that bridges the
 * draft data model to the generic FolderOrganizeSheet surface.
 *
 * Preserves the original export name and prop interface so consumers
 * (CreatorDraftListScreen) are unaffected.
 */
import React, { useMemo } from 'react';
import type { DraftLibraryFolder, DraftLibraryItem } from './draftList/useDraftLibrary';
import type { CreatorDraftStorageHandle } from '../core/projectStore/draftStorage';
import {
  FolderOrganizeSheet,
  type FolderOrganizeAdapter,
  type OrganizeFolder,
  type OrganizeItem,
} from './FolderOrganizeSheet';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface CreatorFolderOrganizeSheetProps {
  visible: boolean;
  onClose: () => void;
  drafts: DraftLibraryItem[];
  folders: DraftLibraryFolder[];
  storages: CreatorDraftStorageHandle[];
  originKey: string;
  onFoldersChanged: () => void;
  onDraftsChanged: () => void;
}

export function CreatorFolderOrganizeSheet({
  visible,
  onClose,
  drafts,
  folders,
  storages,
  originKey,
  onFoldersChanged,
  onDraftsChanged,
}: CreatorFolderOrganizeSheetProps) {
  const { t } = useAppTranslation('creator');
  // ── Map domain models to generic organize models ──
  const organizeFolders: OrganizeFolder[] = useMemo(
    () =>
      folders.filter(f => f.originKey === originKey).map((f) => ({
        id: f.id,
        name: f.name,
        itemCount: f.draftCount ?? 0,
      })),
    [folders, originKey],
  );

  const organizeItems: OrganizeItem[] = useMemo(
    () =>
      drafts.filter(d => d.originKey === originKey).map((d) => ({
        id: d.identity,
        title: d.title,
        type: d.type,
        folderId: d.folderId ?? null,
        updatedAt: d.updatedAt,
      })),
    [drafts, originKey],
  );
  const storage = storages.find(candidate => {
    const candidateKey = candidate.origin.kind === 'account'
      ? `account:${candidate.origin.ownerId}`
      : candidate.origin.kind;
    return candidateKey === originKey;
  });

  // ── Adapter: every operation stays in the selected local namespace ──
  const adapter: FolderOrganizeAdapter = useMemo(
    () => ({
      folders: organizeFolders,
      items: organizeItems,
      async createFolder(name: string) {
        if (!storage) throw new Error('Draft storage unavailable');
        await storage.createFolder(name);
        onFoldersChanged();
      },
      async renameFolder(id: string, name: string) {
        if (!storage) throw new Error('Draft storage unavailable');
        await storage.renameFolder(id, name);
        onFoldersChanged();
      },
      async deleteFolder(id: string) {
        if (!storage) throw new Error('Draft storage unavailable');
        await storage.deleteFolder(id);
        onFoldersChanged();
        onDraftsChanged();
      },
      async moveItem(itemId: string, folderId: string | null) {
        const item = drafts.find(draft => draft.identity === itemId);
        if (!item) throw new Error('Draft not found');
        await item.storage.moveDraftToFolder(item.id, folderId);
        onDraftsChanged();
      },
    }),
    [organizeFolders, organizeItems, folders, drafts, storage, onFoldersChanged, onDraftsChanged],
  );

  return (
    <FolderOrganizeSheet
      visible={visible}
      onClose={onClose}
      adapter={adapter}
      container="sheet"
      interaction="tap"
      itemNoun={{
        singular: t('folderOrganize.itemSingular'),
        plural: t('folderOrganize.itemPlural'),
      }}
      title={t('folderOrganize.title')}
      closeLabel={t('folderOrganize.closeA11y')}
    />
  );
}
