import React from 'react';
import { SortOptionsMenu } from '../filters/SortOptionsMenu';
import { CLOSET_SORT_OPTIONS, type ClosetSortOption } from '../../domain/closet';

interface ClosetSortMenuProps {
  sortBy: ClosetSortOption;
  onSelect: (option: ClosetSortOption) => void;
  open: boolean;
  onDismiss: () => void;
}

/**
 * Saved/Wishlist sort options, rendered through the shared sort control. This used
 * to be its own inline dropdown with no selection semantics at all — the active
 * option was only distinguishable by colour, which §18 forbids.
 */
export function ClosetSortMenu({ sortBy, onSelect, open, onDismiss }: ClosetSortMenuProps) {
  return (
    <SortOptionsMenu<ClosetSortOption>
      options={CLOSET_SORT_OPTIONS.map((option) => ({
        value: option,
        label: option,
        accessibilityLabel: option,
      }))}
      activeValue={sortBy}
      onSelect={onSelect}
      open={open}
      onDismiss={onDismiss}
    />
  );
}
