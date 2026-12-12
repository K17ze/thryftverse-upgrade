export type DraftSearchFilter = 'all' | 'unfiled' | { folderId: string; originKey?: string };

/** Title matching used by the creator draft library's inline search. */
export function matchesDraftTitle(title: string, query: string): boolean {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return !normalizedQuery || title.toLocaleLowerCase().includes(normalizedQuery);
}

/** Keeps folder and title filtering consistent, including when both are active. */
export function filterDraftsByTitleAndFolder<T extends { title: string; folderId?: string | null }>(
  drafts: readonly T[],
  query: string,
  folder: DraftSearchFilter,
): T[] {
  return drafts.filter((draft) => {
    const inFolder = folder === 'all'
      || (folder === 'unfiled' ? !draft.folderId : draft.folderId === folder.folderId
        && (!folder.originKey || ('originKey' in draft && draft.originKey === folder.originKey)));
    return inFolder && matchesDraftTitle(draft.title, query);
  });
}
