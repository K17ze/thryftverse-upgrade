'use client';

/**
 * InventorySearchField — title/brand search over the management shelf,
 * mobile InventorySearchBar parity. One ScopedSearchField — the shared
 * scoped-search grammar (leading icon, clear affordance while the
 * value is non-empty). The canonical h-9 rung: the field owns its own
 * row under the management toolbar, so nothing aligns against the old
 * h-11.
 */

import { ScopedSearchField } from '@/components/ui/ScopedSearchField';

interface InventorySearchFieldProps {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}

export function InventorySearchField({
  value,
  onChange,
  placeholder = 'Search title or brand',
}: InventorySearchFieldProps) {
  return (
    <ScopedSearchField
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      aria-label="Search your listings"
    />
  );
}
