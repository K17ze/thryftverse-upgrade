import { describe, expect, it } from 'vitest';
import { filterDraftsByTitleAndFolder, matchesDraftTitle } from './draftSearch';

describe('matchesDraftTitle', () => {
  it('matches titles without case sensitivity', () => {
    expect(matchesDraftTitle('Autumn layers', 'AUTUMN')).toBe(true);
  });

  it('ignores surrounding whitespace and matches partial titles', () => {
    expect(matchesDraftTitle('Weekend outfit study', '  outfit  ')).toBe(true);
  });

  it('keeps every title when the query is empty', () => {
    expect(matchesDraftTitle('Saved composition', '   ')).toBe(true);
  });

  it('rejects a title that does not contain the query', () => {
    expect(matchesDraftTitle('Saved composition', 'lookbook')).toBe(false);
  });
});

describe('filterDraftsByTitleAndFolder', () => {
  const drafts = [
    { id: 'look-1', title: 'Autumn layers', folderId: 'looks' },
    { id: 'look-2', title: 'Autumn details', folderId: 'looks' },
    { id: 'unfiled-1', title: 'Autumn layers', folderId: undefined },
    { id: 'other-1', title: 'Spring edit', folderId: 'archive' },
  ];

  it('combines title matching with the selected folder', () => {
    expect(filterDraftsByTitleAndFolder(drafts, 'autumn', { folderId: 'looks' }).map(draft => draft.id))
      .toEqual(['look-1', 'look-2']);
  });

  it('returns all matching drafts when All projects is selected', () => {
    expect(filterDraftsByTitleAndFolder(drafts, 'autumn', 'all').map(draft => draft.id))
      .toEqual(['look-1', 'look-2', 'unfiled-1']);
  });

  it('matches unfiled drafts without including foldered drafts', () => {
    expect(filterDraftsByTitleAndFolder(drafts, 'autumn', 'unfiled').map(draft => draft.id))
      .toEqual(['unfiled-1']);
  });

  it('returns no results when the title exists only outside the active folder', () => {
    expect(filterDraftsByTitleAndFolder(drafts, 'spring', { folderId: 'looks' })).toEqual([]);
  });
});
