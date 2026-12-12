import React from 'react';
import { useContextualSortOptions } from '../filters/useContextualSortOptions';
import { SortOptionsMenu } from '../filters/SortOptionsMenu';

interface BrowseSortMenuProps {
  /** The menu is a sheet now, so it stays mounted and reports its own state.
   *  It used to be an inline panel that Browse rendered conditionally, which
   *  pushed the results down the page every time a person changed the order. */
  open: boolean;
  onDismiss: () => void;
  categoryId: string;
  searchQuery?: string;
  activeSort: string;
  onSelect: (sortValue: string) => void;
}

/**
 * Browse's sort control. The presentation, the radio semantics and the sheet
 * behaviour belong to `SortOptionsMenu`, shared with search results and category
 * detail; only the option set is Browse's own, and even that comes from
 * `useContextualSortOptions` so the words are the same ones the filter sheet and
 * the sort trigger already show.
 */
export function BrowseSortMenu({
  open,
  onDismiss,
  categoryId,
  searchQuery,
  activeSort,
  onSelect }: BrowseSortMenuProps) {
  const sortOptions = useContextualSortOptions(categoryId, searchQuery);
  return (
    <SortOptionsMenu
      options={sortOptions}
      activeValue={activeSort}
      onSelect={onSelect}
      open={open}
      onDismiss={onDismiss}
    />
  );
}
