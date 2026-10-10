'use client';

import { ScopedSearchField } from '@/components/ui/ScopedSearchField';

interface OrdersSearchBarProps {
  query: string;
  onChange: (value: string) => void;
}

export function OrdersSearchBar({ query, onChange }: OrdersSearchBarProps) {
  return (
    <ScopedSearchField
      value={query}
      onChange={onChange}
      placeholder="Search orders — item, order number, seller"
      aria-label="Search orders"
      className="mt-4 lg:max-w-dialog"
    />
  );
}
